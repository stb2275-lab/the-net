-- Steven, 19 December 2026 (03:13 UTC): a tax credit workforce tab. It explains how hiring second chance workers works for a business and
-- "will lead to the companies that supply these individuals. Their information will be inside there." The office keeps the partner list.
-- Each partner row records where its details were checked (source_url, checked_on).

insert into admin_roles(key, name, permissions) values ('workforce_admin', 'Workforce partners administrator', array['workforce.manage']) on conflict (key) do nothing;

create table workforce_partners (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  name text not null check (length(name) between 2 and 160),
  kind text not null check (kind in ('state_agency','workforce_board','nonprofit','staffing')),
  area text check (length(area) <= 160),
  what text not null check (length(what) between 10 and 1200),
  website text check (website ~ '^https://[^\s]+$' and length(website) <= 300),
  phone text check (length(phone) <= 40),
  email text check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 200),
  address text check (length(address) <= 300),
  source_url text not null check (source_url ~ '^https://[^\s]+$' and length(source_url) <= 500),
  checked_on date not null,
  position int not null default 100,
  active boolean not null default true,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workforce_partners_assoc on workforce_partners(association_id, active, position);
alter table workforce_partners enable row level security;
create policy assoc_scope on workforce_partners as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy wp_r on workforce_partners for select using (active or app.has_perm('workforce.manage'));
create policy wp_office on workforce_partners for all using (app.has_perm('workforce.manage')) with check (app.has_perm('workforce.manage'));

-- Starting list, details as published by each organization or a public listing, checked 19 December 2026.
insert into workforce_partners(association_id, name, kind, area, what, website, phone, email, address, source_url, checked_on, position)
select a.id, v.name, v.kind, v.area, v.what, v.website, v.phone, v.email, v.address, v.source_url, date '2026-12-19', v.position from associations a cross join (values
  ('Texas Workforce Commission, second chance hiring', 'state_agency', 'All of Texas',
   'Free state help for employers hiring people with records: fidelity bonding, job posting on WorkInTexas.com, hiring events, training funds and the local Workforce Solutions office.',
   'https://twc.texas.gov/employer-resources/reentry', '877-463-1777', null, null, 'https://twc.texas.gov/employer-resources/reentry', 10),
  ('Workforce Solutions for Tarrant County', 'workforce_board', 'Tarrant County',
   'The local workforce board for Tarrant County. Employer services, job posting and specialized programs for job seekers, including people coming home from incarceration.',
   'https://workforcesolutions.net', null, null, null, 'https://workforcesolutions.net/job-seeker-services/specialized-programs/', 20),
  ('Unlocking DOORS', 'nonprofit', 'North Texas',
   'Nonprofit reentry network in Dallas. Runs employer partnerships, work readiness training, industry training and job retention support for people with records.',
   'https://unlockingdoors.org', '(469) 587-7855', null, '12225 Greenville Avenue, Suite 850, Dallas, Texas 75243', 'https://secondchancebusinesscoalition.org/unlocking-doors', 30),
  ('Cornbread Hustle', 'staffing', 'Dallas',
   'Dallas staffing company that places people in recovery and people coming out of incarceration with employers. Part of TruRecruiting since 2026.',
   'https://cornbreadhustle.com', null, null, null, 'https://dallasinnovates.com/?p=290703', 40)
) as v(name, kind, area, what, website, phone, email, address, source_url, position);

select app.grant_runtime();
