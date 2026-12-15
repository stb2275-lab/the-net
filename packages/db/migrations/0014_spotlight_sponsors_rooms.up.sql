-- Spotlight interviews and Spotlight of the Month, the content library, the share scoreboard, sponsors, collaboration rooms and monthly pairings.

create table spotlight_interviews (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id),
  preferred_month date not null check (extract(day from preferred_month) = 1),
  topics text not null check (length(topics) between 5 and 2000),
  status text not null default 'requested' check (status in ('requested','scheduled','recorded','approved','declined','canceled')),
  scheduled_at timestamptz,
  location text check (length(location) <= 300),
  prep_notes text check (length(prep_notes) <= 4000),          -- written by the Spotlight team for the member
  honoree_consent_at timestamptz,                               -- the member agreed to publication of the recorded material
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table spotlight_features (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  month date not null check (extract(day from month) = 1),
  business_id uuid not null references businesses(id) on delete restrict,
  interview_id uuid references spotlight_interviews(id) on delete set null,
  headline text not null check (length(headline) between 5 and 160),
  story text not null check (length(story) between 20 and 8000),
  video_url text check (video_url ~ '^https://' and length(video_url) <= 500),
  status text not null default 'draft' check (status in ('draft','published','withdrawn')),
  published_at timestamptz,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  unique (association_id, month)
);
create table library_items (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,   -- the business the item features
  feature_id uuid references spotlight_features(id) on delete set null,
  kind text not null check (kind in ('clip','photo','story','quote','graphic')),
  title text not null check (length(title) between 3 and 160),
  url text not null check (url ~ '^https://' and length(url) <= 500),
  caption text check (length(caption) <= 1000),
  approved_at timestamptz,                                       -- set by the featured business before members share it
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create table shares (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,          -- the business that shared
  user_id uuid not null references users(id),
  featured_business_id uuid not null references businesses(id) on delete cascade,
  item_id uuid references library_items(id) on delete set null,
  platform text not null check (platform in ('linkedin','facebook','instagram','x','tiktok','youtube','email','other')),
  url text not null check (url ~ '^https://' and length(url) <= 500),
  created_at timestamptz not null default now(),
  unique (business_id, url),
  check (business_id <> featured_business_id)
);

create table sponsor_tiers (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,29}$'),
  name text not null check (length(name) between 2 and 60),
  rank int not null default 100,
  price_cents bigint check (price_cents is null or price_cents >= 0),   -- shown only when the association publishes it
  interval text check (interval in ('month','quarter','year','event')),
  benefits text[] not null default '{}',
  active boolean not null default true,
  unique (association_id, key)
);
create table sponsor_applications (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id),
  tier_id uuid not null references sponsor_tiers(id),
  message text check (length(message) <= 2000),
  status text not null default 'pending' check (status in ('pending','approved','declined','ended')),
  starts_on date, ends_on date,
  decided_by uuid references users(id), decided_at timestamptz, decision_note text,
  created_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create table collab_rooms (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  name text not null check (length(name) between 3 and 120),
  kind text not null check (kind in ('industry','project','pairing')),
  industry_id int references industries(id),
  description text check (length(description) <= 2000),
  open_to_join boolean not null default true,
  created_by uuid not null references users(id),
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now()
);
create table collab_room_members (
  room_id uuid not null references collab_rooms(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  business_id uuid references businesses(id) on delete set null,
  role text not null default 'member' check (role in ('host','member')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create table collab_room_posts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references collab_rooms(id) on delete cascade,
  user_id uuid not null references users(id),
  body_enc text not null,                                         -- encrypted by the API with a key bound to the room
  created_at timestamptz not null default now()
);
create table pairings (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  month date not null check (extract(day from month) = 1),
  business_a uuid not null references businesses(id) on delete cascade,
  business_b uuid not null references businesses(id) on delete cascade,
  room_id uuid references collab_rooms(id) on delete set null,
  created_at timestamptz not null default now(),
  check (business_a < business_b),
  unique (association_id, month, business_a), unique (association_id, month, business_b)
);

create or replace function app.room_member(r uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from collab_room_members where room_id = r and user_id = app.uid()) $$;

do $$
declare t text;
begin
  foreach t in array array['spotlight_interviews','spotlight_features','library_items','shares','sponsor_tiers','sponsor_applications','collab_rooms','pairings'] loop
    execute format('create trigger %I before insert on %I for each row execute function app.inherit_assoc()', t || '_assoc', t);
    execute format('create trigger %I before update on %I for each row execute function app.freeze_assoc()', t || '_assoc_frozen', t);
    execute format('alter table %I enable row level security', t);
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
  end loop;
  foreach t in array array['collab_room_members','collab_room_posts'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
create trigger spotlight_interviews_touch before update on spotlight_interviews for each row execute function app.touch();

create policy si_r on spotlight_interviews for select using (app.in_biz(business_id) or app.has_perm('spotlight.manage'));
create policy si_i on spotlight_interviews for insert with check (app.in_biz(business_id) and user_id = app.uid() and app.active_member());
create policy si_u on spotlight_interviews for update using (app.in_biz(business_id) or app.has_perm('spotlight.manage'));
-- Published features are public; drafts belong to the Spotlight team.
create policy sf_r on spotlight_features for select using (status = 'published' or app.has_perm('spotlight.manage') or app.in_biz(business_id));
create policy sf_w on spotlight_features for all using (app.has_perm('spotlight.manage')) with check (app.has_perm('spotlight.manage') and (status <> 'published' or app.has_perm('spotlight.publish')));
create policy li_r on library_items for select using ((approved_at is not null and app.active_member()) or app.in_biz(business_id) or app.has_perm('spotlight.manage'));
create policy li_i on library_items for insert with check (created_by = app.uid() and (app.in_biz(business_id) or app.has_perm('spotlight.manage')));
create policy li_u on library_items for update using (app.in_biz(business_id) or app.has_perm('spotlight.manage'));
create policy li_d on library_items for delete using (app.in_biz(business_id) or app.has_perm('spotlight.manage'));
create policy sh_r on shares for select using (app.active_member() or app.in_biz(business_id));
create policy sh_i on shares for insert with check (app.in_biz(business_id) and user_id = app.uid() and app.active_member() and app.biz_listed(featured_business_id));
create policy sh_d on shares for delete using (app.in_biz(business_id) or app.has_perm('content.moderate'));
create policy st_r on sponsor_tiers for select using (true);
create policy st_w on sponsor_tiers for all using (app.has_perm('sponsors.manage')) with check (app.has_perm('sponsors.manage'));
create policy sa_r on sponsor_applications for select using (status = 'approved' or app.in_biz(business_id) or app.has_perm('sponsors.manage'));
create policy sa_i on sponsor_applications for insert with check (app.biz_manage(business_id) and user_id = app.uid() and status = 'pending');
create policy sa_u on sponsor_applications for update using (app.has_perm('sponsors.manage'));
create policy cr_r on collab_rooms for select using (app.active_member() and (open_to_join or app.room_member(id)) or app.has_perm('communities.manage'));
create policy cr_i on collab_rooms for insert with check (created_by = app.uid() and (app.active_member() or app.has_perm('communities.manage')));
create policy cr_u on collab_rooms for update using (created_by = app.uid() or app.has_perm('communities.manage'));
create policy crm_r on collab_room_members for select using (app.room_member(room_id) or app.has_perm('communities.manage'));
create policy crm_i on collab_room_members for insert with check ((user_id = app.uid() and app.active_member() and exists (select 1 from collab_rooms r where r.id = room_id and r.open_to_join and r.status = 'active'))
  or exists (select 1 from collab_rooms r where r.id = room_id and r.created_by = app.uid()) or app.has_perm('communities.manage'));
create policy crm_d on collab_room_members for delete using (user_id = app.uid() or app.has_perm('communities.manage'));
create policy crp_r on collab_room_posts for select using (app.room_member(room_id));
create policy crp_i on collab_room_posts for insert with check (user_id = app.uid() and app.room_member(room_id));
create policy pr_r on pairings for select using (app.in_biz(business_a) or app.in_biz(business_b) or app.has_perm('communities.manage'));
create policy pr_w on pairings for all using (app.has_perm('communities.manage')) with check (app.has_perm('communities.manage'));

insert into notification_event_defaults values
  ('spotlight.update','immediate','immediate','immediate','off'),
  ('sponsor.decision','immediate','off','immediate','off'),
  ('pairing.new','immediate','immediate','weekly','off'),
  ('library.approval','immediate','off','daily','off')
on conflict do nothing;

select app.grant_runtime();
