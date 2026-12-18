-- RR-114 (C21-0286, 0292, 0299, 0301, 0302; matching member app R-119): appointments with a CRM contact, and a member record on contacts
-- linked to a member.
create table crm_appointments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  contact_id uuid not null references crm_contacts(id) on delete cascade,
  title text not null check (length(title) between 1 and 160),
  starts_at timestamptz not null,
  duration_min int not null check (duration_min between 5 and 480),
  mode text not null check (mode in ('in_person', 'phone', 'video')),
  location text check (length(location) <= 300),
  video_url text check (video_url ~ '^https://' and length(video_url) <= 500),
  notes text check (length(notes) <= 2000),
  status text not null default 'scheduled' check (status in ('scheduled', 'held', 'no_show', 'canceled')),
  owner_user_id uuid references users(id),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index crm_appointments_biz on crm_appointments(business_id, starts_at);
create index crm_appointments_contact on crm_appointments(contact_id, starts_at desc);
create trigger crm_appointments_touch before update on crm_appointments for each row execute function app.touch();
alter table crm_appointments enable row level security;
create policy capp_r on crm_appointments for select using (app.crm_read(business_id, owner_user_id));
create policy capp_i on crm_appointments for insert with check (app.crm_write(business_id, owner_user_id) and app.biz_in_assoc(business_id) and created_by = app.uid());
create policy capp_u on crm_appointments for update using (app.crm_write(business_id, owner_user_id));

-- Whether a member user belongs to a business in good standing. Members already see this: a business in good standing has a public page.
create function app.member_in_standing(u uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from business_members bm where bm.user_id = u and bm.status = 'active' and app.biz_listed(bm.business_id)) $$;

select app.grant_runtime();
