drop table spotlight_crm_sources;
drop trigger crm_manual_member_link_normalize on crm_contacts;
drop function app.normalize_manual_member_link();
alter table crm_contacts drop constraint crm_manual_member_link_valid, drop column manual_member_link;
select app.grant_runtime();
