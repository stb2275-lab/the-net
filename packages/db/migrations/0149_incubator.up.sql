-- Steven, 19 December 2026 (03:12 UTC): "create mentor ship program sector that gets training from certain business people who volunteer this
-- training. And there is a training program that they go to and they graduate from as young entrepreneurs, kind of like an incubator.
-- We'll call it an incubator." Volunteer mentors and trainers, entrepreneurs who apply, cohorts with a training track and sessions,
-- attendance, mentor sign-off, and graduation with a certificate and a graduate badge.

insert into admin_roles(key, name, permissions) values ('incubator_admin', 'Incubator administrator', array['incubator.manage']) on conflict (key) do nothing;

create table incubator_cohorts (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  name text not null check (length(name) between 3 and 120),
  description text check (length(description) <= 2000),
  starts_on date not null,
  ends_on date not null check (ends_on > starts_on),
  capacity int check (capacity between 1 and 500),
  attendance_required int not null default 75 check (attendance_required between 0 and 100),
  status text not null default 'planned' check (status in ('planned','open','running','finished','canceled')),
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table incubator_track_items (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  cohort_id uuid not null references incubator_cohorts(id) on delete cascade,
  position int not null check (position between 1 and 100),
  title text not null check (length(title) between 3 and 160),
  description text check (length(description) <= 1000),
  unique (cohort_id, position)
);

create table incubator_mentors (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  user_id uuid not null references users(id),
  business_id uuid references businesses(id),
  expertise text[] not null check (cardinality(expertise) between 1 and 12),
  bio text not null check (length(bio) between 20 and 1500),
  availability text check (length(availability) <= 300),
  status text not null default 'applied' check (status in ('applied','approved','declined','paused')),
  applied_at timestamptz not null default now(),
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  review_note text check (length(review_note) <= 500),
  unique (association_id, user_id)
);

create table incubator_applications (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  user_id uuid not null references users(id),
  business_id uuid references businesses(id),
  cohort_id uuid references incubator_cohorts(id),
  business_idea text not null check (length(business_idea) between 20 and 2000),
  stage text not null check (stage in ('idea','starting','under_one_year','one_to_three_years')),
  goals text not null check (length(goals) between 20 and 2000),
  needs_free_membership boolean not null default false,
  status text not null default 'applied' check (status in ('applied','accepted','declined','withdrawn')),
  applied_at timestamptz not null default now(),
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  review_note text check (length(review_note) <= 500)
);
create unique index one_open_incubator_application on incubator_applications(association_id, user_id) where status = 'applied';

create table incubator_enrollments (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  cohort_id uuid not null references incubator_cohorts(id),
  user_id uuid not null references users(id),
  business_id uuid references businesses(id),
  application_id uuid references incubator_applications(id),
  mentor_id uuid references incubator_mentors(id),
  status text not null default 'enrolled' check (status in ('enrolled','graduated','withdrawn')),
  enrolled_at timestamptz not null default now(),
  graduated_at timestamptz,
  graduated_by uuid references users(id),
  certificate_code text unique check (certificate_code ~ '^[A-Z0-9]{10}$'),
  withdrawn_reason text check (length(withdrawn_reason) <= 500),
  unique (cohort_id, user_id)
);

create table incubator_sessions (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  cohort_id uuid not null references incubator_cohorts(id) on delete cascade,
  title text not null check (length(title) between 3 and 160),
  description text check (length(description) <= 2000),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  location text check (length(location) <= 300),
  trainer_mentor_id uuid references incubator_mentors(id),
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table incubator_attendance (
  association_id uuid not null default app.cur_assoc() references associations(id),
  session_id uuid not null references incubator_sessions(id) on delete cascade,
  enrollment_id uuid not null references incubator_enrollments(id) on delete cascade,
  present boolean not null,
  marked_by uuid references users(id),
  marked_at timestamptz not null default now(),
  primary key (session_id, enrollment_id)
);

create table incubator_progress (
  association_id uuid not null default app.cur_assoc() references associations(id),
  enrollment_id uuid not null references incubator_enrollments(id) on delete cascade,
  item_id uuid not null references incubator_track_items(id) on delete cascade,
  done_at timestamptz not null default now(),
  signed_off_by uuid references users(id),
  note text check (length(note) <= 500),
  primary key (enrollment_id, item_id)
);

-- Helpers. The mentor of an enrollment, and whether the caller is an approved mentor.
create or replace function app.incubator_my_mentor_id() returns uuid language sql stable security definer set search_path = public as $$
  select id from incubator_mentors where user_id = app.uid() and association_id = app.cur_assoc() and status = 'approved'
$$;
create or replace function app.incubator_mentors_enrollment(e uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from incubator_enrollments x join incubator_mentors m on m.id = x.mentor_id where x.id = e and m.user_id = app.uid() and m.status = 'approved')
$$;
create or replace function app.incubator_in_cohort(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from incubator_enrollments where cohort_id = c and user_id = app.uid() and status <> 'withdrawn')
    or exists (select 1 from incubator_sessions s join incubator_mentors m on m.id = s.trainer_mentor_id where s.cohort_id = c and m.user_id = app.uid())
    or exists (select 1 from incubator_enrollments x join incubator_mentors m on m.id = x.mentor_id where x.cohort_id = c and m.user_id = app.uid())
$$;
-- Names of people and businesses taking part in the incubator, for the people working with them. Only someone who is in the program
-- (an applicant, entrepreneur or mentor) has a name returned here.
create or replace function app.incubator_person(u uuid) returns text language sql stable security definer set search_path = public as $$
  select display_name from users where id = u and (exists (select 1 from incubator_enrollments where user_id = u) or exists (select 1 from incubator_mentors where user_id = u)
    or exists (select 1 from incubator_applications where user_id = u))
$$;
create or replace function app.incubator_business(b uuid) returns text language sql stable security definer set search_path = public as $$
  select display_name from businesses where id = b and (exists (select 1 from incubator_enrollments where business_id = b) or exists (select 1 from incubator_mentors where business_id = b)
    or exists (select 1 from incubator_applications where business_id = b))
$$;
-- Session roster for the trainer of that session or the incubator office.
create or replace function app.incubator_session_roster(s uuid) returns table(enrollment_id uuid, name text, present boolean)
language sql stable security definer set search_path = public as $$
  select e.id, u.display_name, a.present from incubator_sessions x join incubator_enrollments e on e.cohort_id = x.cohort_id and e.status <> 'withdrawn'
  join users u on u.id = e.user_id left join incubator_attendance a on a.session_id = x.id and a.enrollment_id = e.id
  where x.id = s and (app.has_perm('incubator.manage') or exists (select 1 from incubator_mentors m where m.id = x.trainer_mentor_id and m.user_id = app.uid()))
  order by u.display_name
$$;
-- Applicant email for the incubator office only.
create or replace function app.incubator_email(u uuid) returns text language sql stable security definer set search_path = public as $$
  select email from users where id = u and app.has_perm('incubator.manage') and exists (select 1 from incubator_applications where user_id = u)
$$;
-- Public badge: a business with a graduate of THE NET incubator.
create or replace function app.incubator_graduate(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from incubator_enrollments where business_id = b and status = 'graduated')
$$;
-- Public certificate check: only the name, cohort and date, never anything else about the person.
create or replace function app.incubator_certificate(p_code text) returns table(name text, business text, cohort text, graduated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select u.display_name, b.display_name, c.name, e.graduated_at from incubator_enrollments e join users u on u.id = e.user_id join incubator_cohorts c on c.id = e.cohort_id
  left join businesses b on b.id = e.business_id where e.certificate_code = upper(p_code) and e.status = 'graduated'
$$;
-- Public overview numbers and the approved mentors people may see.
create or replace function app.incubator_public_mentors() returns table(id uuid, name text, business text, expertise text[])
language sql stable security definer set search_path = public as $$
  select m.id, u.display_name, b.display_name, m.expertise from incubator_mentors m join users u on u.id = m.user_id left join businesses b on b.id = m.business_id
  where m.status = 'approved' and m.association_id = app.cur_assoc() order by m.reviewed_at
$$;
create or replace function app.incubator_cohort_counts() returns table(cohort_id uuid, enrolled int, graduated int)
language sql stable security definer set search_path = public as $$
  select cohort_id, count(*) filter (where status <> 'withdrawn')::int, count(*) filter (where status = 'graduated')::int from incubator_enrollments
  where association_id = app.cur_assoc() group by cohort_id
$$;

alter table incubator_cohorts enable row level security;
alter table incubator_track_items enable row level security;
alter table incubator_mentors enable row level security;
alter table incubator_applications enable row level security;
alter table incubator_enrollments enable row level security;
alter table incubator_sessions enable row level security;
alter table incubator_attendance enable row level security;
alter table incubator_progress enable row level security;
do $$ declare t text; begin
  foreach t in array array['incubator_cohorts','incubator_track_items','incubator_mentors','incubator_applications','incubator_enrollments','incubator_sessions','incubator_attendance','incubator_progress'] loop
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
    execute format('create policy office_all on %I for all using (app.has_perm(''incubator.manage'')) with check (app.has_perm(''incubator.manage''))', t);
  end loop;
end $$;
-- Cohorts and their training tracks are public program information.
create policy ic_r on incubator_cohorts for select using (status <> 'canceled' or app.has_perm('incubator.manage'));
create policy it_r on incubator_track_items for select using (true);
-- Mentors: the volunteer applies for themselves; others see approved mentors through app.incubator_public_mentors().
create policy im_r on incubator_mentors for select using (user_id = app.uid());
create policy im_i on incubator_mentors for insert with check (user_id = app.uid() and status = 'applied' and reviewed_by is null and app.active_member());
create policy im_u on incubator_mentors for update using (user_id = app.uid()) with check (user_id = app.uid() and status in ('applied','paused'));
-- Applications: the applicant's own.
create policy ia_r on incubator_applications for select using (user_id = app.uid());
create policy ia_i on incubator_applications for insert with check (user_id = app.uid() and status = 'applied' and reviewed_by is null);
create policy ia_u on incubator_applications for update using (user_id = app.uid() and status = 'applied') with check (user_id = app.uid() and status in ('applied','withdrawn') and reviewed_by is null);
-- Enrollments: the entrepreneur and their mentor see them; only the office changes them.
create policy ie_r on incubator_enrollments for select using (user_id = app.uid() or mentor_id = app.incubator_my_mentor_id());
-- Sessions: people in the cohort and its mentors and trainers.
create policy is_r on incubator_sessions for select using (app.incubator_in_cohort(cohort_id));
-- Attendance: the entrepreneur sees their own; the trainer of a session marks it.
create policy iat_r on incubator_attendance for select using (exists (select 1 from incubator_enrollments e where e.id = enrollment_id and (e.user_id = app.uid() or app.incubator_mentors_enrollment(e.id)))
  or exists (select 1 from incubator_sessions s join incubator_mentors m on m.id = s.trainer_mentor_id where s.id = session_id and m.user_id = app.uid()));
create policy iat_w on incubator_attendance for insert with check (marked_by = app.uid() and exists (select 1 from incubator_sessions s join incubator_mentors m on m.id = s.trainer_mentor_id where s.id = session_id and m.user_id = app.uid() and m.status = 'approved'));
create policy iat_u on incubator_attendance for update using (exists (select 1 from incubator_sessions s join incubator_mentors m on m.id = s.trainer_mentor_id where s.id = session_id and m.user_id = app.uid() and m.status = 'approved')) with check (marked_by = app.uid());
-- Training progress: the entrepreneur sees it; their mentor signs items off.
create policy ip_r on incubator_progress for select using (exists (select 1 from incubator_enrollments e where e.id = enrollment_id and e.user_id = app.uid()) or app.incubator_mentors_enrollment(enrollment_id));
create policy ip_i on incubator_progress for insert with check (signed_off_by = app.uid() and app.incubator_mentors_enrollment(enrollment_id));
create policy ip_d on incubator_progress for delete using (app.incubator_mentors_enrollment(enrollment_id));

insert into notification_event_defaults(event_key, in_app, push, email, sms) values
  ('incubator.decision', 'immediate', 'off', 'off', 'off'), ('incubator.mentor', 'immediate', 'off', 'off', 'off'), ('incubator.graduated', 'immediate', 'off', 'off', 'off')
  on conflict do nothing;
select app.grant_runtime();
