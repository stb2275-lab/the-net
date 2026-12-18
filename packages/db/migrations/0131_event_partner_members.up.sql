-- RR-162: members working together on an event. A host may now invite partner businesses to members-only events too. On a members event a
-- partner gets member-facing links only (email, social, other); the embed, link card, website and print channels stay for public events.
-- A registrant who arrives through a partner's link may also agree that the partner business follows up; the registration then opens a
-- lead in the partner's CRM as well as the host's.
alter table event_registrations add column partner_followup_consent boolean not null default false;

create or replace function app.event_link_live(tok text) returns uuid language sql stable security definer set search_path = public as $$
  select l.id from event_partner_links l join event_partners p on p.id = l.partner_id join events e on e.id = l.event_id
  where l.token = tok and (app.cur_assoc() is null or l.association_id = app.cur_assoc()) and p.status = 'approved' and app.biz_listed(p.business_id)
    and e.status in ('published','canceled','completed')
    and (e.visibility = 'public' or l.channel in ('email','social','other')) $$;

-- Embeds and link cards show public events only.
create or replace function app.event_embed(tok text) returns table(event_id uuid, title text, description text, kind text, starts_at timestamptz, ends_at timestamptz, time_zone text,
  venue_name text, address text, is_virtual boolean, capacity int, seats_used int, status text, canceled_reason text, guest_eligibility text, host_name text, host_slug text,
  partner_name text, partner_slug text, channel text, allowed_origins text[], updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.description, e.kind, e.starts_at, e.ends_at, e.time_zone, e.venue_name, e.address, e.virtual_url is not null, e.capacity, app.event_seats_used(e.id),
    e.status, e.canceled_reason, e.guest_eligibility, hb.display_name, hb.slug, pb.display_name, pb.slug, l.channel, p.allowed_origins, e.updated_at
  from event_partner_links l join event_partners p on p.id = l.partner_id join events e on e.id = l.event_id
  join businesses hb on hb.id = e.organizer_business_id join businesses pb on pb.id = p.business_id
  where l.id = app.event_link_live(tok) and e.visibility = 'public' $$;

-- The partner business behind a live link for this event, name and slug only, for the registration form.
create or replace function app.event_link_partner(tok text, ev uuid) returns table(business_id uuid, name text, slug text) language sql stable security definer set search_path = public as $$
  select b.id, b.display_name, b.slug from event_partner_links l join event_partners p on p.id = l.partner_id join businesses b on b.id = p.business_id
  where l.id = app.event_link_live(tok) and l.event_id = ev $$;

create or replace function app.registration_lead() returns trigger language plpgsql security definer set search_path = public as $$
declare cid uuid; ev record; reg_biz uuid; pbiz uuid; host_name text;
begin
  if new.status <> 'confirmed' then return new; end if;
  select id, title, organizer_business_id, starts_at into ev from events where id = new.event_id;
  if ev.id is null then return new; end if;
  if new.user_id is not null then
    select bm.business_id into reg_biz from business_members bm where bm.user_id = new.user_id and bm.status = 'active' and bm.business_id <> ev.organizer_business_id order by (bm.role = 'owner') desc, bm.business_id limit 1;
  end if;
  -- The host's lead.
  if new.followup_consent and not (tg_op = 'UPDATE' and old.status = 'confirmed' and old.followup_consent)
     and not (new.user_id is not null and exists (select 1 from business_members where user_id = new.user_id and business_id = ev.organizer_business_id and status = 'active')) then
    cid := app.crm_lead(ev.organizer_business_id, new.user_id, reg_biz, new.guest_name, new.guest_email, 'event', 'Registered: ' || ev.title);
    if cid is not null then
      insert into crm_activities (business_id, contact_id, kind, body, actor_user_id)
        values (ev.organizer_business_id, cid, 'event', left('Registered for ' || ev.title || ' on ' || to_char(ev.starts_at at time zone 'America/Chicago', 'FMMonth FMDD, YYYY'), 10000), new.user_id);
    end if;
  end if;
  -- The partner's lead, when the person came through a partner link and agreed to the partner following up.
  if new.partner_followup_consent and new.partner_link_id is not null and not (tg_op = 'UPDATE' and old.status = 'confirmed' and old.partner_followup_consent) then
    select p.business_id into pbiz from event_partner_links l join event_partners p on p.id = l.partner_id where l.id = new.partner_link_id;
    if pbiz is not null and pbiz <> ev.organizer_business_id
       and not (new.user_id is not null and exists (select 1 from business_members where user_id = new.user_id and business_id = pbiz and status = 'active')) then
      select display_name into host_name from businesses where id = ev.organizer_business_id;
      cid := app.crm_lead(pbiz, new.user_id, case when reg_biz = pbiz then null else reg_biz end, new.guest_name, new.guest_email, 'event', 'Registered through your link: ' || ev.title);
      if cid is not null then
        insert into crm_activities (business_id, contact_id, kind, body, actor_user_id)
          values (pbiz, cid, 'event', left('Registered through your link for ' || ev.title || ', hosted by ' || coalesce(host_name, 'another member') || ', on ' || to_char(ev.starts_at at time zone 'America/Chicago', 'FMMonth FMDD, YYYY'), 10000), new.user_id);
      end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function app.registration_lead() from public;
drop trigger event_registration_lead on event_registrations;
create trigger event_registration_lead after insert or update of status, followup_consent, partner_followup_consent on event_registrations for each row execute function app.registration_lead();
select app.grant_runtime();
