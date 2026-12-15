-- Grant agent: private grant projects per business, with sources, 23 stages, budget lines and a release gate.
-- Stage drafts are written by the member or, once an administrator turns it on, by the writing agent. Nothing is submitted for the member.

create table grant_projects (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  owner_user_id uuid not null references users(id),
  name text not null check (length(name) between 3 and 140),
  funder text check (length(funder) <= 160),
  opportunity_no text check (length(opportunity_no) <= 80),
  listing_url text check (listing_url ~ '^https://' and length(listing_url) <= 400),
  close_at timestamptz,
  close_tz text not null default 'Central Time' check (length(close_tz) <= 60),
  ceiling_cents bigint check (ceiling_cents > 0),
  applicant_legal_name text check (length(applicant_legal_name) <= 160),
  entity_type text check (length(entity_type) <= 120),
  industry text check (length(industry) <= 160),
  location text check (length(location) <= 160),
  summary text check (length(summary) <= 3000),
  pipeline text not null default 'researching' check (pipeline in ('researching','preparing','submitted','awarded','declined','withdrawn')),
  match_pct numeric(5,2) check (match_pct between 0 and 99),
  match_basis text check (match_basis in ('total','requested','fixed')),
  match_fixed_cents bigint check (match_fixed_cents >= 0),
  submitted_at timestamptz, receipt_ref text check (length(receipt_ref) <= 200),
  decision text check (decision in ('awarded','declined','pending')), award_cents bigint check (award_cents >= 0), decision_on date,
  sources_updated_at timestamptz,
  budget_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger grant_projects_touch before update on grant_projects for each row execute function app.touch();
create table grant_sources (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  kind text not null check (kind in ('notice','amendment','instructions','rubric','faq','form','evidence','budget','partner','other')),
  title text not null check (length(title) between 2 and 200),
  url text check (url ~ '^https://' and length(url) <= 500),
  media_id uuid references media_assets(id),
  version text check (length(version) <= 60),
  retrieved_on date,
  excerpt text check (length(excerpt) <= 20000),
  added_by uuid not null references users(id),
  added_at timestamptz not null default now(),
  check (url is not null or media_id is not null or excerpt is not null)
);
create table grant_stages (
  project_id uuid not null references grant_projects(id) on delete cascade,
  n int not null check (n between 1 and 23),
  content text not null check (length(content) between 1 and 60000),
  eligibility text check (eligibility in ('pass','fail','unresolved')),       -- stage 3 only
  decision text not null default 'ready' check (decision in ('ready','blocked')),
  open_items jsonb not null default '[]',                                      -- [{"item": "...", "mandatory": true, "cleared": false}]
  written_by text not null default 'member' check (written_by in ('member','agent')),
  generated_at timestamptz not null default now(),
  generated_by uuid references users(id),
  approved_at timestamptz, approved_by uuid references users(id),
  primary key (project_id, n),
  check (n = 3 or eligibility is null)
);
create table grant_budget_lines (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  category text not null check (category in ('personnel','fringe','travel','equipment','supplies','contractual','construction','other','indirect')),
  description text not null check (length(description) between 2 and 300),
  qty numeric(14,2) not null check (qty > 0),
  rate_cents bigint not null check (rate_cents >= 0),
  funding_source text not null check (funding_source in ('requested','cash','inkind','other')),
  evidence text check (length(evidence) <= 1000),                              -- a line without evidence is excluded from totals
  added_at timestamptz not null default now()
);
create table grant_stage_history (
  id bigserial primary key,
  project_id uuid not null references grant_projects(id) on delete cascade,
  n int not null,
  action text not null check (action in ('written','approved','unapproved','item_cleared')),
  by_user uuid references users(id),
  at timestamptz not null default now(),
  detail jsonb not null default '{}'
);
create trigger grant_stage_history_append_only before update or delete on grant_stage_history for each row execute function app.append_only();

create trigger grant_projects_assoc before insert on grant_projects for each row execute function app.inherit_assoc();
create trigger grant_projects_assoc_frozen before update on grant_projects for each row execute function app.freeze_assoc();
alter table grant_projects enable row level security;
create policy assoc_scope on grant_projects as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
alter table grant_sources enable row level security;
alter table grant_stages enable row level security;
alter table grant_budget_lines enable row level security;
alter table grant_stage_history enable row level security;

-- Projects are private to the person who opened them and the owners and managers of that business.
create or replace function app.grant_access(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from grant_projects g where g.id = p and g.association_id = app.cur_assoc() and (g.owner_user_id = app.uid() or app.biz_manage(g.business_id))) $$;
create policy gp_r on grant_projects for select using (owner_user_id = app.uid() or app.biz_manage(business_id));
create policy gp_i on grant_projects for insert with check (owner_user_id = app.uid() and app.in_biz(business_id) and app.active_member());
create policy gp_u on grant_projects for update using (owner_user_id = app.uid() or app.biz_manage(business_id));
create policy gp_d on grant_projects for delete using (owner_user_id = app.uid() or app.biz_manage(business_id));
create policy gs_rw on grant_sources for all using (app.grant_access(project_id)) with check (app.grant_access(project_id) and added_by = app.uid());
create policy gst_rw on grant_stages for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gb_rw on grant_budget_lines for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gsh_r on grant_stage_history for select using (app.grant_access(project_id));
create policy gsh_i on grant_stage_history for insert with check (app.grant_access(project_id) and by_user = app.uid());
select app.grant_runtime();
