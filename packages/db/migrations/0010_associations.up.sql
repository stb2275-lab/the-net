-- Associations (networks) as tenants. THE NET is the founding network; other associations subscribe to the same platform
-- and stay fully separated from each other (Master Build Prompts 02, 03, 15 and 27).
--
-- How scoping works
--   Every request runs with app.association_id set to the association the caller is working in. Privileges are never
--   taken from that choice: active membership and staff roles are checked inside the selected association, so picking
--   another association's address only shows what a visitor could see there.
--   Scoped tables carry association_id and a RESTRICTIVE policy, which is ANDed with every existing policy.

create table associations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 2 and 60),
  name text not null check (length(name) between 2 and 160),
  legal_issuer text,
  status text not null default 'provisioning' check (status in ('provisioning','active','suspended','terminated')),
  currency text not null default 'usd' check (currency ~ '^[a-z]{3}$'),
  time_zone text not null default 'America/Chicago',
  billing_contact_email citext,
  owner_user_id uuid references users(id),
  backup_admin_user_id uuid references users(id),
  pending_owner_user_id uuid references users(id),
  pending_owner_requested_at timestamptz,
  service_agreement_version text,
  service_agreement_accepted_at timestamptz,
  service_agreement_accepted_by uuid references users(id),
  founding boolean not null default false,
  -- Maintenance fee waiver (prompt 15). Dates are local dates in the billing time zone.
  activation_date date,
  waiver_months int check (waiver_months is null or waiver_months between 0 and 120),
  first_billable_date date,
  waiver_set_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (owner_user_id is null or backup_admin_user_id is null or owner_user_id <> backup_admin_user_id)
);
create unique index one_founding_association on associations(founding) where founding;
create trigger associations_touch before update on associations for each row execute function app.touch();

-- Every change to fee terms is kept. Association staff can read terms; only the platform back office changes them.
create table association_fee_term_changes (
  id bigserial primary key,
  association_id uuid not null references associations(id) on delete restrict,
  changed_by uuid not null references users(id),
  reason text not null check (length(reason) between 5 and 1000),
  previous jsonb not null,
  next jsonb not null,
  created_at timestamptz not null default now()
);
create trigger fee_terms_append_only before update or delete on association_fee_term_changes for each row execute function app.append_only();

