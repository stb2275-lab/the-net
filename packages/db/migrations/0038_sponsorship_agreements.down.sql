drop function if exists app.sponsor_office();
drop policy if exists sa_sign on sponsor_applications;
drop table if exists sponsor_documents cascade;
drop function if exists app.sponsor_doc_visible(sponsor_documents);
delete from notification_event_defaults where event_key in ('sponsor.agreement','sponsor.signed','sponsor.documents');
update sponsor_applications set status = 'pending' where status in ('agreement_sent','signed');
alter table sponsor_applications drop constraint sponsor_applications_status_check;
alter table sponsor_applications add constraint sponsor_applications_status_check check (status in ('pending','approved','declined','ended'));
alter table sponsor_applications drop column agreement_sent_at, drop column signed_at, drop column signed_by, drop column signed_name, drop column signed_title,
  drop column signed_ip, drop column signed_agreement_sha256, drop column docs_released_at;
