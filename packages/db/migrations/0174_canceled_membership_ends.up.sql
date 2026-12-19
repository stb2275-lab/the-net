-- RR-225 (S25-0847, membership cancellation journey): a membership the owner canceled ends as canceled the day after its paid-through date.
-- Before this, the dues grace job treated it like unpaid dues and showed a grace period with "dues past due", then lapsed it as expired.
create or replace function app.apply_dues_grace() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with cand as (
    select m.id, m.status, m.paid_through, m.cancel_at_period_end, coalesce(s.grace_days, 0) g, (now() at time zone a.time_zone)::date today, a.time_zone tz
    from memberships m join associations a on a.id = m.association_id
    left join membership_settings s on s.association_id = m.association_id
    where m.status in ('active', 'past_due', 'grace', 'expired') and not m.complimentary and m.paid_through is not null and m.stripe_subscription_id is null
    for update of m
  ), want as (
    select id, case when today <= paid_through then 'active' when cancel_at_period_end then 'canceled' when today <= paid_through + g then 'grace' else 'expired' end st,
      case when not cancel_at_period_end and today > paid_through and today <= paid_through + g then ((paid_through + g + 1)::timestamp at time zone tz) end gu, status
    from cand
  )
  update memberships m set status = w.st, grace_until = w.gu
  from want w where m.id = w.id and (w.st <> w.status or m.grace_until is distinct from w.gu)
    and not (w.st = 'active' and w.status = 'past_due');
  get diagnostics n = row_count;
  return n;
end $$;
update memberships set status = 'canceled', grace_until = null where cancel_at_period_end and status in ('grace','expired') and stripe_subscription_id is null and not complimentary;
select app.grant_runtime();
