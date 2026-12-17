-- S-14 Share kit (MBP 07): on approved items, copy caption, copy link, download approved assets and native share. Members post on their own
-- accounts. Share intent is logged apart from member-confirmed posts (shares) and from clicks on tracked links to the approved destination.
-- The featured business can withdraw permission; a withdrawn item leaves the active feed and its share assets and tracking links stop working.
alter table library_items add column withdrawn_at timestamptz, add column withdrawn_by uuid references users(id), add column withdrawn_reason text check (length(withdrawn_reason) <= 500);

-- An item can be shared while it is approved, not withdrawn, not taken down, and its business is in standing.
create or replace function app.item_shareable(i uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from library_items x where x.id = i and x.approved_at is not null and x.withdrawn_at is null and x.taken_down_at is null and app.biz_listed(x.business_id)) $$;
create or replace function app.item_owner(i uuid) returns uuid language sql stable security definer set search_path = public as $$ select business_id from library_items where id = i $$;

create table share_intents (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  item_id uuid not null references library_items(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references users(id),
  action text not null check (action in ('copy_caption','copy_link','download','native_share','channel')),
  channel text check (channel in ('linkedin','facebook','x','email')),
  created_at timestamptz not null default now()
);
create index share_intents_item on share_intents(item_id, created_at desc);

create table share_links (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  item_id uuid not null references library_items(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  created_by uuid not null references users(id),
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{16}$'),
  clicks int not null default 0,
  last_click_at timestamptz,
  created_at timestamptz not null default now(),
  unique (item_id, business_id)
);

alter table share_intents enable row level security;
alter table share_links enable row level security;
create policy assoc_scope on share_intents as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy assoc_scope on share_links as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
-- The sharing business sees its own intents and links; the featured business sees all of them for its items.
create policy si_r on share_intents for select using (app.in_biz(business_id) or app.in_biz(app.item_owner(item_id)));
create policy si_i on share_intents for insert with check (user_id = app.uid() and app.in_biz(business_id) and app.active_member() and app.item_shareable(item_id));
create policy sl_r on share_links for select using (app.in_biz(business_id) or app.in_biz(app.item_owner(item_id)));
create policy sl_i on share_links for insert with check (created_by = app.uid() and app.in_biz(business_id) and app.active_member() and app.item_shareable(item_id));

-- A click on a tracked link: counted and sent to the item's approved destination, only while the item can be shared.
create or replace function app.share_click(tok text) returns text language plpgsql volatile security definer set search_path = public as $$
declare l share_links; dest text;
begin
  select * into l from share_links where token = tok and (app.cur_assoc() is null or association_id = app.cur_assoc());
  if not found or not app.item_shareable(l.item_id) then return null; end if;
  select url into dest from library_items where id = l.item_id;
  update share_links set clicks = clicks + 1, last_click_at = now() where id = l.id;
  return dest;
end $$;
select app.grant_runtime();
