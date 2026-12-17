-- E-09 Add to My Site (MBP 11): approved partner businesses place a published public event on their own websites with a responsive embed,
-- a link card and an add-to-calendar download. Each partner and channel gets a distinct referral link to the same event, and every link feeds
-- one registration list with the event's capacity, duplicate protection, cancellations and waitlist. Embeds expose public fields only and
-- may be framed only by the origins the partner lists. Canceling the event stops its scheduled posts and leaves a notice on the event page.
create table event_partners (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  event_id uuid not null references events(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  status text not null default 'invited' check (status in ('invited','approved','declined','removed')),
  allowed_origins text[] not null default '{}' check (cardinality(allowed_origins) <= 10),
  invited_by uuid not null references users(id),
  decided_by uuid references users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (event_id, business_id)
);
create index event_partners_biz on event_partners(business_id, created_at desc);

create table event_partner_links (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  partner_id uuid not null references event_partners(id) on delete cascade,
  event_id uuid not null references events(id) on delete cascade,
  channel text not null check (channel in ('website','embed','link_card','email','social','print','other')),
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{16}$'),
  clicks int not null default 0,
  last_click_at timestamptz,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  unique (partner_id, channel)
);

alter table event_registrations add column partner_link_id uuid references event_partner_links(id) on delete set null;
create index registrations_partner_link on event_registrations(partner_link_id) where partner_link_id is not null;

create or replace function app.event_partner_biz(p uuid) returns uuid language sql stable security definer set search_path = public as $$ select business_id from event_partners where id = p $$;
create or replace function app.event_partner_event(p uuid) returns uuid language sql stable security definer set search_path = public as $$ select event_id from event_partners where id = p $$;

-- A partner may not be able to read the event row yet (public events wait for approval), so the partner's view of the event comes from here.
create or replace function app.event_partner_info(p uuid) returns table(title text, starts_at timestamptz, status text, visibility text, organizer_business_id uuid, host_name text)
language sql stable security definer set search_path = public as $$
  select e.title, e.starts_at, e.status, e.visibility, e.organizer_business_id, b.display_name from event_partners x join events e on e.id = x.event_id join businesses b on b.id = e.organizer_business_id
  where x.id = p and (app.event_owner(x.event_id) or app.in_biz(x.business_id)) $$;

alter table event_partners enable row level security;
alter table event_partner_links enable row level security;
create policy assoc_scope on event_partners as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on event_partner_links as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
-- The host sees and invites partners; a partner business sees its own partner rows and answers them.
create policy ep_r on event_partners for select using (app.event_owner(event_id) or app.in_biz(business_id));
create policy ep_i on event_partners for insert with check (invited_by = app.uid() and app.event_owner(event_id));
create policy ep_u on event_partners for update using (app.event_owner(event_id) or app.biz_manage(business_id)) with check (app.event_owner(event_id) or app.biz_manage(business_id));
create policy epl_r on event_partner_links for select using (app.event_owner(event_id) or app.in_biz(app.event_partner_biz(partner_id)));
create policy epl_i on event_partner_links for insert with check (created_by = app.uid() and app.biz_manage(app.event_partner_biz(partner_id))
  and event_id = app.event_partner_event(partner_id) and exists (select 1 from event_partners p where p.id = partner_id and p.status = 'approved'));

-- A link works while its partner is approved, the partner business is in standing, and the event is public and published or canceled
-- (a canceled event keeps showing its notice). Drafts, pending and suspended events are never exposed.
create or replace function app.event_link_live(tok text) returns uuid language sql stable security definer set search_path = public as $$
  select l.id from event_partner_links l join event_partners p on p.id = l.partner_id join events e on e.id = l.event_id
  where l.token = tok and (app.cur_assoc() is null or l.association_id = app.cur_assoc()) and p.status = 'approved' and app.biz_listed(p.business_id)
    and e.visibility = 'public' and e.status in ('published','canceled','completed') $$;

-- Public fields only, for the embed and the link card. No registrant data, no virtual meeting link.
create or replace function app.event_embed(tok text) returns table(event_id uuid, title text, description text, kind text, starts_at timestamptz, ends_at timestamptz, time_zone text,
  venue_name text, address text, is_virtual boolean, capacity int, seats_used int, status text, canceled_reason text, guest_eligibility text, host_name text, host_slug text,
  partner_name text, partner_slug text, channel text, allowed_origins text[], updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.description, e.kind, e.starts_at, e.ends_at, e.time_zone, e.venue_name, e.address, e.virtual_url is not null, e.capacity, app.event_seats_used(e.id),
    e.status, e.canceled_reason, e.guest_eligibility, hb.display_name, hb.slug, pb.display_name, pb.slug, l.channel, p.allowed_origins, e.updated_at
  from event_partner_links l join event_partners p on p.id = l.partner_id join events e on e.id = l.event_id
  join businesses hb on hb.id = e.organizer_business_id join businesses pb on pb.id = p.business_id
  where l.id = app.event_link_live(tok) $$;

create or replace function app.event_link_click(tok text) returns uuid language plpgsql volatile security definer set search_path = public as $$
declare lid uuid; ev uuid;
begin
  lid := app.event_link_live(tok);
  if lid is null then return null; end if;
  update event_partner_links set clicks = clicks + 1, last_click_at = now() where id = lid returning event_id into ev;
  return ev;
end $$;

-- The live link for a registration, only when it belongs to this event.
create or replace function app.event_link_for(tok text, ev uuid) returns uuid language sql stable security definer set search_path = public as $$
  select l.id from event_partner_links l where l.id = app.event_link_live(tok) and l.event_id = ev $$;

-- Registration counts by partner link for the host and the partner, counts only.
create or replace function app.event_link_regs(lid uuid) returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(r.quantity),0)::int from event_registrations r join event_partner_links l on l.id = r.partner_link_id
  where r.partner_link_id = lid and r.status in ('confirmed','pending_payment','waitlisted') and (app.event_owner(l.event_id) or app.in_biz(app.event_partner_biz(l.partner_id))) $$;

-- Canceling stops the event's scheduled posts by any member (they return to draft with no time set).
create or replace function app.event_stop_scheduled_posts(e uuid) returns integer language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  if not (app.event_owner(e) or app.has_perm('events.manage') or app.has_perm('events.approve')) then return 0; end if;
  update posts set status = 'draft', scheduled_at = null where event_id = e and status = 'scheduled';
  get diagnostics n = row_count;
  return n;
end $$;

insert into notification_event_defaults(event_key, in_app, push, email, sms) values ('event.partner', 'immediate', 'off', 'off', 'off') on conflict do nothing;
select app.grant_runtime();
