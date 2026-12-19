-- RR-184: member events are for collaboration. Steven (Dec 19): members announce their events, invite members and partner with other
-- members as co-hosts, and anyone who wants to attend contacts the host. THE NET never registers people, sells tickets, checks people in
-- or collects follow-up consent for a member's event. THE NET's own events (network_event = true, set only by THE NET's events office)
-- keep registration, tickets, check-in and surveys. Existing rows are left as they are.
alter table events add column network_event boolean not null default false;

-- Only THE NET's events office can mark an event as THE NET's own, on insert or update.
create or replace function app.network_event_guard() returns trigger language plpgsql as $$
begin
  if current_user = 'thenet_app' and new.network_event and (tg_op = 'INSERT' or not old.network_event) and not app.has_perm('events.manage') then
    raise exception 'network_event_staff_only' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger network_event_guard before insert or update of network_event on events for each row execute function app.network_event_guard();

-- No new registration of any kind (member, guest, invite answer, partner link) on a member event. Past registrations stay on record.
create or replace function app.member_event_no_registration() returns trigger language plpgsql as $$
begin
  if exists (select 1 from events e where e.id = new.event_id and not e.network_event) then
    raise exception 'member_event_no_registration' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger member_event_no_registration before insert on event_registrations for each row execute function app.member_event_no_registration();
create trigger member_event_no_tickets before insert on ticket_types for each row execute function app.member_event_no_registration();

-- Co-hosts: partner member businesses that accepted, in good standing. Names and slugs only, readable by anyone who can see the event.
create or replace function app.event_cohosts(e uuid) returns table(business_id uuid, name text, slug text) language sql stable security definer set search_path = public as $$
  select b.id, b.display_name, b.slug from event_partners p join businesses b on b.id = p.business_id
  where p.event_id = e and p.status = 'approved' and app.biz_listed(b.id) and (app.cur_assoc() is null or p.association_id = app.cur_assoc())
  order by p.decided_at nulls last, b.display_name $$;

-- Whether an event is THE NET's own, for partner and invite screens that read through other definer views.
create or replace function app.event_is_network(e uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select network_event from events where id = e), false) $$;

-- When THE NET's events office takes on a member's event, it gets a free general admission ticket if it has none. Ticket rows are
-- otherwise written only by the event's host, so this runs as definer and checks the office permission itself.
create or replace function app.network_event_default_ticket(e uuid) returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not app.has_perm('events.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from events where id = e and network_event) then raise exception 'not_network_event'; end if;
  insert into ticket_types(event_id, name, price_cents, members_only, sort)
    select e, 'General admission', 0, false, 0 where not exists (select 1 from ticket_types where event_id = e);
end $$;

select app.grant_runtime();
