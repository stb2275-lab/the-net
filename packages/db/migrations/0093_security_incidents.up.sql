-- RR-106 (PROMPT 18 S25-0607): centralized management of security incidents. Administrators with security.manage record an incident, its
-- category and severity, when it was detected, how many people and records it touches and who owns it, then add dated notes as it moves
-- from open to contained, resolved and closed. Notes are kept as written: they cannot be edited or deleted.
create table security_incidents (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  title text not null check (length(title) between 3 and 160),
  category text not null check (category in ('account_compromise', 'unauthorized_access', 'data_exposure', 'phishing', 'malware', 'integration_compromise', 'payment_fraud', 'service_outage', 'other')),
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  status text not null default 'open' check (status in ('open', 'contained', 'resolved', 'closed')),
  summary text not null check (length(summary) between 5 and 4000),
  detected_at timestamptz not null,
  affected_users int check (affected_users is null or affected_users >= 0),
  affected_records int check (affected_records is null or affected_records >= 0),
  owner_user_id uuid references users(id),
  reported_by uuid not null references users(id),
  contained_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table security_incident_notes (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references security_incidents(id) on delete restrict,
  author_user_id uuid not null references users(id),
  body text not null check (length(body) between 2 and 4000),
  status_from text,
  status_to text,
  created_at timestamptz not null default now()
);
create index security_incidents_status on security_incidents(association_id, status, detected_at desc);
create index security_incident_notes_i on security_incident_notes(incident_id, created_at);
alter table security_incidents enable row level security;
alter table security_incident_notes enable row level security;
create policy assoc_scope on security_incidents as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy si_r on security_incidents for select using (app.has_perm('security.manage'));
create policy si_i on security_incidents for insert with check (app.has_perm('security.manage') and reported_by = app.uid());
create policy si_u on security_incidents for update using (app.has_perm('security.manage'));
create policy sin_r on security_incident_notes for select using (exists (select 1 from security_incidents i where i.id = incident_id));
create policy sin_i on security_incident_notes for insert with check (author_user_id = app.uid() and exists (select 1 from security_incidents i where i.id = incident_id));
-- No update or delete policy on notes, and no delete policy on incidents: the record stays as written.

-- The people an incident can be assigned to: administrators of this association who hold security.manage (or every permission).
create function app.security_staff() returns table (user_id uuid, display_name text) language sql stable security definer set search_path = public as $$
  select distinct u.id, u.display_name from admin_role_assignments a join admin_roles r on r.id = a.role_id join users u on u.id = a.user_id
  where a.revoked_at is null and (a.association_id is null or a.association_id = app.cur_assoc()) and ('*' = any(r.permissions) or 'security.manage' = any(r.permissions))
    and app.has_perm('security.manage')
  order by u.display_name;
$$;

select app.grant_runtime();
