-- Click test W-12: visitors read "No events are scheduled yet" while members-only events are on the calendar.
-- A count only (no titles or dates) of upcoming published events visible to members, for the public Events and home pages.
create or replace function app.members_only_upcoming_events() returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from events
  where status = 'published' and visibility = 'members' and ends_at >= now()
    and (app.cur_assoc() is null or association_id = app.cur_assoc()) $$;
select app.grant_runtime();

-- Click test W-10: the public Academy lists every published course, members-only ones included, by title, summary, teacher and lesson
-- count only. Lessons stay behind the member check (app.course_visible).
create or replace function app.public_course_catalog() returns table(id uuid, title text, summary text, category text, access text, teacher jsonb, lessons int)
language sql stable security definer set search_path = public as $$
  select c.id, c.title, c.summary, c.category, c.access,
    case when c.presented_by = 'network' then jsonb_build_object('kind', 'network', 'name', 'THE NET', 'line', 'Presented by THE NET')
      when p.id is null then jsonb_build_object('kind', 'member', 'name', pp.display_name, 'line', 'Taught by ' || pp.display_name)
      else jsonb_build_object('kind', p.kind, 'name', p.display_name,
        'business', case when p.teaching_as = 'business' then jsonb_build_object('name', b.display_name, 'slug', case when app.biz_listed(b.id) then b.slug end) end,
        'line', case when p.kind = 'partner' then 'Taught by ' || p.display_name || ', a THE NET partner'
                     when p.teaching_as = 'business' then 'Taught by ' || p.display_name || ' of ' || b.display_name else 'Taught by ' || p.display_name end) end,
    (select count(*)::int from course_lessons l join course_modules m on m.id = l.module_id where m.course_id = c.id)
  from courses c left join instructor_profiles p on p.id = c.instructor_profile_id left join businesses b on b.id = p.business_id
    left join public_people pp on pp.id = c.instructor_user_id
  where c.status = 'published' and (app.cur_assoc() is null or c.association_id = app.cur_assoc())
  order by c.created_at desc limit 300 $$;
select app.grant_runtime();
