-- EI-21 automated monthly reports (Economic Impact Engine prompt 11 and prompt 08). Each month THE NET builds a report for every member, every
-- business owner, every industry leader, every chapter administrator, THE NET's executive administrators and every sponsor whose agreement
-- authorizes reports. A report is a snapshot of real records for the month, readable only by its recipients, downloadable as a PDF and announced
-- in each recipient's notifications. Revenue figures are what members reported (Steven 2026-12-17: information only, no contracts or confirmation).
create table monthly_reports (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  kind text not null check (kind in ('member','owner','industry','chapter','executive','sponsor')),
  subject_id text not null,                          -- user, business, industry, chapter or sponsor application id; 'network' for executive
  subject_name text not null,
  period text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  data jsonb not null,
  recipient_ids uuid[] not null check (cardinality(recipient_ids) >= 1),
  generated_at timestamptz not null default now(),
  generated_by uuid references users(id),
  unique (association_id, kind, subject_id, period)
);
create index monthly_reports_period on monthly_reports(association_id, period);
create index monthly_reports_recipients on monthly_reports using gin (recipient_ids);

-- Industry leaders are named by administrators for a top-level industry.
create table industry_leaders (
  association_id uuid not null default app.cur_assoc() references associations(id),
  industry_id int not null references industries(id),
  user_id uuid not null references users(id) on delete cascade,
  added_by uuid not null references users(id),
  added_at timestamptz not null default now(),
  primary key (association_id, industry_id, user_id)
);

-- A sponsor receives monthly reports only when the office records that its agreement authorizes them.
alter table sponsor_applications add column reports_authorized boolean not null default false, add column reports_authorized_by uuid references users(id), add column reports_authorized_at timestamptz;

alter table monthly_reports enable row level security;
alter table industry_leaders enable row level security;
create policy assoc_scope on monthly_reports as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on industry_leaders as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
-- Recipients read their own reports. Reports are written only by the generator (system context).
create policy mr_r on monthly_reports for select using (app.uid() = any(recipient_ids));
create policy il_r on industry_leaders for select using (user_id = app.uid() or app.has_perm('finance.read'));
create policy il_w on industry_leaders for all using (app.has_perm('finance.read')) with check (app.has_perm('finance.read') and added_by = app.uid());

insert into notification_event_defaults(event_key, in_app, push, email, sms) values ('report.monthly', 'immediate', 'off', 'off', 'off') on conflict do nothing;
select app.grant_runtime();
