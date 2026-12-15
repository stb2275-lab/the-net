-- Refuses when CRM, referral or Bring Three records exist, so business data is never discarded by a rollback.
do $$ begin
  if exists (select 1 from crm_contacts) or exists (select 1 from referrals) or exists (select 1 from bring_three_invites) or exists (select 1 from crm_companies)
  then raise exception 'refusing to roll back: CRM or referral records exist'; end if;
end $$;
delete from notification_event_defaults where event_key in ('referral.received','referral.stage','bring_three.progress','crm.task_assigned');
alter table crm_opportunities drop constraint crm_opps_referral_fk;
drop table bring_three_events, bring_three_invites, referral_events, referrals, link_clicks, tracked_links, crm_campaigns, crm_tasks, crm_activities,
  crm_opportunities, crm_pipelines, crm_contact_merges, crm_contacts, crm_companies;
drop sequence referral_no_seq;
drop function if exists app.referral_party(uuid);
drop function if exists app.biz_leads(uuid);
drop function if exists app.crm_write(uuid, uuid);
drop function if exists app.crm_read(uuid, uuid);
alter table business_members drop constraint business_members_role_check;
alter table business_members add constraint business_members_role_check check (role in ('owner','manager','sales_rep','assistant'));
