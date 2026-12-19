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
update membership_plans set active = false, tier_rank = null where tier_rank > 3;
alter table membership_plans drop constraint membership_plans_tier_rank_check;
alter table membership_plans add constraint membership_plans_tier_rank_check check (tier_rank between 1 and 3);
alter table membership_plans drop column who_for;
drop index if exists payments_subscription;
alter table payments drop column stripe_invoice_id, drop column stripe_subscription_id, drop column recurring;
select app.grant_runtime();
