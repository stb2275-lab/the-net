alter table collab_room_history drop constraint collab_room_history_action_check;
alter table collab_room_history add constraint collab_room_history_action_check check (action in ('milestone_added','milestone_reached','milestone_reopened',
  'meeting_scheduled','meeting_going','meeting_not_going','meeting_canceled','task_added','task_done','task_reopened','task_reassigned')) not valid;
drop table collab_room_documents;
