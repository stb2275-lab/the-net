-- Classroom (courses, modules, lessons, quizzes, progress, certificates of completion), points, levels, leaderboards and mentorship.
-- Points come only from recorded activity and have no cash value. Every award and adjustment is kept.

create table courses (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  title text not null check (length(title) between 3 and 160),
  summary text not null check (length(summary) between 10 and 2000),
  category text not null check (category in ('starting','funding','credit','govcon','grants','sales_marketing','ai','social','real_estate','construction','leadership','compliance','accounting','operations')),
  instructor_user_id uuid not null references users(id),
  access text not null default 'member' check (access in ('free','member','premium')),
  min_level int not null default 1 check (min_level between 1 and 9),
  status text not null default 'draft' check (status in ('draft','pending','published','archived')),
  approved_by uuid references users(id), approved_at timestamptz,
  created_at timestamptz not null default now()
);
create table course_modules (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses(id) on delete cascade,
  title text not null check (length(title) between 2 and 160),
  position int not null default 0
);
create table course_lessons (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references course_modules(id) on delete cascade,
  title text not null check (length(title) between 2 and 160),
  kind text not null check (kind in ('text','video','document','audio','quiz')),
  body text check (length(body) <= 20000),
  media_url text check (media_url ~ '^https://' and length(media_url) <= 500),
  position int not null default 0,
  release_at timestamptz
);
create table quiz_questions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references course_lessons(id) on delete cascade,
  prompt text not null check (length(prompt) between 3 and 500),
  options text[] not null check (cardinality(options) between 2 and 6),
  correct_index int not null check (correct_index >= 0),
  position int not null default 0
);
create table lesson_progress (
  user_id uuid not null references users(id) on delete cascade,
  lesson_id uuid not null references course_lessons(id) on delete cascade,
  completed_at timestamptz not null default now(),
  quiz_score int check (quiz_score between 0 and 100),
  primary key (user_id, lesson_id)
);
create sequence certificate_no_seq;
create table certificates (
  id uuid primary key default gen_random_uuid(),
  certificate_no text not null unique default ('NET-C-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('certificate_no_seq')::text, 6, '0')),
  course_id uuid not null references courses(id) on delete restrict,
  user_id uuid not null references users(id) on delete cascade,
  issued_at timestamptz not null default now(),
  unique (course_id, user_id)
);

create table point_rules (
  association_id uuid not null references associations(id),
  event_key text not null check (event_key in ('like_received','lesson_completed','course_completed','discussion_reply','referral_accepted','referral_closed','event_attended','share_recorded','one_to_one_completed')),
  points int not null check (points between 0 and 500),
  daily_cap int not null default 50 check (daily_cap between 0 and 10000),
  primary key (association_id, event_key)
);
create table point_ledger (
  id bigserial primary key,
  association_id uuid not null default app.cur_assoc() references associations(id),
  user_id uuid not null references users(id) on delete cascade,
  event_key text not null,
  points int not null,
  source_id text not null,                                     -- the record that earned it, so the same activity never pays twice
  reason text,                                                 -- required for administrator adjustments
  awarded_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (association_id, user_id, event_key, source_id)
);
create index point_ledger_user on point_ledger(association_id, user_id, created_at);
create table level_thresholds (
  association_id uuid not null references associations(id),
  level int not null check (level between 1 and 9),
  name text not null check (length(name) between 2 and 60),
  min_points int not null check (min_points >= 0),
  primary key (association_id, level)
);

create table mentorships (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  mentor_user_id uuid not null references users(id),
  mentee_user_id uuid not null references users(id),
  goals text not null check (length(goals) between 5 and 2000),
  status text not null default 'requested' check (status in ('requested','active','declined','ended')),
  milestones jsonb not null default '[]',
  created_at timestamptz not null default now(),
  check (mentor_user_id <> mentee_user_id)
);
create table mentor_notes (
  mentorship_id uuid not null references mentorships(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  body_enc text not null,
  updated_at timestamptz not null default now(),
  primary key (mentorship_id, user_id)
);
create table mentor_profiles (
  user_id uuid primary key references users(id) on delete cascade,
  association_id uuid not null default app.cur_assoc() references associations(id),
  topics text not null check (length(topics) between 5 and 1000),
  capacity int not null default 2 check (capacity between 1 and 10),
  accepting boolean not null default true
);

-- Founding defaults for every association; administrators change them.
insert into level_thresholds(association_id, level, name, min_points)
select a.id, l.level, l.name, l.min_points from associations a cross join (values (1,'New Member',0),(2,'Active Member',5),(3,'Connector',20),(4,'Collaborator',50),(5,'Business Builder',100),
  (6,'Network Leader',200),(7,'Business Mentor',400),(8,'Executive Ambassador',800),(9,'Founders Circle',1500)) l(level, name, min_points);
insert into point_rules(association_id, event_key, points, daily_cap)
select a.id, r.k, r.p, r.c from associations a cross join (values ('like_received',1,25),('lesson_completed',2,40),('course_completed',10,50),('discussion_reply',1,10),
  ('referral_accepted',5,50),('referral_closed',15,150),('event_attended',3,15),('share_recorded',1,10),('one_to_one_completed',3,15)) r(k, p, c);
-- New associations get the same defaults.
create or replace function app.seed_points() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into level_thresholds(association_id, level, name, min_points) select new.id, l.level, l.name, l.min_points from (values (1,'New Member',0),(2,'Active Member',5),(3,'Connector',20),
    (4,'Collaborator',50),(5,'Business Builder',100),(6,'Network Leader',200),(7,'Business Mentor',400),(8,'Executive Ambassador',800),(9,'Founders Circle',1500)) l(level, name, min_points);
  insert into point_rules(association_id, event_key, points, daily_cap) select new.id, r.k, r.p, r.c from (values ('like_received',1,25),('lesson_completed',2,40),('course_completed',10,50),
    ('discussion_reply',1,10),('referral_accepted',5,50),('referral_closed',15,150),('event_attended',3,15),('share_recorded',1,10),('one_to_one_completed',3,15)) r(k, p, c);
  return new;
end $$;
create trigger associations_seed_points after insert on associations for each row execute function app.seed_points();

-- Points are written only through this function, which applies the rule, the daily cap and the one-award-per-record rule.
create or replace function app.award_points(u uuid, k text, src text) returns int language plpgsql security definer set search_path = public as $$
declare r record; today int; give int;
begin
  if u is null or app.cur_assoc() is null then return 0; end if;
  select * into r from point_rules where association_id = app.cur_assoc() and event_key = k;
  if r is null or r.points = 0 then return 0; end if;
  select coalesce(sum(points), 0) into today from point_ledger where association_id = app.cur_assoc() and user_id = u and event_key = k and created_at >= date_trunc('day', now()) and awarded_by is null;
  give := least(r.points, greatest(0, r.daily_cap - today));
  if give <= 0 then return 0; end if;
  insert into point_ledger(association_id, user_id, event_key, points, source_id) values (app.cur_assoc(), u, k, give, src) on conflict do nothing;
  if not found then return 0; end if;
  return give;
end $$;

create trigger point_ledger_append_only before update or delete on point_ledger for each row execute function app.append_only();
do $$
declare t text;
begin
  foreach t in array array['courses','mentorships'] loop
    execute format('create trigger %I before insert on %I for each row execute function app.inherit_assoc()', t || '_assoc', t);
    execute format('create trigger %I before update on %I for each row execute function app.freeze_assoc()', t || '_assoc_frozen', t);
  end loop;
  foreach t in array array['courses','mentorships','point_ledger','mentor_profiles'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy assoc_scope on %I as restrictive for all using (app.cur_assoc() is null or association_id = app.cur_assoc()) with check (association_id = app.cur_assoc())', t);
  end loop;
  foreach t in array array['course_modules','course_lessons','quiz_questions','lesson_progress','certificates','point_rules','level_thresholds','mentor_notes'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

create or replace function app.course_editor(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from courses where id = c and (instructor_user_id = app.uid() or app.has_perm('courses.manage'))) $$;
create or replace function app.course_visible(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from courses where id = c and (status = 'published' and (access = 'free' or app.active_member()) or instructor_user_id = app.uid() or app.has_perm('courses.manage'))) $$;
create policy co_r on courses for select using (instructor_user_id = app.uid() or app.course_visible(id));
create policy co_i on courses for insert with check (instructor_user_id = app.uid() and status in ('draft','pending') and (app.active_member() or app.has_perm('courses.manage')));
create policy co_u on courses for update using (instructor_user_id = app.uid() or app.has_perm('courses.manage'))
  with check (status in ('draft','pending','archived') or app.has_perm('courses.approve'));
create policy cm_r on course_modules for select using (app.course_visible(course_id));
create policy cm_w on course_modules for all using (app.course_editor(course_id)) with check (app.course_editor(course_id));
create policy cl_r on course_lessons for select using (exists (select 1 from course_modules m where m.id = module_id and app.course_visible(m.course_id)));
create policy cl_w on course_lessons for all using (exists (select 1 from course_modules m where m.id = module_id and app.course_editor(m.course_id)))
  with check (exists (select 1 from course_modules m where m.id = module_id and app.course_editor(m.course_id)));
create policy qq_r on quiz_questions for select using (exists (select 1 from course_lessons l join course_modules m on m.id = l.module_id where l.id = lesson_id and app.course_visible(m.course_id)));
create policy qq_w on quiz_questions for all using (exists (select 1 from course_lessons l join course_modules m on m.id = l.module_id where l.id = lesson_id and app.course_editor(m.course_id)))
  with check (exists (select 1 from course_lessons l join course_modules m on m.id = l.module_id where l.id = lesson_id and app.course_editor(m.course_id)));
create policy lp_r on lesson_progress for select using (user_id = app.uid());
create policy lp_w on lesson_progress for insert with check (user_id = app.uid());
create policy lp_u on lesson_progress for update using (user_id = app.uid());
create policy ce_r on certificates for select using (true);              -- anyone holding a certificate number can check it
create policy ce_i on certificates for insert with check (user_id = app.uid());
create policy pr_r on point_rules for select using (true);
create policy pr_w on point_rules for all using (app.has_perm('communities.manage')) with check (app.has_perm('communities.manage'));
create policy lt_r on level_thresholds for select using (true);
create policy lt_w on level_thresholds for all using (app.has_perm('communities.manage')) with check (app.has_perm('communities.manage'));
create policy pl_r on point_ledger for select using (user_id = app.uid() or app.active_member() or app.has_perm('communities.manage'));
create policy pl_i on point_ledger for insert with check (awarded_by = app.uid() and app.has_perm('communities.manage') and reason is not null);
create or replace function app.mentor_load(u uuid) returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from mentorships where mentor_user_id = u and status = 'active' $$;
-- Certificate check for anyone holding the number: course title, holder name and date only.
create or replace function app.certificate_lookup(n text) returns table(certificate_no text, issued_at timestamptz, title text, holder text) language sql stable security definer set search_path = public as $$
  select c.certificate_no, c.issued_at, co.title, u.display_name from certificates c join courses co on co.id = c.course_id join users u on u.id = c.user_id where c.certificate_no = n $$;
create policy ms_r on mentorships for select using (mentor_user_id = app.uid() or mentee_user_id = app.uid() or app.has_perm('communities.manage'));
create policy ms_i on mentorships for insert with check (mentee_user_id = app.uid() and app.active_member());
create policy ms_u on mentorships for update using (mentor_user_id = app.uid() or mentee_user_id = app.uid());
create policy mn_rw on mentor_notes for all using (user_id = app.uid()) with check (user_id = app.uid());
create policy mp_r on mentor_profiles for select using (app.active_member() or user_id = app.uid());
create policy mp_w on mentor_profiles for all using (user_id = app.uid()) with check (user_id = app.uid() and app.active_member());

insert into notification_event_defaults values ('classroom.update','immediate','off','weekly','off'), ('mentorship.request','immediate','immediate','daily','off'), ('level.up','immediate','immediate','off','off') on conflict do nothing;
select app.grant_runtime();
