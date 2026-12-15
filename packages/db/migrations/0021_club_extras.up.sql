-- Club extras: contact messages, saved items, introductions, storefront inquiries, whiteboards, government bids,
-- white label branding, chapters, partner associations and event invite reminders.

-- ---------------------------------------------------------------- contact messages
-- Sent from the public contact page. Nothing is emailed; staff read them in the Admin Console.
create table contact_messages (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  name text not null check (length(name) between 2 and 120),
  email citext not null check (length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (length(phone) <= 40),
  business_name text check (length(business_name) <= 160),
  topic text not null check (topic in ('membership','events','sponsorship','spotlight','media','support','other')),
  message text not null check (length(message) between 10 and 4000),
  consent_reply boolean not null check (consent_reply),
  status text not null default 'new' check (status in ('new','handled','spam')),
  handled_by uuid references users(id),
  handled_at timestamptz,
  staff_note text check (length(staff_note) <= 2000),
  created_at timestamptz not null default now()
);
create index contact_messages_open on contact_messages(association_id, status, created_at desc);

-- ---------------------------------------------------------------- saved items
-- Posts and listings keep their own saved tables; these cover everything else a member can bookmark.
create table saved_items (
  user_id uuid not null references users(id) on delete cascade,
  association_id uuid not null default app.cur_assoc() references associations(id),
  kind text not null check (kind in ('business','event','job','resource','exchange','discussion','course')),
  ref_id uuid not null,
  note text check (length(note) <= 300),
  saved_at timestamptz not null default now(),
  primary key (user_id, kind, ref_id)
);

-- ---------------------------------------------------------------- introductions (matchmaker)
-- A member asks for an introduction to another member business, either through a member who knows them or through club staff.
create table intro_requests (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  requester_user_id uuid not null references users(id),
  target_business_id uuid not null references businesses(id) on delete cascade,
  connector_business_id uuid references businesses(id) on delete set null,
  reason text not null check (length(reason) between 10 and 1500),
  status text not null default 'requested' check (status in ('requested','introduced','declined','accepted','passed','withdrawn')),
  connector_note text check (length(connector_note) <= 1500),
  target_note text check (length(target_note) <= 1500),
  decided_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (business_id <> target_business_id),
  check (connector_business_id is null or (connector_business_id <> business_id and connector_business_id <> target_business_id))
);
create index intro_requests_parties on intro_requests(business_id, target_business_id, connector_business_id);

-- ---------------------------------------------------------------- storefront inquiries
-- Rules: consent is required, a business cannot inquire about its own listing, bookings are for services and must be in the future.
create table listing_inquiries (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  listing_id uuid not null references listings(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,        -- seller
  from_user_id uuid not null references users(id),
  from_business_id uuid references businesses(id) on delete set null,
  kind text not null check (kind in ('inquiry','booking')),
  message text not null check (length(message) between 5 and 2000),
  preferred_at timestamptz,
  quantity int check (quantity is null or quantity between 1 and 10000),
  consent_given boolean not null check (consent_given),
  status text not null default 'new' check (status in ('new','replied','booked','declined','closed','withdrawn')),
  seller_reply text check (length(seller_reply) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (from_business_id is null or from_business_id <> business_id),
  check (kind = 'inquiry' or preferred_at is not null)
);
create index listing_inquiries_seller on listing_inquiries(business_id, status, created_at desc);
create index listing_inquiries_buyer on listing_inquiries(from_user_id, created_at desc);

-- ---------------------------------------------------------------- whiteboards
-- A board belongs to one business team or to one collaboration room.
create table whiteboards (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid references businesses(id) on delete cascade,
  room_id uuid references collab_rooms(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  created_by uuid not null references users(id),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((business_id is null) <> (room_id is null))
);
create table whiteboard_notes (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references whiteboards(id) on delete cascade,
  author_user_id uuid not null references users(id),
  lane text not null default 'ideas' check (lane in ('ideas','doing','done','questions','decisions')),
  body text not null check (length(body) between 1 and 1000),
  color text not null default 'ivory' check (color in ('ivory','gold','emerald','rose','slate')),
  link_url text check (link_url ~ '^https://' and length(link_url) <= 500),
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index whiteboard_notes_board on whiteboard_notes(board_id, lane, sort);
create or replace function app.board_ok(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from whiteboards w where w.id = b and ((w.business_id is not null and app.in_biz(w.business_id)) or (w.room_id is not null and app.room_member(w.room_id)))) $$;

-- ---------------------------------------------------------------- government bids
-- A private bid tracker per business. Opportunities are entered by the member; nothing is pulled from SAM.gov without a key.
create table gov_bids (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id),
  title text not null check (length(title) between 3 and 200),
  agency text not null check (length(agency) between 2 and 200),
  level text not null default 'federal' check (level in ('federal','state','county','city','school_district','transit','other')),
  solicitation_no text check (length(solicitation_no) <= 80),
  source_url text check (source_url ~ '^https://' and length(source_url) <= 500),
  naics text check (naics ~ '^[0-9]{2,6}$'),
  set_aside text check (set_aside in ('none','small_business','8a','hubzone','wosb','edwosb','sdvosb','vosb','hub_texas','mbe','wbe','dbe','other')),
  due_at timestamptz,
  questions_due_at timestamptz,
  est_value_cents bigint check (est_value_cents is null or est_value_cents >= 0),
  status text not null default 'watching' check (status in ('watching','preparing','submitted','awarded','not_awarded','no_bid','canceled')),
  award_value_cents bigint check (award_value_cents is null or award_value_cents >= 0),
  notes text check (length(notes) <= 4000),
  checklist jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index gov_bids_biz on gov_bids(business_id, due_at);

-- ---------------------------------------------------------------- white label branding
-- Every saved version is kept. One version is live at a time; rollback makes an older version live again.
create table association_brand_versions (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  version int not null,
  brand_name text not null check (length(brand_name) between 2 and 80),
  tagline text check (length(tagline) <= 160),
  preset text not null default 'club' check (preset in ('club','spotlight','custom')),
  colors jsonb not null,          -- {dark, accent, light, ink} as #rrggbb
  heading_font text not null check (heading_font in ('Cormorant Garamond','Inter','Georgia')),
  body_font text not null check (body_font in ('Inter','Georgia','system')),
  logo_asset_id uuid references media_assets(id) on delete set null,
  support_email citext,
  live boolean not null default false,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  made_live_at timestamptz,
  unique (association_id, version)
);
create unique index one_live_brand on association_brand_versions(association_id) where live;
create or replace function app.live_brand() returns table(brand_name text, tagline text, preset text, colors jsonb, heading_font text, body_font text, version int)
language sql stable security definer set search_path = public as $$
  select brand_name, tagline, preset, colors, heading_font, body_font, version from association_brand_versions where association_id = app.cur_assoc() and live $$;

-- ---------------------------------------------------------------- chapters
create table chapters (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  name text not null check (length(name) between 2 and 120),
  city text check (length(city) <= 120),
  region text check (length(region) <= 120),
  meets text check (length(meets) <= 200),
  lead_user_id uuid references users(id),
  status text not null default 'forming' check (status in ('forming','active','paused','closed')),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  unique (association_id, name)
);
create table chapter_members (
  chapter_id uuid not null references chapters(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  joined_by uuid not null references users(id),
  joined_at timestamptz not null default now(),
  primary key (chapter_id, business_id)
);

-- ---------------------------------------------------------------- partner associations
-- One association proposes, the other association's owner accepts. Nothing is shared until both sides agree on the scope.
create table association_partnerships (
  id uuid primary key default gen_random_uuid(),
  from_association_id uuid not null references associations(id),
  to_association_id uuid not null references associations(id),
  scope text[] not null check (scope <@ array['events','referrals','directory_listing','spotlight','sponsors']::text[] and cardinality(scope) >= 1),
  message text check (length(message) <= 1000),
  status text not null default 'proposed' check (status in ('proposed','active','declined','ended')),
  proposed_by uuid not null references users(id),
  decided_by uuid references users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (from_association_id <> to_association_id)
);
create unique index one_open_partnership on association_partnerships(least(from_association_id, to_association_id), greatest(from_association_id, to_association_id)) where status in ('proposed','active');

-- ---------------------------------------------------------------- event invite reminders
alter table event_invites add column reminders int not null default 0, add column last_reminded_at timestamptz;
alter table events add column invite_reminders int not null default 0, add column last_invite_reminder_at timestamptz;

-- ---------------------------------------------------------------- row level security
do $$
declare t text;
begin
  foreach t in array array['contact_messages','saved_items','intro_requests','listing_inquiries','whiteboards','gov_bids','association_brand_versions','chapters'] loop
    execute format('create trigger %I before insert on %I for each row execute function app.inherit_assoc()', t || '_assoc', t);
    execute format('create trigger %I before update on %I for each row execute function app.freeze_assoc()', t || '_assoc_frozen', t);
    execute format('alter table %I enable row level security', t);
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
  end loop;
  foreach t in array array['whiteboard_notes','chapter_members','association_partnerships'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
  foreach t in array array['intro_requests','listing_inquiries','whiteboards','whiteboard_notes','gov_bids'] loop
    execute format('create trigger %I before update on %I for each row execute function app.touch()', t || '_touch', t);
  end loop;
end $$;

create policy cm_i on contact_messages for insert with check (status = 'new' and handled_by is null);
create policy cm_r on contact_messages for select using (app.has_perm('support.manage') or app.has_perm('members.approve'));
create policy cm_u on contact_messages for update using (app.has_perm('support.manage') or app.has_perm('members.approve'));

create policy si_all on saved_items for all using (user_id = app.uid()) with check (user_id = app.uid());

create policy ir_r on intro_requests for select using (app.in_biz(business_id) or app.in_biz(target_business_id) or (connector_business_id is not null and app.in_biz(connector_business_id))
  or (connector_business_id is null and app.has_perm('members.read')));
create policy ir_i on intro_requests for insert with check (app.in_biz(business_id) and requester_user_id = app.uid() and app.active_member() and app.biz_listed(target_business_id)
  and (connector_business_id is null or app.biz_listed(connector_business_id)));
create policy ir_u on intro_requests for update using (app.in_biz(business_id) or app.in_biz(target_business_id) or (connector_business_id is not null and app.in_biz(connector_business_id))
  or (connector_business_id is null and app.has_perm('members.read')));

create policy li_r on listing_inquiries for select using (app.in_biz(business_id) or from_user_id = app.uid() or app.has_perm('products.moderate'));
create policy li_i on listing_inquiries for insert with check (from_user_id = app.uid() and app.active_member() and not app.in_biz(business_id)
  and (from_business_id is null or app.in_biz(from_business_id))
  and exists (select 1 from listings l where l.id = listing_id and l.business_id = listing_inquiries.business_id and l.status = 'published'));
create policy li_u on listing_inquiries for update using (app.in_biz(business_id) or from_user_id = app.uid());

create policy wb_r on whiteboards for select using ((business_id is not null and app.in_biz(business_id)) or (room_id is not null and app.room_member(room_id)));
create policy wb_i on whiteboards for insert with check (created_by = app.uid() and app.active_member() and ((business_id is not null and app.in_biz(business_id)) or (room_id is not null and app.room_member(room_id))));
create policy wb_u on whiteboards for update using ((business_id is not null and app.in_biz(business_id)) or (room_id is not null and app.room_member(room_id)));
create policy wn_r on whiteboard_notes for select using (app.board_ok(board_id));
create policy wn_i on whiteboard_notes for insert with check (author_user_id = app.uid() and app.board_ok(board_id) and app.active_member());
create policy wn_u on whiteboard_notes for update using (app.board_ok(board_id));
create policy wn_d on whiteboard_notes for delete using (author_user_id = app.uid() or exists (select 1 from whiteboards w where w.id = board_id and w.created_by = app.uid()));

create policy gb_all on gov_bids for all using (app.in_biz(business_id)) with check (app.in_biz(business_id) and app.active_member());

create policy br_r on association_brand_versions for select using (app.has_perm('association.manage') or app.has_perm('platform.associations.manage'));
create policy br_w on association_brand_versions for all using (app.has_perm('association.manage') or app.has_perm('platform.associations.manage'))
  with check (app.has_perm('association.manage') or app.has_perm('platform.associations.manage'));

create policy ch_r on chapters for select using (app.active_member() or app.has_perm('communities.manage') or app.has_perm('association.manage'));
create policy ch_w on chapters for all using (app.has_perm('communities.manage') or app.has_perm('association.manage') or lead_user_id = app.uid())
  with check (app.has_perm('communities.manage') or app.has_perm('association.manage') or lead_user_id = app.uid());
create policy chm_r on chapter_members for select using (exists (select 1 from chapters c where c.id = chapter_id));
create policy chm_i on chapter_members for insert with check (joined_by = app.uid() and app.in_biz(business_id) and app.active_member()
  and exists (select 1 from chapters c where c.id = chapter_id and c.status in ('forming','active')));
create policy chm_d on chapter_members for delete using (app.in_biz(business_id) or app.has_perm('communities.manage'));

create policy ap_r on association_partnerships for select using ((from_association_id = app.cur_assoc() or to_association_id = app.cur_assoc())
  and (app.active_member() or app.has_perm('association.manage')));
create policy ap_i on association_partnerships for insert with check (from_association_id = app.cur_assoc() and proposed_by = app.uid() and status = 'proposed' and app.has_perm('association.manage'));
create policy ap_u on association_partnerships for update using ((from_association_id = app.cur_assoc() or to_association_id = app.cur_assoc()) and app.has_perm('association.manage'));

-- ---------------------------------------------------------------- industry report
-- Counts per industry from live records only. Counts under three are shown as fewer than three.
create or replace function app.industry_report() returns table(industry_id int, industry text, members int, listings int, open_jobs int, open_quotes int, upcoming_events int)
language sql stable security definer set search_path = public as $$
  with mb as (
    select b.id, b.primary_industry_id from businesses b join memberships m on m.business_id = b.id and m.status in ('active','past_due','grace')
    where b.status = 'active' and b.association_id = app.cur_assoc())
  select i.id, i.name_en,
    (select count(*)::int from mb where mb.primary_industry_id = i.id),
    (select count(*)::int from listings l join mb on mb.id = l.business_id where mb.primary_industry_id = i.id and l.status = 'published'),
    (select count(*)::int from jobs j join mb on mb.id = j.business_id where mb.primary_industry_id = i.id and j.status = 'open'),
    (select count(*)::int from quote_requests q where q.industry_id = i.id and q.status = 'open' and q.association_id = app.cur_assoc()),
    (select count(*)::int from events e join mb on mb.id = e.organizer_business_id where mb.primary_industry_id = i.id and e.status = 'published' and e.starts_at > now())
  from industries i
  where (app.active_member() or app.has_perm('reports.manage'))
    and exists (select 1 from mb where mb.primary_industry_id = i.id)
  order by 3 desc, 2 $$;

revoke all on function app.industry_report() from public;
revoke all on function app.board_ok(uuid) from public;
revoke all on function app.live_brand() from public;

insert into notification_event_defaults values
  ('intro.request','immediate','immediate','daily','off'),
  ('intro.made','immediate','immediate','daily','off'),
  ('listing.inquiry','immediate','immediate','daily','off'),
  ('listing.inquiry_reply','immediate','immediate','daily','off'),
  ('event.invite_reminder','immediate','immediate','off','off'),
  ('partnership.proposed','immediate','immediate','daily','off')
on conflict do nothing;

select app.grant_runtime();
