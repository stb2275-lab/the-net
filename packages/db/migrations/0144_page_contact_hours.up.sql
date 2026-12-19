-- Steven, 19 Dec 2026: members show their business contact information and socials on their THE NET page, with no link out to their website.
-- The member page reuses the business card's fields and who-sees settings, adds business hours, and lets the business keep its contact panel
-- off the page. app.page_contact returns only the fields this viewer may see (everyone or members; exchange-only fields stay on the card).
alter table business_cards add column hours text check (length(hours) <= 300),
  add column hours_level text not null default 'public' check (hours_level in ('hidden','exchange','members','public')),
  add column on_page boolean not null default true;

create or replace function app.page_contact(biz uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c business_cards; lv text[];
begin
  if not app.biz_listed(biz) then return null; end if;
  select * into c from business_cards where business_id = biz and (app.cur_assoc() is null or association_id = app.cur_assoc());
  if not found or not c.on_page then return null; end if;
  lv := case when app.uid() is not null and app.active_member() then array['public','members'] else array['public'] end;
  return jsonb_strip_nulls(jsonb_build_object(
    'personName', case when c.name_level = any(lv) then c.person_name end, 'personTitle', case when c.name_level = any(lv) then c.person_title end,
    'phone', case when c.phone_level = any(lv) then c.phone end, 'email', case when c.email_level = any(lv) then c.email end,
    'address', case when c.address_level = any(lv) then c.address end, 'hours', case when c.hours_level = any(lv) then c.hours end));
end $$;
revoke all on function app.page_contact(uuid) from public;
select app.grant_runtime();
