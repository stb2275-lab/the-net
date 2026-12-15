-- THE NET core: identity, sessions, admin roles, businesses, membership, audit trail, consent.
create extension if not exists pgcrypto;
create extension if not exists citext;
create extension if not exists pg_trgm;

create schema if not exists app;

-- Request context. The API sets these per transaction with set_config(..., true).
create or replace function app.uid() returns uuid language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid $$;
create or replace function app.mfa_ok() returns boolean language sql stable as $$
  select coalesce(current_setting('app.mfa', true), '') = 'on' $$;

-- Grants runtime privileges to the API role. The role is created by scripts/bootstrap-roles.sql.
create or replace function app.grant_runtime() returns void language plpgsql as $$
begin
  if exists (select 1 from pg_roles where rolname = 'thenet_app') then
    execute 'grant usage on schema app to thenet_app';
    execute 'grant execute on all functions in schema app to thenet_app';
    execute 'grant select, insert, update, delete on all tables in schema public to thenet_app';
    execute 'grant usage, select on all sequences in schema public to thenet_app';
    execute 'revoke update, delete on audit_log from thenet_app';
    execute 'revoke update, delete on consent_records from thenet_app';
    execute 'revoke all on schema_migrations from thenet_app';
  end if;
end $$;

create or replace function app.touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- Industries (shared taxonomy, English and Spanish names)
create table industries (
  id serial primary key,
  slug text not null unique,
  name_en text not null,
  name_es text not null,
  parent_id int references industries(id) on delete restrict,
  sort int not null default 0
);

create table users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  password_hash text,
  display_name text not null check (length(display_name) between 1 and 120),
  headline text check (length(headline) <= 200),
  avatar_asset_id uuid,
  locale text not null default 'en' check (locale in ('en','es')),
  time_zone text not null default 'America/Chicago',
  email_verified_at timestamptz,
  status text not null default 'active' check (status in ('active','locked','suspended','deleted')),
  failed_logins int not null default 0,
  locked_until timestamptz,
  legacy_artifact_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create trigger users_touch before update on users for each row execute function app.touch();

