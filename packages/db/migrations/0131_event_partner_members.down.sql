drop trigger event_registration_lead on event_registrations;
create or replace function app.registration_lead() returns trigger language plpgsql security definer set search_path = public as $$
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
create trigger event_registration_lead after insert or update of status, followup_consent on event_registrations for each row execute function app.registration_lead();
drop function app.event_link_partner(text, uuid);
create or replace function app.event_link_live(tok text) returns uuid language sql stable security definer set search_path = public as $$
  select l.id from event_partner_links l join event_partners p on p.id = l.partner_id join events e on e.id = l.event_id
  where l.token = tok and (app.cur_assoc() is null or l.association_id = app.cur_assoc()) and p.status = 'approved' and app.biz_listed(p.business_id)
    and e.visibility = 'public' and e.status in ('published','canceled','completed') $$;
create or replace function app.event_embed(tok text) returns table(event_id uuid, title text, description text, kind text, starts_at timestamptz, ends_at timestamptz, time_zone text,
  venue_name text, address text, is_virtual boolean, capacity int, seats_used int, status text, canceled_reason text, guest_eligibility text, host_name text, host_slug text,
  partner_name text, partner_slug text, channel text, allowed_origins text[], updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.description, e.kind, e.starts_at, e.ends_at, e.time_zone, e.venue_name, e.address, e.virtual_url is not null, e.capacity, app.event_seats_used(e.id),
    e.status, e.canceled_reason, e.guest_eligibility, hb.display_name, hb.slug, pb.display_name, pb.slug, l.channel, p.allowed_origins, e.updated_at
  from event_partner_links l join event_partners p on p.id = l.partner_id join events e on e.id = l.event_id
  join businesses hb on hb.id = e.organizer_business_id join businesses pb on pb.id = p.business_id
  where l.id = app.event_link_live(tok) $$;
alter table event_registrations drop column partner_followup_consent;
select app.grant_runtime();
