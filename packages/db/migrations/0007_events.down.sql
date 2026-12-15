drop function if exists app.promote_waitlist(uuid);
drop function if exists app.attendee_email(uuid);
drop function if exists app.event_waitlist_count(uuid);
drop function if exists app.ticket_seats_used(uuid);
drop function if exists app.event_seats_used(uuid);
alter table posts drop constraint if exists posts_event_fk;
drop table if exists calendar_event_links, calendar_connections, event_media, event_survey_responses, event_surveys, event_registrations, ticket_types, events cascade;
drop function if exists app.event_owner(uuid);
