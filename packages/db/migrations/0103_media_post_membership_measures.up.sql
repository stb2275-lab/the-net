-- RR-121 (S25-0482, S25-0483, S25-0484, S25-0499): story video plays and finishes, post impressions and membership activity for My Numbers.
-- Plays, finishes and impressions use the same daily one-way visitor code as page views: each visitor counts once a day per item.
alter table page_views drop constraint page_views_kind_check;
alter table page_views add constraint page_views_kind_check check (kind in ('profile', 'listing', 'story_video', 'story_video_complete', 'post'));

-- Membership activity of a business's active people inside a date range (Central days), matching the member app's R-123: posts published,
-- comments written, discussions started, replies, event sign-ups, introductions requested and Classroom lessons completed.
-- Only people on that business may read it.
create function app.membership_activity(b uuid, f date, t date) returns table (d date, kind text, person text, detail text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not app.in_biz(b) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with team as (select m.user_id from business_members m where m.business_id = b and m.status = 'active')
  select (p.published_at at time zone 'America/Chicago')::date, 'post_published'::text, u.display_name::text, left(p.body, 80)
    from posts p join users u on u.id = p.author_user_id
    where p.business_id = b and p.status = 'published' and p.deleted_at is null and (p.published_at at time zone 'America/Chicago')::date between f and t
  union all
  select (c.created_at at time zone 'America/Chicago')::date, 'comment_written', u.display_name::text, left(c.body, 80)
    from comments c join users u on u.id = c.author_user_id
    where c.author_user_id in (select user_id from team) and c.status = 'published' and (c.created_at at time zone 'America/Chicago')::date between f and t
  union all
  select (x.created_at at time zone 'America/Chicago')::date, 'discussion_started', u.display_name::text, x.title::text
    from discussions x join users u on u.id = x.author_user_id
    where x.author_user_id in (select user_id from team) and x.removed_at is null and (x.created_at at time zone 'America/Chicago')::date between f and t
  union all
  select (y.created_at at time zone 'America/Chicago')::date, 'discussion_reply', u.display_name::text, x.title::text
    from discussion_replies y join discussions x on x.id = y.discussion_id join users u on u.id = y.author_user_id
    where y.author_user_id in (select user_id from team) and (y.created_at at time zone 'America/Chicago')::date between f and t
  union all
  select (r.created_at at time zone 'America/Chicago')::date, 'event_signup', u.display_name::text, e.title::text
    from event_registrations r join events e on e.id = r.event_id join users u on u.id = r.user_id
    where r.user_id in (select user_id from team) and r.status = 'confirmed' and (r.created_at at time zone 'America/Chicago')::date between f and t
  union all
  select (i.created_at at time zone 'America/Chicago')::date, 'intro_requested', u.display_name::text, tb.display_name::text
    from intro_requests i join users u on u.id = i.requester_user_id join businesses tb on tb.id = i.target_business_id
    where i.business_id = b and (i.created_at at time zone 'America/Chicago')::date between f and t
  union all
  select (l.created_at at time zone 'America/Chicago')::date, 'lesson_completed', u.display_name::text, coalesce(cl.title, 'Lesson')::text
    from point_ledger l join users u on u.id = l.user_id left join course_lessons cl on cl.id::text = l.source_id
    where l.user_id in (select user_id from team) and l.event_key = 'lesson_completed' and (l.created_at at time zone 'America/Chicago')::date between f and t;
end $$;
revoke all on function app.membership_activity(uuid, date, date) from public;
select app.grant_runtime();
