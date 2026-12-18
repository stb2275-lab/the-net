-- RR-144 (C21-0212): shared documents inside a collaboration room. Anyone in the room adds a document (the grant vault file checks:
-- allowed type, 5 MB, signature, no executables, SHA-256); only people in the room see or download them; the person who added a
-- document or the room host removes it. Up to 50 documents per room. Adding and removing go to the room history.
create table collab_room_documents (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references collab_rooms(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  filename text not null check (char_length(filename) between 3 and 200),
  content_type text not null,
  bytes bytea not null,
  size_bytes int not null check (size_bytes between 1 and 5242880),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  scanned boolean not null default false,
  uploaded_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create index collab_room_documents_room on collab_room_documents(room_id, created_at desc);
alter table collab_room_documents enable row level security;
create policy crd_r on collab_room_documents for select using (app.room_member(room_id));
create policy crd_i on collab_room_documents for insert with check (uploaded_by = app.uid() and app.room_member(room_id));
create policy crd_d on collab_room_documents for delete using (app.room_member(room_id) and (uploaded_by = app.uid() or app.room_host(room_id)));

alter table collab_room_history drop constraint collab_room_history_action_check;
alter table collab_room_history add constraint collab_room_history_action_check check (action in ('milestone_added','milestone_reached','milestone_reopened',
  'meeting_scheduled','meeting_going','meeting_not_going','meeting_canceled','task_added','task_done','task_reopened','task_reassigned','document_added','document_removed'));

select app.grant_runtime();
