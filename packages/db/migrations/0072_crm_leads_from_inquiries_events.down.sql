drop trigger if exists event_registration_lead on event_registrations;
drop trigger if exists member_inquiry_lead on listing_inquiries;
drop function if exists app.registration_lead();
drop function if exists app.inquiry_lead();
drop function if exists app.crm_lead(uuid, uuid, uuid, text, citext, text, text);
