drop function if exists app.course_teacher(uuid);
drop trigger if exists course_instructor_guard on courses;
drop function if exists app.course_instructor_guard();
alter table courses drop constraint if exists courses_who;
alter table courses drop column if exists live_event_id, drop column if exists office_note, drop column if exists attested_at,
  drop column if exists instructor_profile_id, drop column if exists presented_by;
alter table courses drop constraint courses_category_check;
alter table courses add constraint courses_category_check check (category in ('starting','funding','credit','govcon','grants','sales_marketing','ai','social',
  'real_estate','construction','leadership','compliance','accounting','operations'));
drop table if exists instructor_credentials;
drop table if exists instructor_profiles;
drop function if exists app.instructor_credential_guard();
drop function if exists app.instructor_profile_guard();
