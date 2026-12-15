-- Complimentary membership (Steven, 15 December 2026): an administrator can let a member in for free when needed.
-- A complimentary membership is active with no dues. It records who granted it, why, and an optional last day. It is never charged.
alter table memberships add column complimentary boolean not null default false;
alter table memberships add column comp_until date;
alter table memberships add column comp_reason text check (length(comp_reason) <= 500);
alter table memberships add column comp_granted_by uuid references users(id);
alter table memberships add column comp_granted_at timestamptz;

create table membership_comp_history (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  membership_id uuid not null references memberships(id) on delete cascade,
  business_id uuid not null references businesses(id),
  action text not null check (action in ('granted','changed','ended')),
  until date,
  reason text not null check (length(reason) between 5 and 500),
  by_user uuid references users(id),
  created_at timestamptz not null default now()
);
create index membership_comp_history_biz on membership_comp_history(business_id, created_at desc);
create trigger membership_comp_history_assoc before insert on membership_comp_history for each row execute function app.inherit_assoc();
alter table membership_comp_history enable row level security;
create policy assoc_scope on membership_comp_history as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy mch_r on membership_comp_history for select using (app.has_perm('subscriptions.manage') or app.biz_role(business_id) = 'owner');
create policy mch_i on membership_comp_history for insert with check (app.has_perm('subscriptions.manage'));
select app.grant_runtime();
