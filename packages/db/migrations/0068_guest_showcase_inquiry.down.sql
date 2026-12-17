delete from notification_event_defaults where event_key = 'listing.guest_inquiry';
drop function if exists app.capture_guest_showcase_inquiry(uuid, text, text, text, boolean);
drop table if exists showcase_guest_inquiries;
