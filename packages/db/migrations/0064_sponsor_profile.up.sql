-- S25-0325..0334: a dedicated sponsor profile. Events name their sponsor businesses, and the sponsor's card contact fields show at the level the sponsor chose.
alter table events add column sponsor_business_ids uuid[] not null default '{}' check (cardinality(sponsor_business_ids) <= 20);
create index events_sponsor_biz on events using gin(sponsor_business_ids);

-- Contact fields from the sponsor's business card, at public level for guests and members level for active members. Only for a current sponsor.
create function app.sponsor_contact(biz uuid) returns jsonb language sql stable security definer set search_path = public as $f$
  select case when c.id is null or not c.active then null else jsonb_build_object(
    'personName', case when c.name_level = any(lv) then c.person_name end, 'personTitle', case when c.name_level = any(lv) then c.person_title end,
    'phone', case when c.phone_level = any(lv) then c.phone end, 'email', case when c.email_level = any(lv) then c.email end,
    'address', case when c.address_level = any(lv) then c.address end) end
  from (select case when app.uid() is not null and app.active_member() then array['public','members'] else array['public'] end lv) v
  left join business_cards c on c.business_id = biz
  where exists (select 1 from app.current_sponsor_rows() s where s.business_id = biz)
$f$;
-- Guests see how many Member Offers a current sponsor has; the offers themselves stay for active members (B-15).
create function app.sponsor_offer_count(biz uuid) returns int language sql stable security definer set search_path = public as $f$
  select count(*)::int from member_offers o where o.business_id = biz and o.status = 'active' and o.starts_on <= current_date and (o.ends_on is null or o.ends_on >= current_date)
    and exists (select 1 from app.current_sponsor_rows() s where s.business_id = biz)
$f$;
select app.grant_runtime();
