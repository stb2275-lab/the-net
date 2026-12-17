drop table if exists leader_mail_archive, leader_mail_recipients, leader_mail_messages, leader_mail_threads, leadership_members;
drop function if exists app.leader_names(uuid[]);
drop function if exists app.leader_thread_creator(uuid);
drop function if exists app.leader_mail_party(uuid);
drop function if exists app.leader_directory();
drop function if exists app.is_leader(uuid);
delete from notification_event_defaults where event_key = 'leader.mail';
update admin_roles set permissions = array_remove(permissions, 'leadership.manage');
