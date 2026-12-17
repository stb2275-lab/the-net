-- RR-75 (S25-0405, S25-0406, S25-0409): member product and service inquiries and event registrations become CRM leads.
-- A member inquiry or booking request puts the sending member in the seller's CRM (source storefront) with the inquiry on the
-- contact's timeline, and the reply task from 0069 is tied to that contact. An event registration whose registrant agreed to
-- follow-up puts the registrant in the host business's CRM (source event). Members are linked by account and business, with no
-- email copied; a guest who agreed to follow-up is saved with the name and email the guest gave. An existing contact is reused.

create function app.crm_lead(biz uuid, member uuid, member_biz uuid, guest_name text, guest_email citext, src text, detail text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid; who text; owner_id uuid;
begin
  if member is not null then
    select id into cid from crm_contacts where business_id = biz and linked_user_id = member and archived_at is null and merged_into is null order by created_at limit 1;
  elsif guest_email is not null then
    select id into cid from crm_contacts where business_id = biz and email = guest_email and archived_at is null and merged_into is null order by created_at limit 1;
  end if;
  if cid is not null then return cid; end if;
  select user_id into owner_id from business_members where business_id = biz and status = 'active' and role in ('owner', 'manager') order by (role = 'owner') desc, user_id limit 1;
  if owner_id is null then return null; end if;
  if member is not null then select display_name into who from users where id = member; else who := guest_name; end if;
  insert into crm_contacts (business_id, first_name, email, source, source_detail, linked_user_id, linked_business_id, owner_user_id, created_by)
    values (biz, coalesce(nullif(trim(who), ''), 'Member'), case when member is null then guest_email end, src, left(detail, 200), member, member_biz, owner_id, owner_id)
    returning id into cid;
  return cid;
end $$;
revoke all on function app.crm_lead(uuid, uuid, uuid, text, citext, text, text) from public;

create function app.inquiry_lead() returns trigger language plpgsql security definer set search_path = public as $$
declare cid uuid; listing_name text;
begin
  select name into listing_name from listings where id = new.listing_id and business_id = new.business_id;
  if listing_name is null then return new; end if;
  cid := app.crm_lead(new.business_id, new.from_user_id, new.from_business_id, null, null, 'storefront',
    case when new.kind = 'booking' then 'Booking request: ' else 'Inquiry: ' end || listing_name);
  if cid is null then return new; end if;
  insert into crm_activities (business_id, contact_id, kind, body, actor_user_id)
    values (new.business_id, cid, 'note', left((case when new.kind = 'booking' then 'Booking request about ' else 'Inquiry about ' end) || listing_name || ': ' || new.message, 10000), new.from_user_id);
  update crm_tasks set contact_id = cid where business_id = new.business_id and dedupe_key = 'member-inquiry:' || new.id and contact_id is null;
  return new;
end $$;
revoke all on function app.inquiry_lead() from public;
-- Named to run after member_inquiry_followup_insert (triggers run in name order), so the reply task exists.
create trigger member_inquiry_lead after insert on listing_inquiries for each row execute function app.inquiry_lead();

create function app.registration_lead() returns trigger language plpgsql security definer set search_path = public as $$
declare cid uuid; ev record; reg_biz uuid;
begin
  if new.status <> 'confirmed' or not new.followup_consent then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'confirmed' and old.followup_consent then return new; end if;
  select id, title, organizer_business_id, starts_at into ev from events where id = new.event_id;
  if ev.id is null then return new; end if;
  if new.user_id is not null then
    select bm.business_id into reg_biz from business_members bm where bm.user_id = new.user_id and bm.status = 'active' and bm.business_id <> ev.organizer_business_id order by (bm.role = 'owner') desc, bm.business_id limit 1;
    if exists (select 1 from business_members where user_id = new.user_id and business_id = ev.organizer_business_id and status = 'active') then return new; end if;
  end if;
  cid := app.crm_lead(ev.organizer_business_id, new.user_id, reg_biz, new.guest_name, new.guest_email, 'event', 'Registered: ' || ev.title);
  if cid is null then return new; end if;
  insert into crm_activities (business_id, contact_id, kind, body, actor_user_id)
    values (ev.organizer_business_id, cid, 'event', left('Registered for ' || ev.title || ' on ' || to_char(ev.starts_at at time zone 'America/Chicago', 'FMMonth FMDD, YYYY'), 10000), new.user_id);
  return new;
end $$;
revoke all on function app.registration_lead() from public;
create trigger event_registration_lead after insert or update of status, followup_consent on event_registrations for each row execute function app.registration_lead();
select app.grant_runtime();
