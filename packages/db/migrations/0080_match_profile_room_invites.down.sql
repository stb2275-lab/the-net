delete from notification_event_defaults where event_key = 'room.invite';
drop function if exists app.room_invite_answer(uuid, boolean);
drop function if exists app.room_invite(uuid, uuid, uuid, text);
drop table if exists collab_room_invites;
alter table businesses drop column if exists availability_status;
