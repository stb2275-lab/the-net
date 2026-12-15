-- Rollback refuses rather than delete records that only this migration's schema can hold.
do $$ begin
  if exists (select 1 from crm_activities where kind in ('workflow','form','reply')) then
    raise exception 'rollback refused: workflow, form or reply activities exist; export them first';
  end if;
  if exists (select 1 from outbound_messages where crm_contact_id is not null or business_id is not null) then
    raise exception 'rollback refused: CRM messages exist in the outbox; export them first';
  end if;
  if exists (select 1 from crm_workflows) or exists (select 1 from crm_form_submissions) then
    raise exception 'rollback refused: workflows or form submissions exist; export them first';
  end if;
end $$;
delete from platform_controls where key = 'workflows.paused';
delete from notification_event_defaults where event_key = 'crm.workflow_notice';
update admin_roles set permissions = array_remove(permissions, 'platform.integrations.approve');
drop function if exists app.wf_emit(uuid, text, uuid, uuid, jsonb, text);
drop function if exists app.outbox_put_crm(uuid, uuid, text, text, text, text, text, text, text);
alter table outbound_messages drop constraint outbound_messages_check;
alter table outbound_messages add constraint outbound_messages_check check (not is_marketing or consent_record_id is not null);
alter table outbound_messages drop column if exists crm_contact_id, drop column if exists business_id;
drop table if exists crm_webhook_deliveries, crm_webhook_destinations, crm_inbound_hooks, crm_workflow_drip, crm_workflow_logs,
  crm_workflow_enrollments, crm_workflow_events, crm_workflow_versions, crm_workflows, crm_form_submissions, crm_forms,
  crm_custom_values, crm_settings, crm_contact_followers;
drop function if exists app.whd_guard();
drop function if exists app.wf_logs_append_only();
drop function if exists app.wf_versions_immutable();
alter table crm_activities drop column if exists updated_at;
alter table crm_activities drop constraint crm_activities_kind_check;
alter table crm_activities add constraint crm_activities_kind_check check (kind in ('note','call','meeting','email','sms','social','event','referral','quote','file','stage_change','assignment','import','merge'));
alter table crm_opportunities drop column if exists stage_changed_at;
alter table crm_tasks drop column if exists reminded_at;
alter table crm_contacts drop column if exists time_zone, drop column if exists engagement_score, drop column if exists birth_date;
