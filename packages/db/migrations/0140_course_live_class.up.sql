-- RR-179: an instructor links or unlinks a live class (a THE NET event) on their own course at any stage, including after the course is
-- published. Row rule co_u lets an instructor change only draft, pending or archived courses, so this one field goes through a checked function.
create or replace function app.course_set_live(c uuid, e uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.course_editor(c) then raise exception 'not_course_editor' using errcode = '42501'; end if;
  if e is not null and not exists (select 1 from events where id = e and status in ('published','pending_approval','draft') and ends_at > now()) then
    raise exception 'event_not_open' using errcode = '22023'; end if;
  update courses set live_event_id = e where id = c;
end $$;
revoke all on function app.course_set_live(uuid, uuid) from public;
select app.grant_runtime();
