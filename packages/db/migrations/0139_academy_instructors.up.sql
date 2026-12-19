-- RR-179 Academy instructors and five more categories for educators and helping professions (Steven 19 December 2026): personal finance and
-- investing basics, teaching and education (including children and youth), personal development, business coaching and mentoring, personal and
-- family wellbeing. In the Academy a member applies once to teach, as themselves or for one of their member businesses, lists the categories
-- and any credentials, and states any related service they or their business sell. The office approves the person for named categories,
-- checks each credential, or returns or suspends. Only approved instructors write courses, only in their approved categories. A course says
-- who teaches it (person, business or partner) or that THE NET presents it. Credentials show publicly only once the office checked them.

create table instructor_profiles (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  kind text not null default 'member' check (kind in ('member','partner')),
  user_id uuid references users(id),
  teaching_as text not null default 'self' check (teaching_as in ('self','business')),
  business_id uuid references businesses(id),
  display_name text not null check (length(display_name) between 2 and 120),
  bio text not null check (length(bio) between 20 and 1500),
  experience text not null check (length(experience) between 20 and 2000),
  website text check (website ~ '^https://' and length(website) <= 300),
  categories text[] not null default '{}',
  approved_categories text[] not null default '{}',
  disclosure text check (length(disclosure) <= 500),
  status text not null default 'submitted' check (status in ('submitted','approved','returned','suspended')),
  office_note text check (length(office_note) <= 1000),
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'member' and user_id is not null) or (kind = 'partner' and user_id is null and teaching_as = 'self')),
  check (teaching_as = 'self' or business_id is not null)
);
create unique index instructor_profiles_user on instructor_profiles(association_id, user_id) where user_id is not null;

create table instructor_credentials (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references instructor_profiles(id) on delete cascade,
  label text not null check (length(label) between 3 and 160),
  issuer text check (length(issuer) <= 160),
  number text check (length(number) <= 80),
  document_url text check (document_url ~ '^https://' and length(document_url) <= 500),
  status text not null default 'listed' check (status in ('listed','checked','not_confirmed')),
  checked_by uuid references users(id),
  checked_at timestamptz,
  created_at timestamptz not null default now()
);

alter table courses drop constraint courses_category_check;
alter table courses add constraint courses_category_check check (category in ('starting','funding','credit','personal_credit','govcon','grants','sales_marketing','ai','social',
  'real_estate','construction','leadership','compliance','accounting','operations',
  'personal_finance','education','personal_development','coaching','wellbeing'));
alter table courses alter column instructor_user_id drop not null;
alter table courses add column presented_by text not null default 'instructor' check (presented_by in ('instructor','network')),
  add column instructor_profile_id uuid references instructor_profiles(id),
  add column attested_at timestamptz,
  add column office_note text check (length(office_note) <= 1000),
  add column live_event_id uuid references events(id) on delete set null;
alter table courses add constraint courses_who check (presented_by = 'network' or instructor_user_id is not null or instructor_profile_id is not null);

alter table instructor_profiles enable row level security;
alter table instructor_credentials enable row level security;
create policy assoc_scope on instructor_profiles as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc());
-- Profiles and credentials are private to the person and the education office. The public reads only what app.course_teacher returns.
create policy ip_r on instructor_profiles for select using (user_id = app.uid() or app.has_perm('courses.approve') or app.has_perm('courses.manage'));
create policy ip_i on instructor_profiles for insert with check ((kind = 'member' and user_id = app.uid() and status = 'submitted' and approved_categories = '{}' and app.active_member()
  and (teaching_as = 'self' or app.biz_manage(business_id))) or app.has_perm('courses.manage'));
create policy ip_u on instructor_profiles for update using (user_id = app.uid() or app.has_perm('courses.approve') or app.has_perm('courses.manage'))
  with check (user_id = app.uid() or app.has_perm('courses.approve') or app.has_perm('courses.manage'));
create policy ic_r on instructor_credentials for select using (exists (select 1 from instructor_profiles p where p.id = profile_id and (p.user_id = app.uid() or app.has_perm('courses.approve') or app.has_perm('courses.manage'))));
create policy ic_w on instructor_credentials for all using (exists (select 1 from instructor_profiles p where p.id = profile_id and (p.user_id = app.uid() or app.has_perm('courses.approve') or app.has_perm('courses.manage'))))
  with check (exists (select 1 from instructor_profiles p where p.id = profile_id and (p.user_id = app.uid() or app.has_perm('courses.approve') or app.has_perm('courses.manage'))));

