drop table crm_inbox_notes;
drop table crm_inbox_threads;
drop function app.freeze_crm_inbox_link();
drop function app.crm_inbox_can_link(uuid,uuid,uuid);
drop function app.crm_inbox_contact_access(uuid,uuid,boolean);
