delete from notification_event_defaults where event_key = 'room.task';
alter table collab_room_history drop constraint collab_room_history_action_check;
alter table collab_room_history add constraint collab_room_history_action_check check (action in ('milestone_added','milestone_reached','milestone_reopened',
  'meeting_scheduled','meeting_going','meeting_not_going','meeting_canceled')) not valid;
drop table collab_room_tasks;