create table association_domains (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references associations(id) on delete cascade,
  domain citext not null unique check (domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  verification_token text not null,
  verified_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz not null default now()
);

-- Single-use invitations for association administrators and staff.
create table association_invites (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references associations(id) on delete cascade,
  email citext not null,
  role_key text not null,
  make_owner boolean not null default false,
  token_hash text not null unique,
  invited_by uuid not null references users(id),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references users(id),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- Delegated operations: the owner lends selected duties to an operator for a fixed period.
-- Payout and receiving-account changes can never be delegated.
create table association_delegations (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references associations(id) on delete cascade,
  operator_user_id uuid not null references users(id),
  scopes text[] not null check (cardinality(scopes) between 1 and 40 and not ('payouts.manage' = any(scopes)) and not ('*' = any(scopes))),
  reason text not null check (length(reason) between 5 and 1000),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  granted_by uuid not null references users(id),
  revoked_at timestamptz,
  revoked_by uuid references users(id),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '366 days')
);

-- Roles: platform roles have association_id null; association roles name the association.
alter table admin_role_assignments add column association_id uuid references associations(id) on delete cascade;
insert into admin_roles(key, name, permissions) values
 ('platform_owner', 'Platform owner', array['platform.associations.manage','platform.billing.manage','platform.status.read']),
 ('association_owner', 'Association owner', array['association.manage','association.staff.manage','association.delegate','members.read','members.approve','members.suspend',
   'subscriptions.manage','business.verify','content.moderate','reports.manage','stories.review','products.moderate','spotlight.manage','spotlight.publish',
   'content.preview','events.manage','events.approve','sponsors.manage','campaigns.manage','placements.manage','finance.read','payments.refund',
   'payouts.manage','audit.read','data.export','communities.manage','agents.manage','integrations.disable']),
 ('marketing_admin', 'Marketing administrator', array['campaigns.manage','placements.manage','content.preview','spotlight.manage']),
 ('education_admin', 'Education administrator', array['courses.manage','courses.approve','communities.manage']),
 ('compliance_admin', 'Compliance administrator', array['audit.read','reports.manage','stories.review','compliance.review','finance.read'])
on conflict (key) do nothing;

create or replace function app.cur_assoc() returns uuid language sql stable as $$
  select nullif(current_setting('app.association_id', true), '')::uuid $$;

-- Platform permissions come only from platform-level assignments. Association permissions come from an assignment in the
-- current association, a platform-level assignment, or an active delegation that lists the permission.
create or replace function app.has_perm(perm text) returns boolean language sql stable security definer set search_path = public as $$
  select app.mfa_ok() and app.uid() is not null and (
    exists (
      select 1 from admin_role_assignments a join admin_roles r on r.id = a.role_id
      where a.user_id = app.uid() and a.revoked_at is null
        and ('*' = any(r.permissions) or perm = any(r.permissions))
        and (a.association_id is null or (perm not like 'platform.%' and a.association_id = app.cur_assoc())))
    or (perm not like 'platform.%' and perm <> 'payouts.manage' and exists (
      select 1 from association_delegations d
      where d.operator_user_id = app.uid() and d.association_id = app.cur_assoc() and d.revoked_at is null
        and now() >= d.starts_at and now() < d.ends_at and perm = any(d.scopes))))
$$;
create or replace function app.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select app.mfa_ok() and app.uid() is not null and exists (select 1 from admin_role_assignments
    where user_id = app.uid() and revoked_at is null and (association_id is null or association_id = app.cur_assoc())) $$;

create or replace function app.active_delegation() returns uuid language sql stable security definer set search_path = public as $$
  select id from association_delegations where operator_user_id = app.uid() and association_id = app.cur_assoc()
    and revoked_at is null and now() >= starts_at and now() < ends_at order by created_at desc limit 1 $$;

-- Association scope on existing tables. Existing rows (development only; production starts empty) move to a founding row.
do $$
declare f uuid;
begin
  if exists (select 1 from businesses) or exists (select 1 from membership_plans) or exists (select 1 from posts) then
    insert into associations(slug, name, status, founding) values ('the-net', 'THE NET', 'active', true) returning id into f;
  end if;
  alter table businesses add column association_id uuid references associations(id) on delete restrict;
  alter table membership_plans add column association_id uuid references associations(id) on delete restrict;
  alter table membership_applications add column association_id uuid references associations(id) on delete restrict;
  alter table memberships add column association_id uuid references associations(id) on delete restrict;
  alter table posts add column association_id uuid references associations(id) on delete restrict;
  alter table events add column association_id uuid references associations(id) on delete restrict;
  alter table listings add column association_id uuid references associations(id) on delete restrict;
  alter table moderation_reports add column association_id uuid references associations(id) on delete restrict;
  alter table audit_log add column association_id uuid;
  if f is not null then
    update businesses set association_id = f; update membership_plans set association_id = f; update membership_applications set association_id = f;
    update memberships set association_id = f; update posts set association_id = f; update events set association_id = f;
    update listings set association_id = f; update moderation_reports set association_id = f;
  end if;
end $$;

alter table membership_plans drop constraint membership_plans_key_key;
create unique index membership_plans_assoc_key on membership_plans(association_id, key);

-- Rows that belong to a business inherit that business's association; rows without one take the request's association.
create or replace function app.inherit_assoc() returns trigger language plpgsql security definer set search_path = public as $$
declare b uuid; a uuid;
begin
  -- Read through jsonb so one function serves tables with different column names.
  b := nullif(coalesce(to_jsonb(new)->>'business_id', to_jsonb(new)->>'organizer_business_id'), '')::uuid;
  if tg_table_name = 'businesses' then b := null; end if;
  if b is not null then select association_id into a from businesses where id = b; end if;
  new.association_id := coalesce(a, new.association_id, app.cur_assoc());
  if new.association_id is null then raise exception 'association_required' using errcode = '23502'; end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['businesses','membership_plans','membership_applications','memberships','posts','events','listings','moderation_reports'] loop
    execute format('alter table %I alter column association_id set default app.cur_assoc()', t);
    execute format('alter table %I alter column association_id set not null', t);
    execute format('create index %I on %I(association_id)', t || '_assoc_idx', t);
    execute format('create trigger %I before insert on %I for each row execute function app.inherit_assoc()', t || '_assoc', t);
    -- A row never moves between associations.
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
  end loop;
end $$;

create or replace function app.freeze_assoc() returns trigger language plpgsql as $$
begin
  if new.association_id is distinct from old.association_id then raise exception 'association_change_not_allowed' using errcode = '42501'; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['businesses','membership_plans','membership_applications','memberships','posts','events','listings','moderation_reports'] loop
    execute format('create trigger %I before update on %I for each row execute function app.freeze_assoc()', t || '_assoc_frozen', t);
  end loop;
end $$;

-- Membership and listing checks are evaluated inside the current association.
create or replace function app.biz_listed(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from businesses x join memberships m on m.business_id = x.id
    where x.id = b and x.status = 'active' and m.status in ('active','past_due','grace')
      and (app.cur_assoc() is null or x.association_id = app.cur_assoc())) $$;
create or replace function app.active_member() returns boolean language sql stable security definer set search_path = public as $$
  select app.uid() is not null and exists (
    select 1 from business_members bm join memberships m on m.business_id = bm.business_id
    join businesses b on b.id = bm.business_id
    where bm.user_id = app.uid() and bm.status = 'active' and b.status = 'active'
      and m.status in ('active','past_due','grace') and b.association_id = app.cur_assoc()) $$;

-- Lookups used by the API to resolve the requested association before a transaction starts.
create or replace function app.assoc_by_slug(s text) returns table(id uuid, slug text, status text) language sql stable security definer set search_path = public as $$
  select id, slug, status from associations where slug = s and status in ('provisioning','active') $$;
create or replace function app.assoc_by_domain(d text) returns table(id uuid, slug text, status text) language sql stable security definer set search_path = public as $$
  select a.id, a.slug, a.status from association_domains x join associations a on a.id = x.association_id
  where x.domain = d and x.verified_at is not null and x.retired_at is null and a.status in ('provisioning','active') $$;
-- Associations where the user holds an active business membership or a staff role, for the switcher.
create or replace function app.my_associations() returns table(id uuid, slug text, name text, via text) language sql stable security definer set search_path = public as $$
  select distinct a.id, a.slug, a.name, 'member' from associations a join businesses b on b.association_id = a.id
    join business_members bm on bm.business_id = b.id where bm.user_id = app.uid() and bm.status = 'active' and a.status in ('provisioning','active')
  union
  select distinct a.id, a.slug, a.name, 'staff' from associations a join admin_role_assignments r on r.association_id = a.id
    where r.user_id = app.uid() and r.revoked_at is null and a.status in ('provisioning','active')
  union
  select distinct a.id, a.slug, a.name, 'operator' from associations a join association_delegations d on d.association_id = a.id
    where d.operator_user_id = app.uid() and d.revoked_at is null and now() between d.starts_at and d.ends_at $$;

-- Audit entries record the association they happened in, and the association is part of the hash.
-- Rows written before this migration have no association and keep their original hash input.
create or replace function app.audit_chain() returns trigger language plpgsql security definer set search_path = public as $$
declare p text;
begin
  perform pg_advisory_xact_lock(9001);
  new.id := nextval('audit_log_id_seq');
  new.association_id := coalesce(new.association_id, app.cur_assoc());
  select hash into p from audit_log order by id desc limit 1;
  new.prev_hash := coalesce(p, 'genesis');
  new.hash := encode(digest(new.prev_hash || '|' || to_char(new.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(new.actor_user_id::text,'') || '|' ||
     new.actor_kind || '|' || new.action || '|' || coalesce(new.target_type,'') || '|' || coalesce(new.target_id,'') || '|' ||
     coalesce(new.business_id::text,'') || '|' || new.detail::text || coalesce('|' || new.association_id::text, ''), 'sha256'), 'hex');
  return new;
end $$;
create or replace function app.audit_verify() returns table(ok boolean, first_bad_id bigint) language plpgsql stable as $$
declare r record; p text := 'genesis'; h text;
begin
  for r in select * from audit_log order by id loop
    h := encode(digest(p || '|' || to_char(r.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(r.actor_user_id::text,'') || '|' || r.actor_kind || '|' || r.action || '|' ||
      coalesce(r.target_type,'') || '|' || coalesce(r.target_id,'') || '|' || coalesce(r.business_id::text,'') || '|' || r.detail::text || coalesce('|' || r.association_id::text, ''), 'sha256'), 'hex');
    if r.prev_hash is distinct from p or r.hash is distinct from h then ok := false; first_bad_id := r.id; return next; return; end if;
    p := r.hash;
  end loop;
  ok := true; first_bad_id := null; return next;
end $$;

alter table associations enable row level security;
-- Anyone may read the public identity of a live association; staff and platform staff see the full record via API checks.
create policy assoc_read on associations for select using (status in ('provisioning','active') or app.has_perm('platform.associations.manage'));
create policy assoc_write on associations for all using (app.has_perm('platform.associations.manage')) with check (app.has_perm('platform.associations.manage'));
create policy assoc_owner_update on associations for update using (owner_user_id = app.uid() and app.mfa_ok() and id = app.cur_assoc());

alter table association_fee_term_changes enable row level security;
create policy aftc_read on association_fee_term_changes for select using (app.has_perm('platform.billing.manage') or (association_id = app.cur_assoc() and app.has_perm('finance.read')));
create policy aftc_insert on association_fee_term_changes for insert with check (app.has_perm('platform.billing.manage'));

alter table association_domains enable row level security;
create policy ad_all on association_domains for all using (app.has_perm('platform.associations.manage') or (association_id = app.cur_assoc() and app.has_perm('association.manage')))
  with check (app.has_perm('platform.associations.manage') or (association_id = app.cur_assoc() and app.has_perm('association.manage')));

alter table association_invites enable row level security;
create policy ai_all on association_invites for all using (app.has_perm('platform.associations.manage') or (association_id = app.cur_assoc() and app.has_perm('association.staff.manage')))
  with check (app.has_perm('platform.associations.manage') or (association_id = app.cur_assoc() and app.has_perm('association.staff.manage')));

alter table association_delegations enable row level security;
create policy dl_read on association_delegations for select using (operator_user_id = app.uid() or (association_id = app.cur_assoc() and app.has_perm('association.delegate')));
create policy dl_write on association_delegations for all using (association_id = app.cur_assoc() and app.has_perm('association.delegate'))
  with check (association_id = app.cur_assoc() and app.has_perm('association.delegate'));

-- People and team records are not association-scoped tables, so administrators see them only through the association they work in.
create or replace function app.user_in_assoc(u uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from business_members bm join businesses b on b.id = bm.business_id where bm.user_id = u and b.association_id = app.cur_assoc())
      or exists (select 1 from membership_applications x where x.applicant_user_id = u and x.association_id = app.cur_assoc())
      or exists (select 1 from admin_role_assignments r where r.user_id = u and r.association_id = app.cur_assoc() and r.revoked_at is null)
      or exists (select 1 from association_delegations d where d.operator_user_id = u and d.association_id = app.cur_assoc()) $$;
create or replace function app.biz_in_assoc(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from businesses where id = b and association_id = app.cur_assoc()) $$;
create or replace function app.platform_staff() returns boolean language sql stable security definer set search_path = public as $$
  select app.mfa_ok() and exists (select 1 from admin_role_assignments a join admin_roles r on r.id = a.role_id
    where a.user_id = app.uid() and a.revoked_at is null and a.association_id is null) $$;
drop policy users_self on users;
create policy users_self on users using (id = app.uid() or app.platform_staff() or (app.has_perm('members.read') and app.user_in_assoc(id)))
  with check (id = app.uid() or app.platform_staff() or (app.has_perm('members.read') and app.user_in_assoc(id)));
create policy bm_assoc on business_members as restrictive for all using (user_id = app.uid() or app.cur_assoc() is null or app.biz_in_assoc(business_id));
create policy ara_staff_read on admin_role_assignments for select using (association_id = app.cur_assoc() and app.has_perm('association.staff.manage'));
create policy ara_assoc on admin_role_assignments as restrictive for select using (user_id = app.uid() or association_id is null or association_id = app.cur_assoc());

-- Queueing a message must not depend on whether the sender may read other people's queued messages (ON CONFLICT
-- consults the read policy). The API renders the template; this only stores it, once per dedupe key.
create or replace function app.outbox_put(u uuid, ch text, addr text, tpl text, loc text, subj text, body text, mkt boolean, consent bigint, dk text, st text)
returns void language sql security definer set search_path = public as $$
  insert into outbound_messages(user_id, channel, to_address, template_key, locale, subject, body_text, is_marketing, consent_record_id, dedupe_key, status)
  values (u, ch, lower(addr), tpl, loc, subj, body, mkt, consent, dk, st) on conflict (dedupe_key) do nothing $$;

select app.grant_runtime();
