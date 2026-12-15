-- Grant agent fidelity to THE NET Grant Writing Agent v4.0.
-- Stage decisions use the three values the agent instructions require: ready for review, needs evidence or blocked.
-- Changes to sources, the budget or the deadline invalidate stale approvals and list the stages to rerun (stage 21).
-- Each released package records its revision, file manifest and SHA-256 checksums (stage 22).
alter table grant_stages drop constraint if exists grant_stages_decision_check;
update grant_stages set decision = 'ready_for_review' where decision = 'ready';
alter table grant_stages alter column decision set default 'ready_for_review';
alter table grant_stages add constraint grant_stages_decision_check check (decision in ('ready_for_review','needs_evidence','blocked'));

alter table grant_stage_history drop constraint if exists grant_stage_history_action_check;
alter table grant_stage_history add constraint grant_stage_history_action_check check (action in ('written','approved','unapproved','item_cleared','invalidated'));

alter table grant_projects add column submission_route text check (length(submission_route) <= 300);
alter table grant_projects add column final_owner text check (length(final_owner) <= 160);
alter table grant_projects add column deadline_updated_at timestamptz;

create table grant_change_log (
  id bigserial primary key,
  project_id uuid not null references grant_projects(id) on delete cascade,
  kind text not null check (kind in ('change','conflict')),
  summary text not null check (length(summary) between 3 and 1000),
  affected_stages int[] not null default '{}',
  cleared_at timestamptz, cleared_by uuid references users(id),
  by_user uuid references users(id),
  at timestamptz not null default now()
);
create index grant_change_log_project on grant_change_log(project_id, at);

create table grant_package_exports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references grant_projects(id) on delete cascade,
  revision int not null,
  manifest jsonb not null,                       -- [{"file": "...", "bytes": n, "sha256": "..."}]
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  unique (project_id, revision)
);
create table grant_package_files (
  export_id uuid not null references grant_package_exports(id) on delete cascade,
  name text not null check (length(name) between 3 and 200),
  content_type text not null,
  bytes bytea not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  primary key (export_id, name)
);
create trigger grant_package_exports_append_only before update on grant_package_exports for each row execute function app.append_only();

alter table grant_change_log enable row level security;
alter table grant_package_exports enable row level security;
alter table grant_package_files enable row level security;
create policy gcl_all on grant_change_log for all using (app.grant_access(project_id)) with check (app.grant_access(project_id));
create policy gpe_r on grant_package_exports for select using (app.grant_access(project_id));
create policy gpe_i on grant_package_exports for insert with check (app.grant_access(project_id) and created_by = app.uid());
create policy gpf_r on grant_package_files for select using (exists (select 1 from grant_package_exports e where e.id = export_id and app.grant_access(e.project_id)));
create policy gpf_i on grant_package_files for insert with check (exists (select 1 from grant_package_exports e where e.id = export_id and app.grant_access(e.project_id) and e.created_by = app.uid()));
select app.grant_runtime();
