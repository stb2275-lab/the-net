drop function if exists app.capture_sponsor_inquiry(uuid, uuid, text, text, text, boolean);
delete from page_inquiries where page = 'sponsor';
alter table page_inquiries drop column if exists ad_id;
alter table page_inquiries drop constraint page_inquiries_page_check;
alter table page_inquiries add constraint page_inquiries_page_check check (page in ('profile', 'spotlight'));
