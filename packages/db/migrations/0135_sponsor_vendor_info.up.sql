-- RR-172 (LP-0052, Spotlight Network Website Layout Plan 8): each current sponsor can tell members what it buys, how to get on its
-- vendor list, who to contact (name, title, direct line) and where its supplier or community programs are. Active members read it
-- only while the business is a current sponsor; the owner and managers of the business write it.
create table sponsor_vendor_info (
  business_id uuid primary key references businesses(id) on delete cascade,
  buys text check (buys is null or char_length(buys) <= 1000),
  vendor_steps text check (vendor_steps is null or char_length(vendor_steps) <= 1000),
  contact_name text check (contact_name is null or char_length(contact_name) <= 120),
  contact_title text check (contact_title is null or char_length(contact_title) <= 120),
  contact_phone text check (contact_phone is null or contact_phone ~ '^[0-9+() .-]{7,30}$'),
  programs_url text check (programs_url is null or (programs_url ~ '^https://' and char_length(programs_url) <= 500)),
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);
alter table sponsor_vendor_info enable row level security;
create policy svi_r on sponsor_vendor_info for select using (
  app.in_biz(business_id) or (app.active_member() and exists (select 1 from app.current_sponsor_rows() s where s.business_id = sponsor_vendor_info.business_id)));
create policy svi_w on sponsor_vendor_info for all using (app.biz_manage(business_id)) with check (app.biz_manage(business_id));
select app.grant_runtime();
