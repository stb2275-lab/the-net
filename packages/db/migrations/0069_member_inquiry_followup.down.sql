drop trigger if exists member_inquiry_followup_update on listing_inquiries;
drop trigger if exists member_inquiry_followup_insert on listing_inquiries;
drop function if exists app.member_inquiry_followup();
drop index if exists listing_inquiries_request_retry;
alter table listing_inquiries drop column if exists request_day, drop column if exists request_digest;
