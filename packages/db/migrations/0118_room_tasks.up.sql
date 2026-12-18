-- RR-141 (C21-0211): task assignments inside a collaboration room. Anyone in the room adds a task and assigns it to a person in the room;
-- the person assigned, the person who added it or the room host marks it done or reopens it; the person who added it or the host can
-- reassign it. Only people in the room see the tasks, and every change goes to the room history.
create table collab_room_tasks (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references collab_rooms(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 160),
  assigned_to uuid not null references users(id),
  due_on date,
  done_at timestamptz,
  done_by uuid references users(id),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  check ((done_at is null) = (done_by is null))
);
create index collab_room_tasks_room on collab_room_tasks(room_id, created_at);

alter table collab_room_tasks enable row level security;
create policy crtk_r on collab_room_tasks for select using (app.room_member(room_id));
create policy crtk_i on collab_room_tasks for insert with check (created_by = app.uid() and app.room_member(room_id)
  and exists (select 1 from collab_room_members m where m.room_id = collab_room_tasks.room_id and m.user_id = assigned_to));
create policy crtk_u on collab_room_tasks for update using (app.room_member(room_id) and (assigned_to = app.uid() or created_by = app.uid() or app.room_host(room_id)))
  with check (app.room_member(room_id) and exists (select 1 from collab_room_members m where m.room_id = collab_room_tasks.room_id and m.user_id = assigned_to));

alter table collab_room_history drop constraint collab_room_history_action_check;
alter table collab_room_history add constraint collab_room_history_action_check check (action in ('milestone_added','milestone_reached','milestone_reopened',
  'meeting_scheduled','meeting_going','meeting_not_going','meeting_canceled','task_added','task_done','task_reopened','task_reassigned'));

insert into notification_event_defaults values ('room.task', 'immediate', 'off', 'off', 'off') on conflict do nothing;

select app.grant_runtime();
