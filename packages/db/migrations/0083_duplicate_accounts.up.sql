-- RR-90 (S25-0400): duplicate account detection.
-- One mailbox written two ways is one account: Gmail ignores dots and anything after a plus; other providers ignore anything after a plus.
create or replace function app.email_key(e text) returns text language sql immutable as $$
  select case when d in ('gmail.com', 'googlemail.com') then replace(split_part(l, '+', 1), '.', '') || '@gmail.com' else split_part(l, '+', 1) || '@' || d end
  from (select lower(split_part(e, '@', 1)) l, lower(split_part(e, '@', 2)) d) x $$;
create index users_email_norm on users (app.email_key(email::text));

create or replace function app.email_exists(e citext) returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from users where email = e or app.email_key(email::text) = app.email_key(e::text)) $$;

create or replace function app.name_key(n text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(lower(coalesce(n, '')), '\m(llc|l\.l\.c|inc|incorporated|co|corp|corporation|company|ltd|pllc|pc|lp|llp|the)\M', '', 'g'), '[^a-z0-9]', '', 'g') $$;
create or replace function app.site_key(w text) returns text language sql immutable as $$
  select nullif(regexp_replace(split_part(regexp_replace(lower(coalesce(w, '')), '^[a-z]+://', ''), '/', 1), '^www\.', ''), '') $$;

-- Other member businesses that look like the same business or the same people. Admins with members.approve only.
create or replace function app.possible_duplicates(biz uuid) returns table (business_id uuid, name text, status text, reasons text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.has_perm('members.approve') then raise exception 'permission denied' using errcode = '42501'; end if;
  return query
  with me as (select b.* from businesses b where b.id = biz),
  my_people as (select u.id, app.email_key(u.email::text) ek, u.phone_e164 ph from business_members m join users u on u.id = m.user_id where m.business_id = biz and m.status = 'active'),
  hits as (
    select o.id, 'Same business name' r from businesses o, me where o.id <> me.id and o.association_id = me.association_id and length(app.name_key(me.display_name)) >= 3
      and (app.name_key(o.display_name) in (app.name_key(me.display_name), app.name_key(me.legal_name)) or (o.legal_name is not null and app.name_key(o.legal_name) in (app.name_key(me.display_name), app.name_key(me.legal_name))))
    union all
    select o.id, 'Same website' from businesses o, me where o.id <> me.id and o.association_id = me.association_id and app.site_key(me.website) is not null and app.site_key(o.website) = app.site_key(me.website)
    union all
    select m.business_id, 'Same person is an owner or team member' from business_members m join my_people p on p.id = m.user_id where m.business_id <> biz and m.status = 'active'
    union all
    select m.business_id, 'Same email address written another way' from business_members m join users u on u.id = m.user_id join my_people p on p.ek = app.email_key(u.email::text) and p.id <> u.id
      where m.business_id <> biz and m.status = 'active'
    union all
    select m.business_id, 'Same phone number' from business_members m join users u on u.id = m.user_id join my_people p on p.ph is not null and p.ph = u.phone_e164 and p.id <> u.id
      where m.business_id <> biz and m.status = 'active')
  select o.id, o.display_name, o.status, array_agg(distinct h.r order by h.r) from hits h join businesses o on o.id = h.id, me
    where o.association_id = me.association_id group by o.id, o.display_name, o.status order by o.display_name;
end $$;
select app.grant_runtime();
