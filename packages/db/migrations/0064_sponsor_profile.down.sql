drop function if exists app.sponsor_offer_count(uuid);
drop function if exists app.sponsor_contact(uuid);
drop index if exists events_sponsor_biz;
alter table events drop column if exists sponsor_business_ids;
