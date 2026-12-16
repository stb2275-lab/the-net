drop table if exists admin_message_replies;
drop table if exists admin_message_recipients;
drop table if exists admin_messages;
drop function if exists app.admin_message_recipient(uuid);
delete from notification_event_defaults where event_key in ('admin.message', 'admin.message.reply');
update admin_roles set permissions = array_remove(permissions, 'members.message');
