-- Steven, 19 December 2026 (03:07 and 03:12 UTC): membership is paid, the card is taken at sign-up, and no one joins without paying.
-- Administrators can still let a business in for free, with a reason (small or young business owners, grant funded, cannot afford it,
-- the incubator and mentorship program). Card payments stay in Stripe test mode.

-- An application can now carry its own first dues payment, taken at sign-up before the office reviews it.
alter table payments drop constraint payments_purpose_check;
alter table payments add constraint payments_purpose_check check (purpose in ('dues','sponsorship','event','application'));
alter table payments drop constraint payments_status_check;
alter table payments add constraint payments_status_check check (status in ('created','open','paid','expired','failed','refund_due','refunded'));
alter table payments add column refund_reason text check (length(refund_reason) <= 500);
alter table payments add column refund_reference text check (length(refund_reference) <= 200);
alter table payments add column refunded_at timestamptz;
alter table payments add column refunded_by uuid references users(id);

alter table membership_applications add column plan_id uuid references membership_plans(id);
alter table membership_applications add column pay_interval text check (pay_interval in ('month','quarter','year','one_time'));
alter table membership_applications add column paid_payment_id uuid references payments(id);
alter table membership_applications add column paid_at timestamptz;
alter table membership_applications add column pay_outside_note text check (length(pay_outside_note) <= 500);

-- The applicant cannot mark their own application paid. Only the verified Stripe webhook (system) records the payment, and the type and
-- billing period are fixed once it is paid.
create or replace function app.application_paid_guard() returns trigger language plpgsql as $$
begin
  if current_user = 'thenet_app' then
    if new.paid_payment_id is distinct from old.paid_payment_id or new.paid_at is distinct from old.paid_at then
      raise exception 'application_payment_system_only' using errcode = '42501';
    end if;
    if old.paid_payment_id is not null and (new.plan_id is distinct from old.plan_id or new.pay_interval is distinct from old.pay_interval) then
      raise exception 'application_paid_terms_fixed' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger application_paid_guard before update on membership_applications for each row execute function app.application_paid_guard();

create or replace function app.application_paid_insert_guard() returns trigger language plpgsql as $$
begin
  if current_user = 'thenet_app' and (new.paid_payment_id is not null or new.paid_at is not null) then
    raise exception 'application_payment_system_only' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger application_paid_insert_guard before insert on membership_applications for each row execute function app.application_paid_insert_guard();

-- Why a membership is free, as one of the reasons Steven named, plus the written reason that was already required.
alter table memberships add column comp_category text check (comp_category in ('small_business','young_owner','grant_funded','cannot_afford','incubator','other'));
alter table membership_comp_history add column category text check (category in ('small_business','young_owner','grant_funded','cannot_afford','incubator','other'));

-- On approval of a paid application the membership starts that day and runs for the period that was paid.
create or replace function app.activate_paid_application(p_app uuid) returns date language plpgsql volatile security definer set search_path = public as $$
declare a record; p record; v_end date;
begin
  if not app.has_perm('members.approve') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into a from membership_applications where id = p_app and association_id = app.cur_assoc();
  if not found or a.paid_payment_id is null then return null; end if;
  select * into p from payments where id = a.paid_payment_id and status = 'paid';
  if not found then return null; end if;
  v_end := case a.pay_interval
    when 'one_time' then p.period_end
    when 'year' then (current_date + interval '1 year' - interval '1 day')::date
    when 'quarter' then (current_date + interval '3 months' - interval '1 day')::date
    else (current_date + interval '1 month' - interval '1 day')::date end;
  if v_end is null or v_end < current_date then v_end := (current_date + interval '1 month' - interval '1 day')::date; end if;
  update payments set period_start = current_date, period_end = v_end where id = p.id;
  update memberships set status = 'active', plan_id = coalesce(a.plan_id, plan_id), paid_through = v_end, current_period_end = (v_end + 1)::timestamptz,
    started_at = coalesce(started_at, now()), grace_until = null, cancel_at_period_end = false, canceled_at = null
    where business_id = a.business_id and status <> 'suspended';
  return v_end;
end $$;

-- A paid application that is turned down is owed a refund. The office refunds it in Stripe and records it here.
create or replace function app.application_refund_due(p_app uuid, p_reason text) returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v uuid;
begin
  if not app.has_perm('members.approve') then raise exception 'forbidden' using errcode = '42501'; end if;
  update payments set status = 'refund_due', refund_reason = p_reason
    where id = (select paid_payment_id from membership_applications where id = p_app and association_id = app.cur_assoc()) and status = 'paid'
    returning id into v;
  return v;
end $$;

create or replace function app.record_refund(p_payment uuid, p_reference text) returns boolean language plpgsql volatile security definer set search_path = public as $$
begin
  if not app.has_perm('subscriptions.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  update payments set status = 'refunded', refund_reference = p_reference, refunded_at = now(), refunded_by = app.uid()
    where id = p_payment and status = 'refund_due' and association_id = app.cur_assoc();
  return found;
end $$;

-- What the reviewer sees about an application's payment, and the refunds the office still owes. Reviewers and the membership office
-- may not hold the finance read permission, so these read only the few fields they need.
create or replace function app.application_payments(p_ids uuid[]) returns table(application_id uuid, amount_cents int, description text, paid_at timestamptz, status text)
language sql stable security definer set search_path = public as $$
  select a.id, p.amount_cents, p.description, p.paid_at, p.status from membership_applications a join payments p on p.id = a.paid_payment_id
  where a.id = any(p_ids) and a.association_id = app.cur_assoc() and app.has_perm('members.approve')
$$;
create or replace function app.refunds_due() returns table(payment_id uuid, amount_cents int, description text, refund_reason text, payer text, payer_email text, business text, paid_at timestamptz, stripe_payment_intent text)
language sql stable security definer set search_path = public as $$
  select p.id, p.amount_cents, p.description, p.refund_reason, u.display_name, u.email, b.display_name, p.paid_at, p.stripe_payment_intent
  from payments p join users u on u.id = p.user_id left join businesses b on b.id = p.business_id
  where p.status = 'refund_due' and p.association_id = app.cur_assoc() and app.has_perm('subscriptions.manage') order by p.paid_at
$$;

insert into notification_event_defaults(event_key, in_app, push, email, sms) values ('payment.refund_due', 'immediate', 'off', 'off', 'off') on conflict do nothing;
select app.grant_runtime();
