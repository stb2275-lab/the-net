-- RR-135 (C21-0160 brand asset storage; matching member app R-135): each member business keeps a private brand kit: tagline, up to 8
-- colors (label and #RRGGBB), fonts, brand voice, usage notes, and up to 20 brand files (PNG, JPEG, GIF, WebP, SVG, PDF or ZIP, 5 MB each)
-- with a SHA-256 checked on download. Only people in the business read it; the owner and managers change it. No office access.
create table brand_kits (
  business_id uuid primary key references businesses(id) on delete cascade,
  tagline text check (tagline is null or char_length(tagline) <= 160),
  colors jsonb not null default '[]'::jsonb check (jsonb_typeof(colors) = 'array' and jsonb_array_length(colors) <= 8),
  fonts text check (fonts is null or char_length(fonts) <= 200),
  voice text check (voice is null or char_length(voice) <= 1000),
  usage_notes text check (usage_notes is null or char_length(usage_notes) <= 1000),
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);
create table brand_files (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  filename text not null check (char_length(filename) between 3 and 200),
  content_type text not null check (content_type in ('image/png','image/jpeg','image/gif','image/webp','image/svg+xml','application/pdf','application/zip')),
  bytes bytea not null,
  size_bytes int not null check (size_bytes between 1 and 5242880),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create index brand_files_business on brand_files(business_id, created_at);
alter table brand_kits enable row level security;
alter table brand_files enable row level security;
create policy bk_r on brand_kits for select using (app.in_biz(business_id));
create policy bk_w on brand_kits for all using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager'));
create policy bf_r on brand_files for select using (app.in_biz(business_id));
create policy bf_i on brand_files for insert with check (uploaded_by = app.uid() and app.biz_role(business_id) in ('owner','manager'));
create policy bf_d on brand_files for delete using (app.biz_role(business_id) in ('owner','manager'));
select app.grant_runtime();
