-- Sponsor plan Section 9 item 6 (Steven, 19 December 2026 03:30 UTC): a sponsor can underwrite the Incubator, one Academy category or the
-- Tax Credit Workforce program for a term. The program page names the underwriter while the term runs, and the sponsor and the office get
-- an end-of-term report of what the program did (counts from records only). The office records the term; no money moves here.
create table sponsor_underwritings (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null default app.cur_assoc() references associations(id),
  business_id uuid not null references businesses(id),
  program text not null check (program in ('incubator', 'academy', 'workforce')),
  academy_category text check (academy_category ~ '^[a-z_]{2,40}$'),
  starts_on date not null,
  ends_on date not null check (ends_on > starts_on),
  note text check (length(note) <= 500),
  status text not null default 'active' check (status in ('active', 'withdrawn')),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  check ((program = 'academy') = (academy_category is not null))
);
create index sponsor_underwritings_live on sponsor_underwritings(association_id, program, starts_on, ends_on) where status = 'active';
-- One underwriter per program (or Academy category) at a time.
create or replace function app.underwriting_overlap() returns trigger language plpgsql as $$
begin
  if new.status = 'active' and exists (select 1 from sponsor_underwritings u where u.id <> new.id and u.status = 'active'
      and u.association_id = new.association_id and u.program = new.program and coalesce(u.academy_category, '') = coalesce(new.academy_category, '')
      and daterange(u.starts_on, u.ends_on, '[]') && daterange(new.starts_on, new.ends_on, '[]')) then
    raise exception 'sponsor_underwriting_taken' using hint = 'Another sponsor underwrites this program for part of those dates.';
  end if;
  return new;
end $$;
create trigger underwriting_overlap before insert or update on sponsor_underwritings for each row execute function app.underwriting_overlap();
alter table sponsor_underwritings enable row level security;
create policy suw_office on sponsor_underwritings for all using (app.has_perm('sponsors.manage')) with check (app.has_perm('sponsors.manage') and created_by = app.uid());
create policy suw_sponsor on sponsor_underwritings for select using (app.in_biz(business_id));

-- Public: who underwrites a program today (name and page link only).
create or replace function app.program_underwriters(p_program text) returns table(program text, academy_category text, name text, slug text, ends_on date)
language sql stable security definer set search_path = public as $$
  select u.program, u.academy_category, b.display_name, case when app.biz_listed(b.id) then b.slug end, u.ends_on
  from sponsor_underwritings u join businesses b on b.id = u.business_id
  where u.status = 'active' and u.association_id = app.cur_assoc() and (p_program is null or u.program = p_program)
    and (now() at time zone 'America/Chicago')::date between u.starts_on and u.ends_on $$;

-- End-of-term report: counts of what the program did during the term. Only the sponsor's own people and the office.
create or replace function app.underwriting_report(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u sponsor_underwritings; f timestamptz; t timestamptz; r jsonb;
begin
  select * into u from sponsor_underwritings where id = p_id and association_id = app.cur_assoc();
  if u.id is null then return null; end if;
  if session_user = 'thenet_app' and not (app.in_biz(u.business_id) or app.has_perm('sponsors.manage')) then raise exception 'not allowed' using errcode = '42501'; end if;
  f := (u.starts_on::timestamp at time zone 'America/Chicago'); t := ((u.ends_on + 1)::timestamp at time zone 'America/Chicago');
  if u.program = 'incubator' then
    r := jsonb_build_object(
      'applications', (select count(*) from incubator_applications a where a.association_id = u.association_id and a.applied_at >= f and a.applied_at < t),
      'enrolled', (select count(*) from incubator_enrollments e where e.association_id = u.association_id and e.enrolled_at >= f and e.enrolled_at < t),
      'sessionsHeld', (select count(*) from incubator_sessions s join incubator_cohorts c on c.id = s.cohort_id where c.association_id = u.association_id and s.starts_at >= f and s.starts_at < least(t, now())),
      'graduates', (select count(*) from incubator_enrollments e where e.association_id = u.association_id and e.status = 'graduated' and e.graduated_at >= f and e.graduated_at < t),
      'mentors', (select count(*) from incubator_mentors m where m.association_id = u.association_id and m.status = 'approved'));
  elsif u.program = 'academy' then
    r := jsonb_build_object(
      'courses', (select count(*) from courses c where c.association_id = u.association_id and c.category = u.academy_category and c.status = 'published'),
      'lessonsCompleted', (select count(*) from lesson_progress lp join course_lessons l on l.id = lp.lesson_id join course_modules m on m.id = l.module_id join courses c on c.id = m.course_id
        where c.association_id = u.association_id and c.category = u.academy_category and lp.completed_at >= f and lp.completed_at < t),
      'learners', (select count(distinct lp.user_id) from lesson_progress lp join course_lessons l on l.id = lp.lesson_id join course_modules m on m.id = l.module_id join courses c on c.id = m.course_id
        where c.association_id = u.association_id and c.category = u.academy_category and lp.completed_at >= f and lp.completed_at < t),
      'certificates', (select count(*) from certificates ce join courses c on c.id = ce.course_id where c.association_id = u.association_id and c.category = u.academy_category and ce.issued_at >= f and ce.issued_at < t));
  else
    r := jsonb_build_object(
      'partnersListed', (select count(*) from workforce_partners w where w.association_id = u.association_id and w.active),
      'partnersAdded', (select count(*) from workforce_partners w where w.association_id = u.association_id and w.created_at >= f and w.created_at < t));
  end if;
  return jsonb_build_object('program', u.program, 'academyCategory', u.academy_category, 'startsOn', u.starts_on, 'endsOn', u.ends_on,
    'ended', (now() at time zone 'America/Chicago')::date > u.ends_on, 'measures', r);
end $$;
select app.grant_runtime();
