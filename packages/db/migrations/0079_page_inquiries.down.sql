delete from notification_event_defaults where event_key = 'page.inquiry';
drop function if exists app.capture_page_inquiry(uuid, uuid, text, text, text, text, boolean);
drop table if exists page_inquiries;
