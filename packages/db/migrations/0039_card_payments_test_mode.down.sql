drop function if exists app.close_checkouts(text, uuid);
delete from notification_event_defaults where event_key = 'payment.received';
drop table if exists stripe_events;
drop table if exists payments;
