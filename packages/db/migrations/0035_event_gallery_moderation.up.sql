-- Event Gallery (Steven 2026-12-16): clips post right away with no approval step; administrators can take a clip down
-- and restrict a member business from posting clips, each with a reason, after posting.
alter table library_items drop constraint library_public_needs_approval;
alter table library_items add constraint library_public_clip check (public_at is null or kind = 'clip');
alter table library_items add column taken_down_at timestamptz, add column taken_down_by uuid references users(id), add column taken_down_reason text check (length(taken_down_reason) <= 500);
drop policy li_public on library_items;
create policy li_public on library_items for select using (public_at is not null and kind = 'clip' and taken_down_at is null and app.biz_listed(business_id));
create policy li_moderate_r on library_items for select using (app.has_perm('content.moderate'));
create policy li_moderate_u on library_items for update using (app.has_perm('content.moderate'));
create table gallery_restrictions (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id) on delete cascade,
  reason text not null check (length(reason) between 5 and 500),
  restricted_by uuid not null references users(id),
  restricted_at timestamptz not null default now(),
  lifted_at timestamptz, lifted_by uuid references users(id), lift_reason text check (length(lift_reason) <= 500)
);
create unique index gallery_restriction_open on gallery_restrictions(business_id) where lifted_at is null;
create table library_moderation_log (
  id bigserial primary key,
  association_id uuid not null default app.cur_assoc() references associations(id),
  item_id uuid references library_items(id) on delete cascade,
  business_id uuid references businesses(id) on delete cascade,
  actor_id uuid not null references users(id),
  action text not null check (action in ('take_down','restore','restrict','lift')),
  reason text not null check (length(reason) between 5 and 500),
  at timestamptz not null default now()
);
-- Whether a business may post clips; readable by the business itself through this function only.
create or replace function app.gallery_restricted(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from gallery_restrictions r where r.business_id = b and r.lifted_at is null and r.association_id = app.cur_assoc()) $$;
alter table gallery_restrictions enable row level security;
alter table library_moderation_log enable row level security;
create policy gr_r on gallery_restrictions for select using (app.has_perm('content.moderate') or app.in_biz(business_id));
create policy gr_i on gallery_restrictions for insert with check (restricted_by = app.uid() and app.has_perm('content.moderate'));
create policy gr_u on gallery_restrictions for update using (app.has_perm('content.moderate'));
create policy gr_scope on gallery_restrictions as restrictive for all using (association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy lml_r on library_moderation_log for select using (app.has_perm('content.moderate'));
create policy lml_i on library_moderation_log for insert with check (actor_id = app.uid() and app.has_perm('content.moderate'));
create policy lml_scope on library_moderation_log as restrictive for all using (association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
insert into notification_event_defaults(event_key, in_app, push, email, sms) values ('gallery.moderation', 'immediate', 'off', 'off', 'off') on conflict (event_key) do nothing;
select app.grant_runtime();
