-- RR-224 (Steven, 19 December 2026 12:26 UTC: dues "will be a monthly reoccurring charge"). Dues and the first dues paid with an application
-- open a Stripe subscription in test mode. Each renewal Stripe charges arrives as a signed webhook and is recorded as its own paid payment.
-- No card data is stored.
alter table payments add column recurring boolean not null default false;
alter table payments add column stripe_subscription_id text;
alter table payments add column stripe_invoice_id text unique;
create index payments_subscription on payments(stripe_subscription_id) where stripe_subscription_id is not null;

-- On approval of a paid application the membership starts that day; when the first dues opened a subscription, the membership is tied to it.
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
    started_at = coalesce(started_at, now()), grace_until = null, cancel_at_period_end = false, canceled_at = null,
    stripe_subscription_id = coalesce(p.stripe_subscription_id, stripe_subscription_id)
    where business_id = a.business_id and status <> 'suspended';
  return v_end;
end $$;

-- Steven, 19 December 2026 12:28 UTC: "let's build our tiers like the chambers... in monthly payments". Chambers offer several levels, usually by
-- business size, each billed monthly. Up to eight membership types can be offered at once, each with a line saying who it is for. Amounts stay
-- set by the membership office.
alter table membership_plans drop constraint membership_plans_tier_rank_check;
alter table membership_plans add constraint membership_plans_tier_rank_check check (tier_rank between 1 and 8);
alter table membership_plans add column who_for text check (length(who_for) <= 120);

insert into notification_event_defaults(event_key, in_app, push, email, sms) values ('membership.billing', 'immediate', 'off', 'off', 'off') on conflict do nothing;
select app.grant_runtime();
