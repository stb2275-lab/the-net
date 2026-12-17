-- Grant Agent V4 package, remaining parts (coordinator 2026-12-17 07:13 UTC on Steven's "build your grant agent out with this"):
-- funding type, indirect rate authority and minimum award on the project; the document vault with file checks; the official form register;
-- review findings; performance measures; risks; partner commitments; award reports; expense funding and status; saved opportunities with
-- manual entry, CSV import and operator feeds (California state dataset built in); and a feed cache.

alter table grant_projects add column funding_type text check (length(funding_type) <= 60);
alter table grant_projects add column indirect_authority text check (length(indirect_authority) <= 300);
alter table grant_projects add column min_award_cents bigint check (min_award_cents >= 0);
alter table grant_projects add column jurisdiction text check (length(jurisdiction) <= 2);
alter table grant_projects drop constraint grant_projects_source_kind_check;
alter table grant_projects add constraint grant_projects_source_kind_check check (source_kind in ('manual','grants_gov','csv','feed'));

create table grant_documents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  title text not null check (length(title) between 2 and 200),
  kind text check (length(kind) <= 80),
  version text check (length(version) <= 60),
  required boolean not null default false,
  status text not null default 'missing' check (status in ('missing','uploaded','verified','signed_externally')),
  filename text check (length(filename) <= 140),
  content_type text check (length(content_type) <= 120),
  bytes bytea,
  size_bytes int,
  sha256 text,
  scanned boolean not null default false,
  notes text check (length(notes) <= 2000),
  added_by uuid not null references users(id),
  uploaded_at timestamptz,
  created_at timestamptz not null default now(),
  check (status = 'missing' or bytes is not null)
);
create table grant_forms (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  title text not null check (length(title) between 2 and 200),
  form_number text check (length(form_number) <= 60),
  version text not null check (length(version) between 1 and 60),
  source_id uuid references grant_sources(id) on delete set null,
  document_id uuid references grant_documents(id) on delete set null,
  required boolean not null default true,
  status text not null default 'missing' check (status in ('missing','draft','verified','signed_externally')),
  signer text check (length(signer) <= 160),
  notes text check (length(notes) <= 2000),
  added_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create table grant_reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  title text not null check (length(title) between 2 and 300),
  criterion text check (length(criterion) <= 500),
  source_id uuid references grant_sources(id) on delete set null,
  location text check (length(location) <= 200),
  severity text not null check (severity in ('blocking','major','minor')),
  status text not null default 'open' check (status in ('open','resolved')),
  owner text check (length(owner) <= 160),
  score numeric(8,2), maximum numeric(8,2),
  notes text check (length(notes) <= 3000),
  added_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  check (score is null or (maximum is not null and score >= 0 and score <= maximum))
);
create table grant_measures (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  title text not null check (length(title) between 2 and 300),
  unit text not null check (length(unit) between 1 and 80),
  baseline numeric(16,4), target numeric(16,4), actual numeric(16,4),
  period text check (length(period) <= 80),
  due_on date,
  source_id uuid references grant_sources(id) on delete set null,
  owner text check (length(owner) <= 160),
  status text not null default 'planned' check (status in ('planned','measured','verified')),
  notes text check (length(notes) <= 2000),
  added_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  check (status <> 'verified' or (actual is not null and source_id is not null))
);
create table grant_risks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  title text not null check (length(title) between 2 and 300),
  category text not null check (category in ('legal','regulatory','funding','execution','structural','data','other')),
  likelihood text not null check (likelihood in ('low','medium','high')),
  impact text not null check (impact in ('low','medium','high')),
  status text not null default 'open' check (status in ('open','mitigated','accepted','closed')),
  owner text check (length(owner) <= 160),
  due_on date,
  mitigation text check (length(mitigation) <= 2000),
  source_id uuid references grant_sources(id) on delete set null,
  added_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create table grant_partners (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  title text not null check (length(title) between 2 and 200),
  role text check (length(role) <= 200),
  amount_cents bigint check (amount_cents >= 0),
  source_id uuid references grant_sources(id) on delete set null,
  commitment text not null default 'proposed' check (commitment in ('proposed','documented','withdrawn')),
  owner text check (length(owner) <= 160),
  notes text check (length(notes) <= 2000),
  added_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  check (commitment <> 'documented' or source_id is not null)
);
create table grant_reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  title text not null check (length(title) between 2 and 300),
  type text not null check (type in ('financial','performance','milestone','closeout','other')),
  period text check (length(period) <= 80),
  due_on date,
  source_id uuid references grant_sources(id) on delete set null,
  document_id uuid references grant_documents(id) on delete set null,
  status text not null default 'planned' check (status in ('planned','draft','ready_for_review','filed_externally','accepted')),
  owner text check (length(owner) <= 160),
  notes text check (length(notes) <= 2000),
  added_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
