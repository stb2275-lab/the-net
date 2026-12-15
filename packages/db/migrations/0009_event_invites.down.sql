drop function if exists app.invite_audience(uuid, text, int, text, uuid[]);
drop table if exists event_invite_sends, event_invites;
delete from notification_event_defaults where event_key = 'event.invite';