-- A person may change their own profile text, but never their own approval, categories granted, office note or a credential check.
create or replace function app.instructor_profile_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'thenet_app' or app.has_perm('courses.approve') or app.has_perm('courses.manage') then return new; end if;
  if tg_op = 'INSERT' then return new; end if;
  if new.approved_categories is distinct from old.approved_categories or new.office_note is distinct from old.office_note
     or new.reviewed_by is distinct from old.reviewed_by or new.reviewed_at is distinct from old.reviewed_at or new.kind is distinct from old.kind
     or new.user_id is distinct from old.user_id then raise exception 'instructor_review_fields' using errcode = '42501'; end if;
  if old.status = 'suspended' then raise exception 'instructor_suspended' using errcode = '42501'; end if;
  if new.status not in ('submitted') and new.status is distinct from old.status then raise exception 'instructor_status' using errcode = '42501'; end if;
  if new.teaching_as = 'business' and not app.biz_manage(new.business_id) then raise exception 'instructor_business' using errcode = '42501'; end if;
  return new;
end $$;
create trigger instructor_profile_guard before insert or update on instructor_profiles for each row execute function app.instructor_profile_guard();

create or replace function app.instructor_credential_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'thenet_app' or app.has_perm('courses.approve') or app.has_perm('courses.manage') then return new; end if;
  if tg_op = 'INSERT' and (new.status <> 'listed' or new.checked_by is not null or new.checked_at is not null) then raise exception 'credential_check_office_only' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' and (new.status is distinct from old.status or new.checked_by is distinct from old.checked_by or new.checked_at is distinct from old.checked_at) then
    raise exception 'credential_check_office_only' using errcode = '42501'; end if;
  return new;
end $$;
create trigger instructor_credential_guard before insert or update on instructor_credentials for each row execute function app.instructor_credential_guard();

-- Only an approved, not suspended instructor writes a course, in a category the office approved, under their own profile.
create or replace function app.course_instructor_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if current_user <> 'thenet_app' or app.has_perm('courses.manage') or app.has_perm('courses.approve') then return new; end if;
  if new.presented_by <> 'instructor' then raise exception 'course_presenter_office_only' using errcode = '42501'; end if;
  select * into p from instructor_profiles where id = new.instructor_profile_id;
  if p.id is null or p.user_id is distinct from app.uid() or new.instructor_user_id is distinct from app.uid() then raise exception 'instructor_required' using errcode = '42501'; end if;
  if p.status = 'suspended' or not (new.category = any(p.approved_categories)) then raise exception 'instructor_category' using errcode = '42501'; end if;
  return new;
end $$;
create trigger course_instructor_guard before insert or update on courses for each row execute function app.course_instructor_guard();

-- What anyone who may see the course is shown about who teaches it.
create or replace function app.course_teacher(c uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when co.presented_by = 'network' then jsonb_build_object('kind', 'network', 'name', 'THE NET', 'line', 'Presented by THE NET')
    when p.id is null then jsonb_build_object('kind', 'member', 'name', pp.display_name, 'line', 'Taught by ' || pp.display_name)
    else jsonb_build_object('kind', p.kind, 'name', p.display_name, 'bio', p.bio, 'website', p.website, 'disclosure', p.disclosure,
      'business', case when p.teaching_as = 'business' then jsonb_build_object('name', b.display_name, 'slug', case when app.biz_listed(b.id) then b.slug end) end,
      'line', case when p.kind = 'partner' then 'Taught by ' || p.display_name || ', a THE NET partner'
                   when p.teaching_as = 'business' then 'Taught by ' || p.display_name || ' of ' || b.display_name else 'Taught by ' || p.display_name end,
      'credentials', coalesce((select jsonb_agg(jsonb_build_object('label', ic.label, 'issuer', ic.issuer, 'checkedAt', ic.checked_at) order by ic.created_at)
        from instructor_credentials ic where ic.profile_id = p.id and ic.status = 'checked'), '[]'::jsonb)) end
  from courses co left join instructor_profiles p on p.id = co.instructor_profile_id left join businesses b on b.id = p.business_id
    left join public_people pp on pp.id = co.instructor_user_id
  where co.id = c and app.course_visible(c) $$;

insert into notification_event_defaults values ('classroom.instructor','immediate','immediate','off','off') on conflict do nothing;

select app.grant_runtime();
