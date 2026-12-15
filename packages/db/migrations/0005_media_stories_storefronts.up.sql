-- Media library, Member Storytelling Studio and product and service storefronts (Prompts 03 and 04).

create table media_assets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references businesses(id) on delete cascade,
  uploaded_by uuid not null references users(id),
  kind text not null check (kind in ('image','video','audio','document')),
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0),
  original_name text,
  storage_key text not null unique,
  upload_id text,
  status text not null default 'pending_upload' check (status in ('pending_upload','uploaded','scanning','clean','infected','processing','ready','failed','deleted')),
  scan_result text,
  scanned_at timestamptz,
  width int, height int, duration_ms int,
  thumbnail_key text,
  rendition_keys jsonb not null default '{}',
  captions jsonb not null default '[]',
  trim_start_ms int, trim_end_ms int,
  visibility text not null default 'members' check (visibility in ('public','members','private')),
  alt_text text check (length(alt_text) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index media_business on media_assets(business_id, created_at desc);
create trigger media_touch before update on media_assets for each row execute function app.touch();
alter table users add constraint users_avatar_fk foreign key (avatar_asset_id) references media_assets(id) on delete set null;
alter table businesses add constraint businesses_logo_fk foreign key (logo_asset_id) references media_assets(id) on delete set null;

create table media_upload_parts (
  asset_id uuid not null references media_assets(id) on delete cascade,
  part_number int not null check (part_number between 1 and 10000),
  etag text not null,
  byte_size bigint not null,
  primary key (asset_id, part_number)
);

-- Storytelling: one showcase page per business, eleven guided sections, each in English and Spanish.
create table business_pages (
  business_id uuid primary key references businesses(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','published','unpublished','removed')),
  default_locale text not null default 'en' check (default_locale in ('en','es')),
  tagline text check (length(tagline) <= 200),
  cover_asset_id uuid references media_assets(id) on delete set null,
  intro_video_asset_id uuid references media_assets(id) on delete set null,
  theme jsonb not null default '{}',
  buttons jsonb not null default '["contact","quote","meeting","products","refer","share","follow","story"]',
  booking_url text check (booking_url is null or booking_url ~ '^https://'),
  published_at timestamptz,
  updated_at timestamptz not null default now()
);
create trigger pages_touch before update on business_pages for each row execute function app.touch();

create table story_sections (
  business_id uuid not null references businesses(id) on delete cascade,
  section_key text not null check (section_key in ('who_i_am','how_started','why_started','problem_solved','products_services',
    'what_makes_different','accomplishments','community_involvement','business_goals','how_members_help_me','how_i_help_members')),
  locale text not null check (locale in ('en','es')),
  body text not null default '' check (length(body) <= 6000),
  visibility text not null default 'public' check (visibility in ('public','members','private')),
  origin text not null default 'member' check (origin in ('member','ai_draft_approved','translation_approved')),
  approved_by uuid references users(id),
  approved_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (business_id, section_key, locale)
);

create table story_media (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  asset_id uuid not null references media_assets(id) on delete cascade,
  role text not null check (role in ('logo','cover','intro_video','gallery','brochure','audio','section')),
  section_key text,
  caption text check (length(caption) <= 300),
  sort int not null default 0,
  unique (business_id, asset_id, role)
);

-- Testimonials appear only with the giver's documented consent and administrator review (16 CFR Part 465 and Part 255).
create table testimonials (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  giver_name text not null check (length(giver_name) between 1 and 120),
  giver_user_id uuid references users(id),
  giver_business_id uuid references businesses(id),
  relationship text not null check (relationship in ('customer','client','partner','member','employee','other')),
  material_connection text,
  body text not null check (length(body) between 10 and 2000),
  consent_evidence text not null,
  received_at date not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn')),
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Storytelling assistant interviews: answers are the member's own words and the only source the assistant may draw from.
create table story_interviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id),
  locale text not null check (locale in ('en','es')),
  answers jsonb not null default '{}',
  status text not null default 'in_progress' check (status in ('in_progress','drafted','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Storefront listings
create table listings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  kind text not null check (kind in ('physical','digital','service','consultation','subscription','custom_quote')),
  name text not null check (length(name) between 1 and 160),
  category text check (length(category) <= 80),
  description text check (length(description) <= 6000),
  pricing_mode text not null check (pricing_mode in ('fixed','range','request')),
  price_cents int check (price_cents >= 0),
  price_min_cents int check (price_min_cents >= 0),
  price_max_cents int check (price_max_cents >= 0),
  member_price_cents int check (member_price_cents >= 0),
  currency text not null default 'usd',
  availability text not null default 'available' check (availability in ('available','limited','preorder','unavailable','by_appointment')),
  track_inventory boolean not null default false,
  inventory_qty int check (inventory_qty >= 0),
  shipping_info text, service_area text, delivery_info text, booking_info text,
  promo_text text check (length(promo_text) <= 300),
  promo_ends_at timestamptz,
  external_url text check (external_url is null or external_url ~ '^https://'),
  terms text, return_policy text,
  primary_action text not null check (primary_action in ('buy_now','request_quote','book_now','schedule_consultation','request_information','visit_website')),
  secondary_actions text[] not null default '{}',
  demo_video_asset_id uuid references media_assets(id) on delete set null,
  featured boolean not null default false,
  visibility text not null default 'public' check (visibility in ('public','members')),
  status text not null default 'draft' check (status in ('draft','pending_review','published','rejected','suspended','archived')),
  moderation_note text,
  moderated_by uuid references users(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (setweight(to_tsvector('simple', coalesce(name,'')), 'A') ||
    setweight(to_tsvector('simple', coalesce(category,'') || ' ' || coalesce(description,'')), 'B')) stored,
  check (pricing_mode <> 'fixed' or price_cents is not null),
  check (pricing_mode <> 'range' or (price_min_cents is not null and price_max_cents is not null and price_min_cents <= price_max_cents)),
  check (primary_action <> 'buy_now' or (pricing_mode = 'fixed' and kind in ('physical','digital','subscription'))),
  check (primary_action <> 'visit_website' or external_url is not null),
  check (not track_inventory or inventory_qty is not null)
);
create index listings_business on listings(business_id, status);
create index listings_search on listings using gin(search);
create trigger listings_touch before update on listings for each row execute function app.touch();

create table listing_media (
  listing_id uuid not null references listings(id) on delete cascade,
  asset_id uuid not null references media_assets(id) on delete cascade,
  sort int not null default 0,
  primary key (listing_id, asset_id)
);
create table listing_variants (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references listings(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  sku text,
  price_cents int check (price_cents >= 0),
  inventory_qty int check (inventory_qty >= 0),
  sort int not null default 0,
  unique (listing_id, name)
);
create table collections (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  description text,
  sort int not null default 0,
  unique (business_id, name)
);
create table collection_items (
  collection_id uuid not null references collections(id) on delete cascade,
  listing_id uuid not null references listings(id) on delete cascade,
  sort int not null default 0,
  primary key (collection_id, listing_id)
);
create table saved_listings (
  user_id uuid not null references users(id) on delete cascade,
  listing_id uuid not null references listings(id) on delete cascade,
  saved_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

-- Prohibited product controls maintained by administrators.
create table prohibited_terms (
  id serial primary key,
  term text not null unique,
  category text not null,
  action text not null check (action in ('block','review')),
  added_by uuid references users(id),
  added_at timestamptz not null default now()
);

-- Row level security
alter table media_assets enable row level security;
create policy media_read on media_assets for select using (
  (visibility = 'public' and status = 'ready') or (visibility = 'members' and status = 'ready' and app.active_member())
  or uploaded_by = app.uid() or (business_id is not null and app.biz_private(business_id)) or app.has_perm('content.moderate'));
create policy media_write on media_assets for insert with check (uploaded_by = app.uid() and (business_id is null or app.in_biz(business_id)));
create policy media_update on media_assets for update using (uploaded_by = app.uid() or (business_id is not null and app.biz_manage(business_id)) or app.has_perm('content.moderate'));
alter table media_upload_parts enable row level security;
create policy mup on media_upload_parts using (exists (select 1 from media_assets a where a.id = asset_id and a.uploaded_by = app.uid()))
  with check (exists (select 1 from media_assets a where a.id = asset_id and a.uploaded_by = app.uid()));

alter table business_pages enable row level security;
create policy pages_read on business_pages for select using ((status = 'published' and app.biz_listed(business_id)) or app.in_biz(business_id) or app.has_perm('stories.review'));
create policy pages_write on business_pages for all using (app.biz_manage(business_id) or app.has_perm('stories.review')) with check (app.biz_manage(business_id) or app.has_perm('stories.review'));

alter table story_sections enable row level security;
create policy ss_read on story_sections for select using (
  app.in_biz(business_id) or app.has_perm('stories.review') or (exists (select 1 from business_pages p where p.business_id = story_sections.business_id and p.status = 'published')
    and app.biz_listed(business_id) and (visibility = 'public' or (visibility = 'members' and app.active_member()))));
create policy ss_write on story_sections for all using (app.biz_manage(business_id)) with check (app.biz_manage(business_id));

alter table story_media enable row level security;
create policy sm_read on story_media for select using (true);
create policy sm_write on story_media for all using (app.biz_manage(business_id)) with check (app.biz_manage(business_id));

alter table testimonials enable row level security;
create policy t_read on testimonials for select using ((status = 'approved' and app.biz_listed(business_id)) or app.in_biz(business_id) or app.has_perm('stories.review') or giver_user_id = app.uid());
create policy t_insert on testimonials for insert with check (app.biz_manage(business_id) or giver_user_id = app.uid());
create policy t_update on testimonials for update using (app.has_perm('stories.review') or (app.biz_manage(business_id) and status <> 'approved') or giver_user_id = app.uid());

alter table story_interviews enable row level security;
create policy si on story_interviews using (app.in_biz(business_id) and user_id = app.uid()) with check (app.in_biz(business_id) and user_id = app.uid());

alter table listings enable row level security;
create policy l_read on listings for select using (
  (status = 'published' and app.biz_listed(business_id) and (visibility = 'public' or app.active_member())) or app.in_biz(business_id) or app.has_perm('products.moderate'));
create policy l_insert on listings for insert with check (app.biz_manage(business_id));
create policy l_update on listings for update using (app.biz_manage(business_id) or app.has_perm('products.moderate'));
create policy l_delete on listings for delete using (app.biz_manage(business_id));

alter table listing_media enable row level security;
create policy lm_read on listing_media for select using (exists (select 1 from listings l where l.id = listing_id));
create policy lm_write on listing_media for all using (exists (select 1 from listings l where l.id = listing_id and app.biz_manage(l.business_id)))
  with check (exists (select 1 from listings l where l.id = listing_id and app.biz_manage(l.business_id)));
alter table listing_variants enable row level security;
create policy lv_read on listing_variants for select using (exists (select 1 from listings l where l.id = listing_id));
create policy lv_write on listing_variants for all using (exists (select 1 from listings l where l.id = listing_id and app.biz_manage(l.business_id)))
  with check (exists (select 1 from listings l where l.id = listing_id and app.biz_manage(l.business_id)));
alter table collections enable row level security;
create policy c_read on collections for select using (true);
create policy c_write on collections for all using (app.biz_manage(business_id)) with check (app.biz_manage(business_id));
alter table collection_items enable row level security;
create policy ci_read on collection_items for select using (true);
create policy ci_write on collection_items for all using (exists (select 1 from collections c where c.id = collection_id and app.biz_manage(c.business_id)))
  with check (exists (select 1 from collections c where c.id = collection_id and app.biz_manage(c.business_id)));
alter table saved_listings enable row level security;
create policy sl on saved_listings using (user_id = app.uid()) with check (user_id = app.uid());
alter table prohibited_terms enable row level security;
create policy pt_read on prohibited_terms for select using (true);
create policy pt_write on prohibited_terms for all using (app.has_perm('products.moderate')) with check (app.has_perm('products.moderate'));

select app.grant_runtime();
