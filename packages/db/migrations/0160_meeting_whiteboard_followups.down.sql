drop trigger meeting_task_sync on crm_tasks;
drop function app.meeting_task_sync();
drop function app.meeting_contribute(uuid,text,text,uuid);
drop function app.meeting_contribution_board(uuid);
drop trigger wn_meeting_task_guard on whiteboard_notes;
drop function app.meeting_task_guard();
drop trigger wb_meeting_guard on whiteboards;
drop function app.meeting_board_guard();
drop policy wn_scope on whiteboard_notes;
create or replace function app.board_ok(b uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists (select 1 from whiteboards w where w.id = b and ((w.business_id is not null and app.in_biz(w.business_id)) or (w.room_id is not null and app.room_member(w.room_id))))
$$;
drop index whiteboard_contribution_key;
alter table whiteboard_notes drop column contribution_key,drop column followup_task_id;
update whiteboard_notes set lane='ideas' where lane in ('offers','needs');
alter table whiteboard_notes drop constraint whiteboard_notes_lane_check;
alter table whiteboard_notes add constraint whiteboard_notes_lane_check check(lane in ('ideas','doing','done','questions','decisions'));
alter table whiteboards drop column event_id;
delete from notification_event_defaults where event_key='whiteboard.followup';
drop function app.launch_member(uuid);
drop function app.event_invite_host(uuid);
select app.grant_runtime();
