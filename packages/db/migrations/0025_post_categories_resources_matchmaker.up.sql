-- Community post categories (C21 02), resource library fields (MBP 23) and the Find Me Someone Like This log (S25 07).

-- ---------------------------------------------------------------- post categories
create table post_categories (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  key text not null check (key ~ '^[a-z0-9]+(_[a-z0-9]+)*$' and length(key) between 2 and 60),
  name_en text not null check (length(name_en) between 2 and 80),
  name_es text check (length(name_es) between 2 and 80),
  sort int not null default 100,
  is_default boolean not null default false,
  archived_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (association_id, key)
);

create or replace function app.seed_post_categories(a uuid) returns void language sql security definer set search_path = public as $$
  insert into post_categories(association_id, key, name_en, name_es, sort, is_default)
  select a, c.k, c.en, c.es, c.s, true from (values
    ('introductions','Introductions','Presentaciones',10),
    ('business_opportunities','Business opportunities','Oportunidades de negocio',20),
    ('referrals','Referrals','Referencias',30),
    ('success_stories','Success stories','Historias de éxito',40),
    ('funding_education','Funding education','Educación sobre financiamiento',50),
    ('marketing','Marketing','Mercadeo',60),
    ('contracting','Contracting','Contratación',70),
    ('professional_services','Professional services','Servicios profesionales',80),
    ('general_networking','General networking','Networking general',90)) c(k, en, es, s)
  on conflict (association_id, key) do nothing;
$$;
select app.seed_post_categories(id) from associations;
create or replace function app.seed_post_categories_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin perform app.seed_post_categories(new.id); return new; end $$;
create trigger associations_seed_post_categories after insert on associations for each row execute function app.seed_post_categories_trg();

alter table post_categories enable row level security;
create policy assoc_scope on post_categories as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy pc_r on post_categories for select using (true);
create policy pc_i on post_categories for insert with check (app.has_perm('communities.manage') and is_default = false);
create policy pc_u on post_categories for update using (app.has_perm('communities.manage'));

alter table posts add column category_id uuid references post_categories(id) on delete set null;
create index posts_category on posts(category_id) where category_id is not null;

-- ---------------------------------------------------------------- resource library fields
alter table resources
  add column source_name text check (length(source_name) between 2 and 200),
  add column owner_user_id uuid references users(id),
  add column usage_rights text check (usage_rights in ('member_use','internal_only','public_domain','licensed','permission_on_file')),
  add column version text check (length(version) between 1 and 40),
  add column review_on date,
  add column updated_at timestamptz not null default now();
update resources set owner_user_id = user_id where owner_user_id is null;
alter table resources alter column owner_user_id set not null;
create policy res_u on resources for update using (owner_user_id = app.uid() or user_id = app.uid() or app.has_perm('content.moderate'));

-- ---------------------------------------------------------------- Find Me Someone Like This
-- Each search is kept so a member can see what was asked and what came back. Results hold business ids only.
create table match_searches (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  user_id uuid not null references users(id) on delete cascade,
  source_kind text not null check (source_kind in ('post','business','listing','spotlight','event')),
  source_id uuid not null,
  refine text[] not null default '{}',
  result_business_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index match_searches_user on match_searches(user_id, created_at desc);
alter table match_searches enable row level security;
create policy assoc_scope on match_searches as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
create policy ms_own on match_searches for all using (user_id = app.uid()) with check (user_id = app.uid());

select app.grant_runtime();
