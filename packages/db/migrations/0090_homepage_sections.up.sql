-- RR-102 (PROMPT 23 S25-0802, PROMPT 18 S25-0604): administrators change the homepage sections without changing source code: which
-- sections show, their order and their headings. Each save is audited. The hero stays first and always shows.
create table homepage_sections (
  association_id uuid not null default app.cur_assoc() references associations(id),
  key text not null check (key in ('tally', 'spotlight', 'members', 'find', 'products', 'posts', 'communities', 'events', 'how', 'features', 'join')),
  visible boolean not null default true,
  position int not null check (position between 1 and 50),
  heading text check (length(heading) between 2 and 120),
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  primary key (association_id, key)
);
alter table homepage_sections enable row level security;
create policy assoc_scope on homepage_sections as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy hs_r on homepage_sections for select using (true);
create policy hs_w on homepage_sections for all using (app.has_perm('association.manage')) with check (app.has_perm('association.manage'));
select app.grant_runtime();
