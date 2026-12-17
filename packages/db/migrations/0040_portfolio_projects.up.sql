-- B-09 Portfolio and completed projects on the member's story page. The member writes each project in their own words; a client is named only
-- when the member records that the client agreed to be named.
create table business_projects (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  title text not null check (length(title) between 2 and 120),
  summary text not null check (length(summary) between 10 and 2000),
  completed_on date,
  city text check (length(city) <= 80),
  client_name text check (length(client_name) <= 120),
  client_consent boolean not null default false,
  link text check (link ~ '^https://' and length(link) <= 500),
  visibility text not null default 'public' check (visibility in ('public','members','private')),
  sort int not null default 0,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (client_name is null or client_consent)
);
create index business_projects_biz on business_projects(business_id, sort, completed_on desc);
create trigger business_projects_touch before update on business_projects for each row execute function app.touch();
alter table business_projects enable row level security;
-- Same rule as story sections: public projects show on a published page of a business in good standing; members-only to active members.
create policy bp_read on business_projects for select using (
  app.in_biz(business_id) or app.has_perm('stories.review') or (exists (select 1 from business_pages p where p.business_id = business_projects.business_id and p.status = 'published')
    and app.biz_listed(business_id) and (visibility = 'public' or (visibility = 'members' and app.active_member()))));
create policy bp_write on business_projects for all using (app.biz_manage(business_id)) with check (app.biz_manage(business_id) and created_by is not null);
select app.grant_runtime();
