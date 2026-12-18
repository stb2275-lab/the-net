drop trigger registration_consent_guard on event_registrations;
drop function app.registration_consent_guard();
delete from notification_event_defaults where event_key = 'event.followup';
drop table event_followups;
select app.grant_runtime();
