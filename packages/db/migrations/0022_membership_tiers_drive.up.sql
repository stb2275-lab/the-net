-- Membership types, access rules and the membership drive.
-- Dues amounts stay open until an administrator enters them. An open amount is stored as null and can never be charged.
-- Up to three membership types are offered at once (tier 1, 2 and 3). Each type lists the products it grants.
-- A membership drive gives every active member complete access for its whole run, whatever type they hold.

alter table membership_plans alter column price_cents drop not null;
alter table membership_plans alter column billing_interval drop not null;
alter table membership_plans add column tier_rank int check (tier_rank between 1 and 3);
create unique index one_active_tier on membership_plans(association_id, tier_rank) where active and tier_rank is not null;

create table membership_drives (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  name text not null check (length(name) between 2 and 80),
  starts_on date not null,
  months int not null default 8 check (months between 1 and 60),
  ends_on date not null,                       -- first day after the drive, local date in the association's time zone
  price_cents int check (price_cents is null or price_cents >= 0),   -- null: amount not set yet
  billing_interval text check (billing_interval in ('one_time','month','year')),
  full_access boolean not null default true,
  status text not null default 'draft' check (status in ('draft','active','ended')),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  started_by uuid references users(id), started_at timestamptz,
  ended_by uuid references users(id), ended_at timestamptz, ended_reason text,
  updated_at timestamptz not null default now(),
  check (ends_on > starts_on)
);
create unique index one_open_drive on membership_drives(association_id) where status in ('draft','active');

create table membership_drive_extensions (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  drive_id uuid not null references membership_drives(id) on delete cascade,
  months_added int not null check (months_added > 0),
  old_ends_on date not null,
  new_ends_on date not null check (new_ends_on > old_ends_on),
  reason text not null check (length(reason) between 5 and 500),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);

create table membership_settings (
  association_id uuid primary key default app.cur_assoc() references associations(id),
  tiers_enforced boolean not null default false,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

alter table memberships add column drive_id uuid references membership_drives(id);

-- True while the association's drive is running today (association time zone) and grants complete access.
create or replace function app.drive_on() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from membership_drives d join associations a on a.id = d.association_id
    where d.association_id = app.cur_assoc() and d.status = 'active' and d.full_access
      and (now() at time zone a.time_zone)::date >= d.starts_on and (now() at time zone a.time_zone)::date < d.ends_on) $$;

-- Whether the signed-in person may use a product. Staff and people who are not active members are left to each route's own checks.
-- Members are limited only when the association has turned tier access on and no drive is running.
create or replace function app.can_use(feature text) returns boolean language sql stable security definer set search_path = public as $$
  select app.uid() is null or app.has_perm('members.read') or not app.active_member()
    or not coalesce((select s.tiers_enforced from membership_settings s where s.association_id = app.cur_assoc()), false)
    or app.drive_on()
    or exists (select 1 from business_members bm join memberships m on m.business_id = bm.business_id
      join businesses b on b.id = bm.business_id join plan_entitlements e on e.plan_id = m.plan_id
      where bm.user_id = app.uid() and bm.status = 'active' and b.status = 'active' and b.association_id = app.cur_assoc()
        and m.status in ('active','past_due','grace') and e.feature_key = feature) $$;

do $$
declare t text;
begin
  foreach t in array array['membership_drives','membership_drive_extensions','membership_settings'] loop
    execute format('create trigger %I before insert on %I for each row execute function app.inherit_assoc()', t || '_assoc', t);
    execute format('create trigger %I before update on %I for each row execute function app.freeze_assoc()', t || '_assoc_frozen', t);
    execute format('alter table %I enable row level security', t);
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
  end loop;
end $$;
create trigger membership_drives_touch before update on membership_drives for each row execute function app.touch();
create trigger membership_settings_touch before update on membership_settings for each row execute function app.touch();

create policy md_r on membership_drives for select using (status = 'active' or app.has_perm('subscriptions.manage') or app.has_perm('members.read'));
create policy md_w on membership_drives for all using (app.has_perm('subscriptions.manage')) with check (app.has_perm('subscriptions.manage'));
create policy mde_r on membership_drive_extensions for select using (true);
create policy mde_i on membership_drive_extensions for insert with check (app.has_perm('subscriptions.manage') and created_by = app.uid());
create policy mst_r on membership_settings for select using (true);
create policy mst_w on membership_settings for all using (app.has_perm('subscriptions.manage')) with check (app.has_perm('subscriptions.manage'));

revoke all on function app.drive_on() from public;
revoke all on function app.can_use(text) from public;
select app.grant_runtime();
