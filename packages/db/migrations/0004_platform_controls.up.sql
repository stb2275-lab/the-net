-- Emergency switches and feature controls managed from the administrative command center.
create table platform_controls (
  key text primary key,
  enabled boolean not null,
  description text not null,
  changed_by uuid references users(id),
  changed_at timestamptz not null default now(),
  reason text
);
insert into platform_controls(key, enabled, description) values
 ('payments.paused', false, 'Stops new checkouts, ticket sales, storefront orders and sponsor invoices from starting'),
 ('publishing.public_paused', false, 'Hides all public website content and blocks new public publishing'),
 ('communications.paused', false, 'Holds every outbound email, SMS and push message in the outbox'),
 ('signups.paused', false, 'Blocks new account registration and membership applications'),
 ('ai.paused', false, 'Disables every AI agent at once');

create or replace function app.control(k text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from platform_controls where key = k), false) $$;

alter table platform_controls enable row level security;
create policy pc_read on platform_controls for select using (true);
create policy pc_write on platform_controls for update using (app.has_perm('security.manage') or app.has_perm('payments.pause')) with check (true);

select app.grant_runtime();