alter table grant_expenses add column funding text not null default 'requested' check (funding in ('requested','cash','inkind','other'));
alter table grant_expenses add column status text not null default 'pending' check (status in ('pending','verified','rejected'));
alter table grant_expenses add column source_id uuid references grant_sources(id) on delete set null;

-- Saved opportunities belong to a business: manual entries, CSV imports and records saved from a feed.
create table grant_leads (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  added_by uuid not null references users(id),
  origin text not null check (origin ~ '^(manual|csv|feed:[a-z0-9-]{1,64})$'),
  external_id text not null check (length(external_id) between 1 and 160),
  title text not null check (length(title) between 2 and 300),
  issuer text not null check (length(issuer) between 1 and 300),
  number text check (length(number) <= 120),
  status text not null check (length(status) between 1 and 60),
  funding_type text check (length(funding_type) <= 60),
  category text check (length(category) <= 500),
  eligibility text check (length(eligibility) <= 5000),
  geography text check (length(geography) <= 500),
  open_date text check (length(open_date) <= 40),
  close_date text check (length(close_date) <= 40),
  url text not null check (url ~ '^https://' and length(url) <= 1000),
  min_award text check (length(min_award) <= 60), max_award text check (length(max_award) <= 60),
  description text check (length(description) <= 50000),
  project_id uuid references grant_projects(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (business_id, origin, external_id)
);
create trigger grant_leads_assoc before insert on grant_leads for each row execute function app.inherit_assoc();
alter table grant_leads enable row level security;
create policy assoc_scope on grant_leads as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy gld_rw on grant_leads for all using (app.biz_manage(business_id) or added_by = app.uid()) with check (app.in_biz(business_id) and added_by = app.uid());

-- Operator feeds: administrators who manage agents add authorized JSON or CSV sources with a field mapping. Only these URLs are fetched.
create table grant_feeds (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  name text not null check (length(name) between 2 and 120),
  funding_type text not null check (length(funding_type) <= 60),
  format text not null check (format in ('csv','json')),
  url text not null check (url ~ '^https://' and length(url) <= 1000),
  source_url text not null check (source_url ~ '^https://' and length(source_url) <= 1000),
  items_path text check (length(items_path) <= 200),
  fields jsonb not null,
  include jsonb,
  token_env text check (token_env ~ '^[A-Z][A-Z0-9_]{0,79}$'),
  active boolean not null default true,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create table grant_feed_cache (
  feed_id text primary key,
  retrieved_at timestamptz,
  records jsonb not null default '[]',
  excluded int not null default 0, invalid int not null default 0, source_rows int not null default 0,
  failed_at timestamptz,
  error text check (length(error) <= 400)
);
alter table grant_feeds enable row level security;
alter table grant_feed_cache enable row level security;
create policy gfd_r on grant_feeds for select using (app.uid() is not null);
create policy gfd_w on grant_feeds for all using (app.has_perm('agents.manage')) with check (app.has_perm('agents.manage') and created_by = app.uid());
create policy gfc_r on grant_feed_cache for select using (app.uid() is not null);
create policy gfc_w on grant_feed_cache for all using (app.uid() is not null) with check (app.uid() is not null);

alter table grant_documents enable row level security;
alter table grant_forms enable row level security;
alter table grant_reviews enable row level security;
alter table grant_measures enable row level security;
alter table grant_risks enable row level security;
alter table grant_partners enable row level security;
alter table grant_reports enable row level security;
create policy gdc_rw on grant_documents for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gfm_rw on grant_forms for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy grv_rw on grant_reviews for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gms_rw on grant_measures for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy grk_rw on grant_risks for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gpt_rw on grant_partners for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy grp_rw on grant_reports for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create index grant_documents_p on grant_documents(project_id);
create index grant_forms_p on grant_forms(project_id);
create index grant_reviews_p on grant_reviews(project_id);
create index grant_measures_p on grant_measures(project_id);
create index grant_risks_p on grant_risks(project_id);
create index grant_partners_p on grant_partners(project_id);
create index grant_reports_p on grant_reports(project_id);
create index grant_leads_b on grant_leads(business_id, created_at desc);
select app.grant_runtime();