create table user_mfa (
  user_id uuid primary key references users(id) on delete cascade,
  totp_secret_enc text not null,
  enabled_at timestamptz,
  recovery_code_hashes text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  client text not null check (client in ('web','mobile')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  idle_expires_at timestamptz not null,
  absolute_expires_at timestamptz not null,
  mfa_verified_at timestamptz,
  revoked_at timestamptz,
  ip inet,
  user_agent text
);
create index sessions_user on sessions(user_id) where revoked_at is null;

create table auth_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  purpose text not null check (purpose in ('verify_email','reset_password','mobile_handoff')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);


-- Granular administrative roles
create table admin_roles (
  id serial primary key,
  key text not null unique,
  name text not null,
  permissions text[] not null
);
insert into admin_roles(key, name, permissions) values
 ('super_admin','Super administrator', array['*']),
 ('membership_admin','Membership administrator', array['members.read','members.approve','members.suspend','subscriptions.manage','business.verify']),
 ('content_moderator','Content moderator', array['content.moderate','reports.manage','stories.review','products.moderate']),
 ('spotlight_editor','Spotlight editor', array['spotlight.manage','spotlight.publish','content.preview']),
 ('events_admin','Events administrator', array['events.manage','events.approve']),
 ('sponsor_manager','Sponsor manager', array['sponsors.manage','campaigns.manage','placements.manage']),
 ('finance_admin','Finance administrator', array['finance.read','payments.refund','payments.pause','subscriptions.manage']),
 ('security_admin','Security administrator', array['security.manage','integrations.disable','accounts.suspend','audit.read']),
 ('communities_admin','Industry communities administrator', array['communities.manage','opportunities.verify']),
 ('agents_admin','AI agents administrator', array['agents.manage','agents.read_logs']),
 ('support_agent','Member support', array['members.read','support.manage']),
 ('data_export_admin','Data export administrator', array['data.export']);

create table admin_role_assignments (
  user_id uuid not null references users(id) on delete cascade,
  role_id int not null references admin_roles(id) on delete restrict,
  granted_by uuid references users(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, role_id, granted_at)
);

-- Administrative powers only apply on a session that passed multifactor authentication.
create or replace function app.has_perm(perm text) returns boolean language sql stable security definer set search_path = public as $$
  select app.mfa_ok() and app.uid() is not null and exists (
    select 1 from admin_role_assignments a join admin_roles r on r.id = a.role_id
    where a.user_id = app.uid() and a.revoked_at is null
      and ('*' = any(r.permissions) or perm = any(r.permissions)))
$$;
create or replace function app.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select app.mfa_ok() and app.uid() is not null and exists (select 1 from admin_role_assignments where user_id = app.uid() and revoked_at is null)
$$;

-- Businesses: the single record of every member business
create table businesses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 80),
  legal_name text not null check (length(legal_name) between 1 and 200),
  display_name text not null check (length(display_name) between 1 and 160),
  primary_industry_id int references industries(id),
  summary text check (length(summary) <= 2000),
  services_text text check (length(services_text) <= 4000),
  offers_to_members text check (length(offers_to_members) <= 2000),
  seeks_from_members text check (length(seeks_from_members) <= 2000),
  website text check (website is null or website ~ '^https://'),
  city text, region text, country text not null default 'US', postal_code text,
  service_area text,
  service_scope text not null default 'local' check (service_scope in ('local','regional','national','international')),
  business_size text check (business_size in ('solo','2_10','11_50','51_200','201_plus')),
  target_customers text,
  partnership_preferences text,
  referral_preferences text,
  availability text,
  qualifications text,
  logo_asset_id uuid,
  verification_status text not null default 'unverified' check (verification_status in ('unverified','pending','verified','rejected')),
  verified_at timestamptz,
  verified_by uuid references users(id),
  status text not null default 'active' check (status in ('active','suspended','closed')),
  legacy_artifact_id text unique,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('simple', coalesce(display_name,'')), 'A') ||
    setweight(to_tsvector('simple', coalesce(services_text,'') || ' ' || coalesce(summary,'')), 'B') ||
    setweight(to_tsvector('simple', coalesce(city,'') || ' ' || coalesce(region,'') || ' ' || coalesce(service_area,'')), 'C')
  ) stored
);
create index businesses_search on businesses using gin(search);
create index businesses_name_trgm on businesses using gin(display_name gin_trgm_ops);
create trigger businesses_touch before update on businesses for each row execute function app.touch();

create table business_industries (
  business_id uuid not null references businesses(id) on delete cascade,
  industry_id int not null references industries(id) on delete restrict,
  trades text[] not null default '{}',
  primary key (business_id, industry_id)
);

create table business_members (
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('owner','manager','sales_rep','assistant')),
  status text not null default 'active' check (status in ('active','invited','removed')),
  added_at timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index business_members_user on business_members(user_id) where status = 'active';

create or replace function app.biz_role(b uuid) returns text language sql stable security definer set search_path = public as $$
  select role from business_members where business_id = b and user_id = app.uid() and status = 'active' $$;
create or replace function app.in_biz(b uuid) returns boolean language sql stable as $$ select app.biz_role(b) is not null $$;
create or replace function app.biz_manage(b uuid) returns boolean language sql stable as $$ select app.biz_role(b) in ('owner','manager') $$;

