create or replace function app.member_dues_grace(u uuid) returns table(business_name text, paid_through date, last_grace_day date) language sql stable security definer set search_path = public as $$
  select b.display_name, m.paid_through, (m.grace_until at time zone a.time_zone)::date - 1
  from business_members bm join businesses b on b.id = bm.business_id join memberships m on m.business_id = b.id join associations a on a.id = m.association_id
  where app.uid() is not null and bm.user_id = u and bm.status = 'active' and b.status = 'active' and m.status = 'grace' and m.grace_until is not null
  order by b.display_name $$;
select app.grant_runtime();
