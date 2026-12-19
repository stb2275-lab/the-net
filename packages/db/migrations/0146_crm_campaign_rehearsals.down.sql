drop trigger if exists crm_rehearsal_immutable_kind on outbound_messages;
drop function if exists app.prevent_rehearsal_promotion();
alter table outbound_messages drop constraint if exists crm_rehearsal_never_deliver;
drop function if exists app.crm_rehearsal_hold(uuid,uuid,text,text,text,timestamptz);
drop table if exists crm_campaign_rehearsal_contacts;
drop table if exists crm_campaign_rehearsals;
create or replace function app.outbox_put_crm(b uuid, c uuid, ch text, addr text, tpl text, loc text, subj text, body text, dk text)
returns void language sql security definer set search_path = public as $$
  insert into outbound_messages(business_id, crm_contact_id, channel, to_address, template_key, locale, subject, body_text, is_marketing, dedupe_key, status)
  select b, c, ch, lower(addr), tpl, loc, subj, body, true, dk, case when app.is_suppressed(addr, ch) then 'suppressed' else 'queued' end
  where exists (select 1 from crm_contacts x where x.id = c and x.business_id = b and not x.do_not_contact and (case ch when 'email' then x.email_ok when 'sms' then x.sms_ok else false end))
  on conflict (dedupe_key) do nothing $$;
select app.grant_runtime();