-- Break-glass administrative access to a member's private workspace: time-limited, reasoned, audited.
create table admin_access_grants (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references users(id),
  business_id uuid not null references businesses(id),
  reason text not null check (length(reason) >= 20),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (expires_at <= created_at + interval '24 hours')
);
create or replace function app.admin_granted(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select app.mfa_ok() and exists (select 1 from admin_access_grants where business_id = b and admin_user_id = app.uid()
    and revoked_at is null and expires_at > now()) $$;
create or replace function app.biz_private(b uuid) returns boolean language sql stable as $$
  select app.in_biz(b) or app.admin_granted(b) $$;

-- Membership plans: prices are configured by administrators, never hardcoded.
create table membership_plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name_en text not null, name_es text not null,
  description_en text, description_es text,
  price_cents int not null check (price_cents >= 0),
  currency text not null default 'usd',
  billing_interval text not null check (billing_interval in ('month','year')),
  stripe_price_id text,
  grace_days int not null default 7 check (grace_days between 0 and 60),
  active boolean not null default false,
  approved_by uuid references users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger plans_touch before update on membership_plans for each row execute function app.touch();

create table plan_entitlements (
  plan_id uuid not null references membership_plans(id) on delete cascade,
  feature_key text not null,
  limit_value int,
  primary key (plan_id, feature_key)
);

create table membership_applications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  applicant_user_id uuid not null references users(id),
  invitation_id uuid,
  status text not null default 'submitted' check (status in ('submitted','under_review','approved','rejected','withdrawn')),
  answers jsonb not null default '{}',
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  decision_note text
);
create unique index one_open_application on membership_applications(business_id) where status in ('submitted','under_review');

create table memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references businesses(id) on delete restrict,
  plan_id uuid references membership_plans(id),
  status text not null default 'approved_unpaid' check (status in ('approved_unpaid','active','past_due','grace','suspended','canceled','expired')),
  current_period_end timestamptz,
  grace_until timestamptz,
  cancel_at_period_end boolean not null default false,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  paid_through date,
  started_at timestamptz,
  canceled_at timestamptz,
  suspended_reason text,
  updated_at timestamptz not null default now()
);
create trigger memberships_touch before update on memberships for each row execute function app.touch();

-- A business appears in the directory and on public pages only while its membership is in good standing.
create or replace function app.biz_listed(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from businesses x join memberships m on m.business_id = x.id
    where x.id = b and x.status = 'active' and m.status in ('active','past_due','grace')) $$;

create or replace function app.active_member() returns boolean language sql stable security definer set search_path = public as $$
  select app.uid() is not null and exists (
    select 1 from business_members bm join memberships m on m.business_id = bm.business_id
    join businesses b on b.id = bm.business_id
    where bm.user_id = app.uid() and bm.status = 'active' and b.status = 'active'
      and m.status in ('active','past_due','grace')) $$;

-- Evidence of affirmative authorization for recurring charges
create table subscription_acceptances (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references memberships(id),
  user_id uuid not null references users(id),
  plan_id uuid not null references membership_plans(id),
  price_cents int not null,
  currency text not null,
  billing_interval text not null,
  disclosure_version text not null,
  disclosure_text text not null,
  checkbox_label text not null,
  accepted_at timestamptz not null default now(),
  ip inet,
  user_agent text
);

-- Tamper-evident audit log: append-only, hash chained.
create sequence audit_log_id_seq;
create table audit_log (
  id bigint primary key,
  at timestamptz not null default clock_timestamp(),
  actor_user_id uuid,
  actor_kind text not null default 'user' check (actor_kind in ('user','system','agent','webhook')),
  action text not null,
  target_type text,
  target_id text,
  business_id uuid,
  detail jsonb not null default '{}',
  ip inet,
  prev_hash text,
  hash text not null default ''
);
create index audit_target on audit_log(target_type, target_id);
create index audit_actor on audit_log(actor_user_id, at desc);

