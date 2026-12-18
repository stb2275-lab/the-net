drop trigger if exists event_attendance_crm on event_registrations;
drop function if exists app.attendance_crm();
select app.grant_runtime();
