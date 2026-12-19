drop function if exists app.network_event_default_ticket(uuid);
drop function if exists app.event_is_network(uuid);
drop function if exists app.event_cohosts(uuid);
drop trigger if exists member_event_no_tickets on ticket_types;
drop trigger if exists member_event_no_registration on event_registrations;
drop function if exists app.member_event_no_registration();
drop trigger if exists network_event_guard on events;
drop function if exists app.network_event_guard();
alter table events drop column if exists network_event;
