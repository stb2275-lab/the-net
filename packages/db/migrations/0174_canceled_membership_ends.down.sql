create or replace function app.apply_dues_grace() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with cand as (
    select m.id, m.status, m.paid_through, coalesce(s.grace_days, 0) g, (now() at time zone a.time_zone)::date today, a.time_zone tz
    from memberships m join associations a on a.id = m.association_id
    left join membership_settings s on s.association_id = m.association_id
    where m.status in ('active', 'past_due', 'grace', 'expired') and not m.complimentary and m.paid_through is not null and m.stripe_subscription_id is null
    for update of m
  ), want as (
    select id, case when today <= paid_through then 'active' when today <= paid_through + g then 'grace' else 'expired' end st,
      case when today > paid_through and today <= paid_through + g then ((paid_through + g + 1)::timestamp at time zone tz) end gu, status
    from cand
  )
  update memberships m set status = w.st, grace_until = w.gu
  from want w where m.id = w.id and (w.st <> w.status or m.grace_until is distinct from w.gu)
    and not (w.st = 'active' and w.status = 'past_due');
  get diagnostics n = row_count;
  return n;
end $$;
select app.grant_runtime();
