-- RR-130 (C21-0214, C21-0215; matching member app R-131): milestones and meetings inside a collaboration room. Only people in the room
-- read or add them; every change is written to the room history, which nobody can edit or remove.
create or replace function app.room_host(r uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from collab_room_members where room_id = r and user_id = app.uid() and role = 'host') $$;

create table collab_room_milestones (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references collab_rooms(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 160),
  target_on date not null,
  reached_at timestamptz,
  reached_by uuid references users(id),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  check ((reached_at is null) = (reached_by is null))
);
create index collab_room_milestones_room on collab_room_milestones(room_id, target_on);

create table collab_room_meetings (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references collab_rooms(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 160),
  starts_at timestamptz not null,
  duration_min int not null check (duration_min between 15 and 480),
  place text check (place is null or char_length(place) between 2 and 300),
  video_url text check (video_url is null or (video_url ~ '^https://' and char_length(video_url) <= 500)),
  agenda text check (agenda is null or char_length(agenda) <= 2000),
  status text not null default 'scheduled' check (status in ('scheduled','canceled')),
  created_by uuid not null references users(id),
  canceled_by uuid references users(id),
  canceled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (place is not null or video_url is not null)
);
create index collab_room_meetings_room on collab_room_meetings(room_id, starts_at);

create table collab_room_meeting_rsvps (
  meeting_id uuid not null references collab_room_meetings(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  going boolean not null,
  answered_at timestamptz not null default now(),
  primary key (meeting_id, user_id)
);

create table collab_room_history (
  id bigint generated always as identity primary key,
  room_id uuid not null references collab_rooms(id) on delete cascade,
  user_id uuid not null references users(id),
  action text not null check (action in ('milestone_added','milestone_reached','milestone_reopened','meeting_scheduled','meeting_going','meeting_not_going','meeting_canceled')),
  detail text not null check (char_length(detail) <= 400),
  created_at timestamptz not null default now()
);
create index collab_room_history_room on collab_room_history(room_id, created_at desc);

alter table collab_room_milestones enable row level security;
alter table collab_room_meetings enable row level security;
alter table collab_room_meeting_rsvps enable row level security;
alter table collab_room_history enable row level security;
create policy crms_r on collab_room_milestones for select using (app.room_member(room_id));
create policy crms_i on collab_room_milestones for insert with check (created_by = app.uid() and app.room_member(room_id));
create policy crms_u on collab_room_milestones for update using (app.room_member(room_id)) with check (app.room_member(room_id));
create policy crmt_r on collab_room_meetings for select using (app.room_member(room_id));
create policy crmt_i on collab_room_meetings for insert with check (created_by = app.uid() and app.room_member(room_id) and status = 'scheduled');
create policy crmt_u on collab_room_meetings for update using (app.room_member(room_id) and (created_by = app.uid() or app.room_host(room_id)));
create policy crmr_r on collab_room_meeting_rsvps for select using (exists (select 1 from collab_room_meetings m where m.id = meeting_id and app.room_member(m.room_id)));
create policy crmr_w on collab_room_meeting_rsvps for all using (user_id = app.uid())
  with check (user_id = app.uid() and exists (select 1 from collab_room_meetings m where m.id = meeting_id and m.status = 'scheduled' and app.room_member(m.room_id)));
create policy crh_r on collab_room_history for select using (app.room_member(room_id));
create policy crh_i on collab_room_history for insert with check (user_id = app.uid() and app.room_member(room_id));

select app.grant_runtime();
