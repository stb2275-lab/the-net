-- RR-126 (S25-0569): dues grace period. The office sets 0 to 90 days after the paid-through date (default 0). During the grace
-- period the membership stays in good standing with status 'grace'; after it the membership is 'expired' (lapsed). Complimentary
-- memberships, memberships with no paid-through date and memberships billed through a card subscription are left alone. A lapsed
-- membership that falls inside a longer grace period set later goes back to the grace period.
alter table membership_settings add column grace_days int not null default 0 check (grace_days between 0 and 90);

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

-- The dues grace of a member's own businesses, for the member record a business keeps on its CRM contact.
create or replace function app.member_dues_grace(u uuid) returns table(business_name text, paid_through date, last_grace_day date) language sql stable security definer set search_path = public as $$
  select b.display_name, m.paid_through, (m.grace_until at time zone a.time_zone)::date - 1
  from business_members bm join businesses b on b.id = bm.business_id join memberships m on m.business_id = b.id join associations a on a.id = m.association_id
  where app.uid() is not null and bm.user_id = u and bm.status = 'active' and b.status = 'active' and m.status = 'grace' and m.grace_until is not null
  order by b.display_name $$;

select app.grant_runtime();