create or replace function app.audit_chain() returns trigger language plpgsql security definer set search_path = public as $$
declare p text;
begin
  -- The lock is held until commit, and the id is drawn after taking it, so id order always matches chain order.
  perform pg_advisory_xact_lock(9001);
  new.id := nextval('audit_log_id_seq');
  select hash into p from audit_log order by id desc limit 1;
  new.prev_hash := coalesce(p, 'genesis');
  new.hash := encode(digest(new.prev_hash || '|' || to_char(new.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(new.actor_user_id::text,'') || '|' ||
     new.actor_kind || '|' || new.action || '|' || coalesce(new.target_type,'') || '|' || coalesce(new.target_id,'') || '|' ||
     coalesce(new.business_id::text,'') || '|' || new.detail::text, 'sha256'), 'hex');
  return new;
end $$;
create trigger audit_chain before insert on audit_log for each row execute function app.audit_chain();

create or replace function app.append_only() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name; end $$;
create trigger audit_no_update before update or delete on audit_log for each row execute function app.append_only();

create or replace function app.audit_verify() returns table(ok boolean, first_bad_id bigint) language plpgsql stable as $$
declare r record; p text := 'genesis'; h text;
begin
  for r in select * from audit_log order by id loop
    h := encode(digest(p || '|' || to_char(r.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(r.actor_user_id::text,'') || '|' || r.actor_kind || '|' || r.action || '|' ||
      coalesce(r.target_type,'') || '|' || coalesce(r.target_id,'') || '|' || coalesce(r.business_id::text,'') || '|' || r.detail::text, 'sha256'), 'hex');
    if r.prev_hash is distinct from p or r.hash is distinct from h then ok := false; first_bad_id := r.id; return next; return; end if;
    p := r.hash;
  end loop;
  ok := true; first_bad_id := null; return next;
end $$;

-- Communication and marketing consent: append-only evidence
create table consent_records (
  id bigserial primary key,
  user_id uuid references users(id),
  subject_email citext,
  subject_phone text,
  channel text not null check (channel in ('email','sms','push','marketing_email','marketing_sms','crm_followup','sponsor_share','contact_share','analytics')),
  purpose text not null,
  granted boolean not null,
  source text not null,
  text_shown text not null,
  recorded_at timestamptz not null default now(),
  ip inet,
  check (user_id is not null or subject_email is not null or subject_phone is not null)
);
create index consent_user on consent_records(user_id, channel, recorded_at desc);
create trigger consent_no_update before update or delete on consent_records for each row execute function app.append_only();

create table privacy_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  kind text not null check (kind in ('export','delete','correct','opt_out_sale_share')),
  status text not null default 'received' check (status in ('received','verifying','in_progress','completed','denied')),
  detail text,
  due_at timestamptz not null default now() + interval '45 days',
  completed_at timestamptz,
  handled_by uuid references users(id),
  created_at timestamptz not null default now()
);

-- Authentication lookups run before a user context exists, so they are narrow security definer functions.
create or replace function app.login_lookup(e citext) returns table(id uuid, password_hash text, status text, locked_until timestamptz, failed_logins int, mfa_enabled boolean)
language sql stable security definer set search_path = public as $$
  select u.id, u.password_hash, u.status, u.locked_until, u.failed_logins, (m.enabled_at is not null)
  from users u left join user_mfa m on m.user_id = u.id where u.email = e and u.deleted_at is null $$;
create or replace function app.session_lookup(th text) returns table(session_id uuid, user_id uuid, mfa_verified_at timestamptz, idle_expires_at timestamptz, absolute_expires_at timestamptz, client text, user_status text, is_admin boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.user_id, s.mfa_verified_at, s.idle_expires_at, s.absolute_expires_at, s.client, u.status,
    exists (select 1 from admin_role_assignments a where a.user_id = s.user_id and a.revoked_at is null)
  from sessions s join users u on u.id = s.user_id
  where s.token_hash = th and s.revoked_at is null and s.idle_expires_at > now() and s.absolute_expires_at > now() $$;
create or replace function app.token_lookup(th text, p text) returns uuid language sql stable security definer set search_path = public as $$
  select user_id from auth_tokens where token_hash = th and purpose = p and used_at is null and expires_at > now() $$;
create or replace function app.record_login(uid uuid, ok boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if ok then update users set failed_logins = 0, locked_until = null where id = uid;
  else update users set failed_logins = failed_logins + 1,
    locked_until = case when failed_logins + 1 >= 10 then now() + interval '15 minutes' else locked_until end where id = uid;
  end if;
end $$;
create or replace function app.email_exists(e citext) returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from users where email = e) $$;


-- Row level security
alter table users enable row level security;
create policy users_self on users using (id = app.uid() or app.has_perm('members.read')) with check (id = app.uid() or app.has_perm('members.read'));
create policy users_signup on users for insert with check (true);

alter table sessions enable row level security;
create policy sessions_self on sessions using (user_id = app.uid());
alter table user_mfa enable row level security;
create policy mfa_self on user_mfa using (user_id = app.uid());

alter table businesses enable row level security;
create policy biz_read on businesses for select using (status = 'active' or app.in_biz(id) or app.has_perm('members.read'));
create policy biz_insert on businesses for insert with check (created_by = app.uid());
create policy biz_update on businesses for update using (app.biz_manage(id) or app.has_perm('business.verify') or app.has_perm('accounts.suspend'));

alter table business_members enable row level security;
create policy bm_read on business_members for select using (user_id = app.uid() or app.in_biz(business_id) or app.has_perm('members.read'));
create policy bm_write on business_members for all using (app.biz_role(business_id) = 'owner' or app.has_perm('members.approve'))
  with check (app.biz_role(business_id) = 'owner' or app.has_perm('members.approve') or (user_id = app.uid() and role = 'owner' and
    exists (select 1 from businesses b where b.id = business_id and b.created_by = app.uid())));

alter table membership_applications enable row level security;
create policy app_read on membership_applications for select using (applicant_user_id = app.uid() or app.in_biz(business_id) or app.has_perm('members.approve'));
create policy app_insert on membership_applications for insert with check (applicant_user_id = app.uid());
create policy app_update on membership_applications for update using (applicant_user_id = app.uid() or app.has_perm('members.approve'));

alter table memberships enable row level security;
create policy ms_read on memberships for select using (app.in_biz(business_id) or app.has_perm('members.read') or app.has_perm('finance.read'));
create policy ms_write on memberships for all using (app.has_perm('members.approve') or app.has_perm('subscriptions.manage') or app.biz_role(business_id) = 'owner')
  with check (app.has_perm('members.approve') or app.has_perm('subscriptions.manage') or app.biz_role(business_id) = 'owner');

alter table subscription_acceptances enable row level security;
create policy sa_read on subscription_acceptances for select using (user_id = app.uid() or app.has_perm('finance.read'));
create policy sa_insert on subscription_acceptances for insert with check (user_id = app.uid());

alter table admin_access_grants enable row level security;
create policy aag on admin_access_grants using (admin_user_id = app.uid() or app.has_perm('security.manage')) with check (admin_user_id = app.uid() and app.is_admin());

alter table admin_role_assignments enable row level security;
create policy ara_read on admin_role_assignments for select using (user_id = app.uid() or app.has_perm('security.manage'));
create policy ara_write on admin_role_assignments for all using (app.has_perm('*')) with check (app.has_perm('*'));

alter table audit_log enable row level security;
create policy audit_insert on audit_log for insert with check (true);
create policy audit_read on audit_log for select using (app.has_perm('audit.read') or actor_user_id = app.uid());

alter table consent_records enable row level security;
create policy consent_insert on consent_records for insert with check (true);
create policy consent_read on consent_records for select using (user_id = app.uid() or app.has_perm('security.manage'));

alter table privacy_requests enable row level security;
create policy pr_self on privacy_requests using (user_id = app.uid() or app.has_perm('support.manage')) with check (user_id = app.uid() or app.has_perm('support.manage'));

alter table auth_tokens enable row level security;
create policy at_self on auth_tokens using (user_id = app.uid());

-- Public projection of a person: only fields safe to show other members.
create view public_people as
  select id, display_name, headline, avatar_asset_id, locale from users where status = 'active' and deleted_at is null;

select app.grant_runtime();
