drop table office_crm_tasks;
drop table office_crm_notes;
drop function app.office_crm_task_identity();
drop function app.office_crm_subject(uuid);
drop function app.office_crm_records(uuid);
select app.grant_runtime();
