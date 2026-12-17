-- Grant agent registers from the Grant Agent V4 package (Steven, 2026-12-17: "build your grant agent out with this").
-- Adds the assistance-only acknowledgment, applicant type and eligible types, NAICS sector with a custom option, the funder's AI-use rule,
-- the notice recheck, a row-per-rule eligibility table, the compliance matrix, the evidence ledger, tasks with owners, and the award record.
-- Everything stays private to the project owner and the business owners and managers, through app.grant_access.

alter table grant_projects add column applicant_type text check (length(applicant_type) <= 80);
alter table grant_projects add column eligible_types text[] not null default '{}';
alter table grant_projects add column sector_code text check (length(sector_code) <= 10);
alter table grant_projects add column vocabulary text check (length(vocabulary) <= 3000);
alter table grant_projects add column ai_policy text not null default 'unknown' check (ai_policy in ('unknown','allowed','disclosure_required','prohibited'));
alter table grant_projects add column ai_policy_cite text check (length(ai_policy_cite) <= 300);
alter table grant_projects add column notice_checked_at timestamptz;
alter table grant_projects add column notice_check_note text check (length(notice_check_note) <= 1000);
alter table grant_projects add column source_kind text not null default 'manual' check (source_kind in ('manual','grants_gov'));

alter table grant_sources add column supersedes_id uuid references grant_sources(id) on delete set null;
alter table grant_sources add column signed boolean;

alter table grant_stages add column next_step text check (length(next_step) <= 1000);
alter table grant_stages add column source_ids uuid[] not null default '{}';

create table grant_acknowledgments (
  user_id uuid not null references users(id) on delete cascade,
  version text not null check (length(version) <= 20),
  acknowledged_at timestamptz not null default now(),
  primary key (user_id, version)
);
alter table grant_acknowledgments enable row level security;
create policy gack_r on grant_acknowledgments for select using (user_id = app.uid());
create policy gack_i on grant_acknowledgments for insert with check (user_id = app.uid());

create table grant_rules (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  category text not null check (category in ('applicant_type','beneficiaries','geography','purpose','expenses','match','registrations','duration','exclusions','other')),
  rule text not null check (length(rule) between 3 and 1000),
  citation text check (length(citation) <= 300),
  evidence text check (length(evidence) <= 1000),
  result text not null default 'unresolved' check (result in ('pass','fail','unresolved','inapplicable')),
  reason text check (length(reason) <= 1000),
  cure_deadline date,
  added_by uuid not null references users(id),
  updated_at timestamptz not null default now(),
  check (result not in ('fail','inapplicable') or length(coalesce(reason,'')) > 0)
);
create table grant_matrix (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  ref_no text check (length(ref_no) <= 40),
  requirement text not null check (length(requirement) between 3 and 2000),
  kind text not null check (kind in ('eligibility_gate','scored','form','attachment','certification','format','other')),
  limit_text text check (length(limit_text) <= 300),
  owner text check (length(owner) <= 160),
  response_section text check (length(response_section) <= 200),
  evidence text check (length(evidence) <= 1000),
  due_on date,
  verification text check (length(verification) <= 500),
  status text not null default 'open' check (status in ('open','met','not_applicable')),
  added_by uuid not null references users(id),
  updated_at timestamptz not null default now()
);
create table grant_evidence (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  claim_no text check (length(claim_no) <= 40),
  claim text not null check (length(claim) between 3 and 2000),
  source_id uuid references grant_sources(id) on delete set null,
  locator text check (length(locator) <= 200),
  as_of date,
  valid_until date,
  geography text check (length(geography) <= 160),
  unit text check (length(unit) <= 80),
  population text check (length(population) <= 160),
  owner text check (length(owner) <= 160),
  basis text not null check (basis in ('documented','applicant_reported','conflicting','missing')),
  measure text not null default 'measured' check (measure in ('measured','estimate','target')),
  approved_at timestamptz,
  approved_by uuid references users(id),
  added_by uuid not null references users(id),
  updated_at timestamptz not null default now()
);
create table grant_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  title text not null check (length(title) between 2 and 300),
  origin text not null default 'manual' check (origin in ('standard','industry','manual')),
  stage_n int check (stage_n between 1 and 23),
  owner text check (length(owner) <= 160),
  due_on date,
  done_at timestamptz,
  added_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create unique index grant_tasks_seed on grant_tasks(project_id, title) where origin <> 'manual';
create table grant_award_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  kind text not null check (kind in ('receipt','validation','clarification','decision','debrief','appeal','award_terms','report_due','other')),
  title text not null check (length(title) between 2 and 300),
  occurred_on date,
  due_on date,
  documented_by text check (length(documented_by) <= 300),
  detail text check (length(detail) <= 3000),
  owner_reviewed_at timestamptz,
  added_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  check (occurred_on is not null or due_on is not null)
);
create table grant_expenses (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  spent_on date not null,
  category text not null check (category in ('personnel','fringe','travel','equipment','supplies','contractual','construction','other','indirect')),
  description text not null check (length(description) between 2 and 300),
  amount_cents bigint not null check (amount_cents > 0),
  receipt text check (length(receipt) <= 300),
  added_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create index grant_rules_p on grant_rules(project_id);
create index grant_matrix_p on grant_matrix(project_id);
create index grant_evidence_p on grant_evidence(project_id);
create index grant_tasks_p on grant_tasks(project_id);
create index grant_award_events_p on grant_award_events(project_id);
create index grant_expenses_p on grant_expenses(project_id);

alter table grant_rules enable row level security;
alter table grant_matrix enable row level security;
alter table grant_evidence enable row level security;
alter table grant_tasks enable row level security;
alter table grant_award_events enable row level security;
alter table grant_expenses enable row level security;
create policy grl_rw on grant_rules for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gmx_rw on grant_matrix for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gev_rw on grant_evidence for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gtk_rw on grant_tasks for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gae_rw on grant_award_events for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gex_rw on grant_expenses for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
select app.grant_runtime();
