drop function app.change_member_connection(uuid,uuid,int,text,text,text,timestamptz);
drop function app.member_connection_view(uuid,uuid);
drop function app.create_member_connection(uuid,uuid,text,text,timestamptz);
drop table member_connections;
delete from notification_event_defaults where event_key='member.connection';
select app.grant_runtime();
