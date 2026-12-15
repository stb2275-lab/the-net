-- CRM workflow engine: triggers, steps (wait, if/else, goal, split, go to, drip), enrollments and an append-only run log.
-- Matches the GoHighLevel published trigger and action lists (help.gohighlevel.com articles 155000002292 and 155000002294) where
-- THE NET has the underlying data. Email and SMS steps write to the outbox only; outbound webhooks are held until a platform
-- administrator approves the destination and communications are switched on.

-- ---------------------------------------------------------------- contact fields the triggers and actions need
alter table crm_contacts add column birth_date date;
alter table crm_contacts add column engagement_score int not null default 0 check (engagement_score between -100000 and 100000);
alter table crm_contacts add column time_zone text;
alter table crm_tasks add column reminded_at timestamptz;
alter table crm_opportunities add column stage_changed_at timestamptz not null default now();
alter table crm_activities drop constraint crm_activities_kind_check;
alter table crm_activities add constraint crm_activities_kind_check check (kind in ('note','call','meeting','email','sms','social','event','referral','quote','file',
  'stage_change','assignment','import','merge','workflow','form','reply'));
alter table crm_activities add column updated_at timestamptz;

create table crm_contact_followers (
  business_id uuid not null references businesses(id) on delete cascade,
  contact_id uuid not null references crm_contacts(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (contact_id, user_id)
);

-- Sender identity for CRM email and text. Commercial email needs a valid physical postal address (15 U.S.C. 7704(a)(5)(A)(iii)).
create table crm_settings (
  business_id uuid primary key references businesses(id) on delete cascade,
  sender_name text check (length(sender_name) <= 120),
  mailing_address text check (length(mailing_address) <= 300),
  time_zone text not null default 'America/Chicago',
  -- Telephone solicitation hours under 47 CFR 64.1200(c)(1): not before 8 a.m. or after 9 p.m. at the recipient's location.
  sms_start_hour int not null default 8 check (sms_start_hour between 8 and 20),
  sms_end_hour int not null default 21 check (sms_end_hour between 9 and 21),
  updated_at timestamptz not null default now()
);

create table crm_custom_values (
  business_id uuid not null references businesses(id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  value text not null check (length(value) <= 2000),
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  primary key (business_id, key)
);

-- Simple forms a business can publish to capture leads; submissions create or update a contact and fire Form Submitted.
create table crm_forms (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  -- [{key, label, type: text|email|phone|textarea|select|checkbox|date, required, options[]}]
  fields jsonb not null,
  kind text not null default 'form' check (kind in ('form','survey')),
  consent_text text check (length(consent_text) <= 1000),
  public_token text not null unique,
  status text not null default 'active' check (status in ('active','closed')),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create table crm_form_submissions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references crm_forms(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  contact_id uuid references crm_contacts(id) on delete set null,
  answers jsonb not null,
  consent_given boolean not null default false,
  submitted_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- workflows
create table crm_workflows (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  association_id uuid not null references associations(id) default app.cur_assoc(),
  name text not null check (length(name) between 1 and 120),
  status text not null default 'draft' check (status in ('draft','published','paused','archived')),
  -- {triggers:[{type, filters}], steps:[{id, type, config, next, branches, else}], start}
  definition jsonb not null default '{"triggers":[],"steps":[],"start":null}',
  allow_reentry boolean not null default false,
  stop_on_reply boolean not null default false,
  published_version int,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index crm_workflows_biz on crm_workflows(business_id, status);
create trigger crm_workflows_touch before update on crm_workflows for each row execute function app.touch();
create trigger crm_workflows_assoc before insert on crm_workflows for each row execute function app.inherit_assoc();
create trigger crm_workflows_assoc_frozen before update on crm_workflows for each row execute function app.freeze_assoc();

-- Published versions are kept unchanged so a running enrollment always follows the version it started on.
create table crm_workflow_versions (
  workflow_id uuid not null references crm_workflows(id) on delete cascade,
  version int not null,
  definition jsonb not null,
  published_by uuid not null references users(id),
  published_at timestamptz not null default now(),
  primary key (workflow_id, version)
);
create or replace function app.wf_versions_immutable() returns trigger language plpgsql as $$
begin raise exception 'workflow versions cannot be changed' using errcode = '42501'; end $$;
create trigger crm_workflow_versions_ro before update on crm_workflow_versions for each row execute function app.wf_versions_immutable();

-- Events that can start or resume workflows. Written by API routes and scheduled scans; consumed by the worker.
create table crm_workflow_events (
  id bigserial primary key,
  business_id uuid not null references businesses(id) on delete cascade,
  type text not null,
  contact_id uuid references crm_contacts(id) on delete cascade,
  opportunity_id uuid references crm_opportunities(id) on delete cascade,
  payload jsonb not null default '{}',
  dedupe_key text unique,
  occurred_at timestamptz not null default now(),
  processed_at timestamptz
);
create index crm_wf_events_pending on crm_workflow_events(occurred_at) where processed_at is null;

create table crm_workflow_enrollments (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references crm_workflows(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  version int not null,
  contact_id uuid references crm_contacts(id) on delete cascade,
  opportunity_id uuid references crm_opportunities(id) on delete set null,
  status text not null default 'active' check (status in ('active','waiting','completed','removed','failed')),
  current_step text,
  wake_at timestamptz,
  -- When waiting for an event: {types:[...], timeoutStep}
  wait_for jsonb,
  context jsonb not null default '{}',
  steps_run int not null default 0,
  trigger_event_id bigint references crm_workflow_events(id) on delete set null,
  finished_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index crm_wf_enroll_live on crm_workflow_enrollments(workflow_id, contact_id) where status in ('active','waiting');
create index crm_wf_enroll_due on crm_workflow_enrollments(wake_at) where status = 'waiting';
create trigger crm_wf_enroll_touch before update on crm_workflow_enrollments for each row execute function app.touch();

create table crm_workflow_logs (
  id bigserial primary key,
  enrollment_id uuid not null references crm_workflow_enrollments(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  step_id text,
  action text not null,
  outcome text not null check (outcome in ('ok','skipped','blocked','failed','waiting','branch','enrolled','finished')),
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index crm_wf_logs_enroll on crm_workflow_logs(enrollment_id, id);
create or replace function app.wf_logs_append_only() returns trigger language plpgsql as $$
begin raise exception 'workflow logs are append-only' using errcode = '42501'; end $$;
create trigger crm_workflow_logs_ro before update or delete on crm_workflow_logs for each row when (pg_trigger_depth() = 0) execute function app.wf_logs_append_only();

-- Drip mode: how many enrollments passed a drip step in each window.
create table crm_workflow_drip (
  workflow_id uuid not null references crm_workflows(id) on delete cascade,
  step_id text not null,
  window_start timestamptz not null,
  passed int not null default 0,
  primary key (workflow_id, step_id, window_start)
);

-- Inbound webhooks: each workflow trigger gets its own secret URL. Only a hash of the secret is stored.
create table crm_inbound_hooks (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  workflow_id uuid not null references crm_workflows(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

-- Outbound webhooks. A destination must be approved by a platform administrator before anything is sent to it.
create table crm_webhook_destinations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  url text not null check (url ~ '^https://' and length(url) <= 500),
  signing_secret_enc text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','disabled')),
  requested_by uuid not null references users(id),
  decided_by uuid references users(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);
create table crm_webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  destination_id uuid not null references crm_webhook_destinations(id) on delete cascade,
  enrollment_id uuid references crm_workflow_enrollments(id) on delete set null,
  payload jsonb not null,
  signature text not null,
  status text not null default 'held' check (status in ('held','queued','sent','failed')),
  hold_reason text,
  attempts int not null default 0,
  last_error text,
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

-- ---------------------------------------------------------------- CRM sends through the outbox
-- Marketing messages to members need a consent record. Messages a business sends to its own CRM contacts rely on that contact's
-- recorded permission (email_ok or sms_ok, with the consent activity on the contact) and name the contact instead.
alter table outbound_messages add column crm_contact_id uuid references crm_contacts(id) on delete set null;
alter table outbound_messages add column business_id uuid references businesses(id) on delete set null;
alter table outbound_messages drop constraint outbound_messages_check;
alter table outbound_messages add constraint outbound_messages_check check (not is_marketing or consent_record_id is not null or crm_contact_id is not null);
create or replace function app.outbox_put_crm(b uuid, c uuid, ch text, addr text, tpl text, loc text, subj text, body text, dk text)
returns void language sql security definer set search_path = public as $$
  insert into outbound_messages(business_id, crm_contact_id, channel, to_address, template_key, locale, subject, body_text, is_marketing, dedupe_key, status)
  select b, c, ch, lower(addr), tpl, loc, subj, body, true, dk, case when app.is_suppressed(addr, ch) then 'suppressed' else 'queued' end
  where exists (select 1 from crm_contacts x where x.id = c and x.business_id = b and not x.do_not_contact and (case ch when 'email' then x.email_ok when 'sms' then x.sms_ok else false end))
  on conflict (dedupe_key) do nothing $$;

-- ---------------------------------------------------------------- event emission from request transactions
create or replace function app.wf_emit(b uuid, typ text, c uuid, o uuid, p jsonb, dk text) returns void language plpgsql security definer set search_path = public as $$
begin
  -- Callers inside a request must belong to the business; the worker runs as the owner role and is not limited.
  if current_user <> 'thenet_owner' and not app.in_biz(b) and app.uid() is not null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into crm_workflow_events(business_id, type, contact_id, opportunity_id, payload, dedupe_key) values (b, typ, c, o, coalesce(p, '{}'), dk)
  on conflict (dedupe_key) do nothing;
end $$;

-- ---------------------------------------------------------------- row level security
alter table crm_contact_followers enable row level security;
alter table crm_settings enable row level security;
alter table crm_custom_values enable row level security;
alter table crm_forms enable row level security;
alter table crm_form_submissions enable row level security;
alter table crm_workflows enable row level security;
alter table crm_workflow_versions enable row level security;
alter table crm_workflow_events enable row level security;
alter table crm_workflow_enrollments enable row level security;
alter table crm_workflow_logs enable row level security;
alter table crm_workflow_drip enable row level security;
alter table crm_inbound_hooks enable row level security;
alter table crm_webhook_destinations enable row level security;
alter table crm_webhook_deliveries enable row level security;

create policy fol_r on crm_contact_followers for select using (app.in_biz(business_id));
create policy fol_w on crm_contact_followers for all using (app.crm_write(business_id, null)) with check (app.crm_write(business_id, null));
create policy set_r on crm_settings for select using (app.in_biz(business_id));
create policy set_w on crm_settings for all using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager'));
create policy cv_r on crm_custom_values for select using (app.in_biz(business_id));
create policy cv_w on crm_custom_values for all using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager'));
create policy form_r on crm_forms for select using (app.in_biz(business_id));
create policy form_w on crm_forms for all using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager'));
create policy fsub_r on crm_form_submissions for select using (app.crm_read(business_id, null));
create policy wf_r on crm_workflows for select using (app.in_biz(business_id) or app.admin_granted(business_id));
create policy wf_w on crm_workflows for all using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager') and app.biz_in_assoc(business_id));
create policy wf_assoc on crm_workflows as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy wfv_r on crm_workflow_versions for select using (exists (select 1 from crm_workflows w where w.id = workflow_id));
create policy wfv_i on crm_workflow_versions for insert with check (exists (select 1 from crm_workflows w where w.id = workflow_id and app.biz_role(w.business_id) in ('owner','manager')));
create policy wfe_r on crm_workflow_events for select using (app.biz_role(business_id) in ('owner','manager'));
create policy wfn_r on crm_workflow_enrollments for select using (app.in_biz(business_id));
create policy wfn_u on crm_workflow_enrollments for update using (app.biz_role(business_id) in ('owner','manager'));
create policy wfn_i on crm_workflow_enrollments for insert with check (app.biz_role(business_id) in ('owner','manager'));
create policy wfl_r on crm_workflow_logs for select using (app.in_biz(business_id));
create policy wfl_i on crm_workflow_logs for insert with check (app.biz_role(business_id) in ('owner','manager'));
create policy ih_r on crm_inbound_hooks for all using (app.biz_role(business_id) in ('owner','manager')) with check (app.biz_role(business_id) in ('owner','manager'));
create policy whd_r on crm_webhook_destinations for select using (app.biz_role(business_id) in ('owner','manager') or app.has_perm('platform.integrations.approve'));
create policy whd_i on crm_webhook_destinations for insert with check (app.biz_role(business_id) in ('owner','manager') and status = 'pending');
create policy whd_u on crm_webhook_destinations for update using (app.has_perm('platform.integrations.approve') or app.biz_role(business_id) in ('owner','manager'));
create policy whv_r on crm_webhook_deliveries for select using (app.biz_role(business_id) in ('owner','manager'));

-- Only platform staff with this permission approve an outbound destination; a business cannot approve its own.
-- The platform. prefix means only a platform-level assignment grants it, never an association-scoped one.
update admin_roles set permissions = array_append(permissions, 'platform.integrations.approve')
  where key in ('platform_owner','compliance_admin') and not ('platform.integrations.approve' = any(permissions));

-- A business member cannot set a destination to approved; only the permission holder can.
create or replace function app.whd_guard() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status and new.status in ('approved','rejected') and not app.has_perm('platform.integrations.approve') and current_user <> 'thenet_owner' then
    raise exception 'approval_requires_platform_permission' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger crm_webhook_destinations_guard before update on crm_webhook_destinations for each row execute function app.whd_guard();

insert into notification_event_defaults values ('crm.workflow_notice','immediate','immediate','off','off') on conflict do nothing;

insert into platform_controls(key, enabled, description) values ('workflows.paused', false, 'Stops every CRM workflow from starting or running a step') on conflict do nothing;

select app.grant_runtime();
