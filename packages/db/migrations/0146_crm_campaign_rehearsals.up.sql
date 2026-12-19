-- V30 0051 port (Steven 19 Dec 2026: V30 is the governing spec). A member business previews and records an email or text campaign as a rehearsal:
-- the consented audience is checked and each message is held permanently. Nothing in this migration can ever be delivered.
create table crm_campaign_rehearsals (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references businesses(id) on delete cascade,
 campaign_id uuid references crm_campaigns(id) on delete set null,
 created_by uuid not null references users(id),
 name text not null check(length(name) between 1 and 120),
 channel text not null check(channel in ('email','sms')),
 locale text not null check(locale in ('en','es')),
 subject text check(length(subject)<=160),
 body text not null check(length(body) between 1 and 10000),
 segment jsonb not null,
 matched_count int not null check(matched_count between 0 and 250),
 eligible_count int not null check(eligible_count between 0 and matched_count),
 audience_digest text not null,
 exclusions jsonb not null default '{}',
 status text not null default 'preview' check(status in ('preview','recorded','cancelled')),
 created_at timestamptz not null default now(),
 recorded_at timestamptz,
 cancelled_at timestamptz,
 check((status='recorded')=(recorded_at is not null)),
 check((status='cancelled')=(cancelled_at is not null))
);
create index crm_rehearsal_history on crm_campaign_rehearsals(business_id,created_at desc);
create table crm_campaign_rehearsal_contacts (
 rehearsal_id uuid not null references crm_campaign_rehearsals(id) on delete cascade,
 contact_id uuid not null references crm_contacts(id),
 destination_digest text not null,
 planned_at timestamptz not null,
 outbound_id uuid references outbound_messages(id) on delete set null,
 primary key(rehearsal_id,contact_id),
 unique(rehearsal_id,destination_digest)
);
alter table crm_campaign_rehearsals enable row level security;
alter table crm_campaign_rehearsal_contacts enable row level security;
create policy cr_rehearsal_manager on crm_campaign_rehearsals for all
 using(coalesce(app.biz_manage(business_id),false) and app.biz_in_assoc(business_id))
 with check(coalesce(app.biz_manage(business_id),false) and app.biz_in_assoc(business_id) and
 (campaign_id is null or exists(select 1 from crm_campaigns c where c.id=campaign_id and c.business_id=crm_campaign_rehearsals.business_id)));
create policy cr_rehearsal_contacts_manager on crm_campaign_rehearsal_contacts for all
 using(exists(select 1 from crm_campaign_rehearsals r where r.id=rehearsal_id))
 with check(exists(select 1 from crm_campaign_rehearsals r join crm_contacts c on c.business_id=r.business_id
 where r.id=rehearsal_id and c.id=contact_id));
-- Never deliver from this function, including when production mode is configured.
create function app.crm_rehearsal_hold(rid uuid,cid uuid,addr text,subj text,msg text,planned timestamptz)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare b crm_campaign_rehearsals%rowtype; c crm_contacts%rowtype; result uuid;
begin
 select * into b from crm_campaign_rehearsals where id=rid;
 if b.id is null or b.status<>'preview' or not coalesce(app.biz_manage(b.business_id),false)
 or not coalesce(app.biz_in_assoc(b.business_id),false) or not exists(select 1 from crm_campaign_rehearsal_contacts p
 where p.rehearsal_id=rid and p.contact_id=cid and p.destination_digest=encode(digest(lower(addr),'sha256'),'hex')) then
 raise exception 'not_allowed' using errcode='42501'; end if;
 select * into c from crm_contacts where id=cid and business_id=b.business_id;
 if c.id is null or c.archived_at is not null or c.merged_into is not null or c.do_not_contact or
 not coalesce(case b.channel when 'email' then c.email_ok and lower(c.email::text)=lower(addr)
 when 'sms' then c.sms_ok and c.phone=addr else false end,false) or app.is_suppressed(addr,b.channel) then
 raise exception 'permission_changed' using errcode='42501'; end if;
 if not app.biz_listed(b.business_id) or app.control('communications.paused') then
 raise exception 'communications_unavailable' using errcode='42501'; end if;
 insert into outbound_messages(business_id,crm_contact_id,channel,to_address,template_key,locale,subject,body_text,is_marketing,dedupe_key,status,hold_reason,next_attempt_at)
 values(b.business_id,cid,b.channel,lower(addr),'crm_campaign_rehearsal',b.locale,subj,msg,true,'crm-rehearsal:'||rid||':'||cid,'held','rehearsal_only',planned)
 on conflict(dedupe_key) do nothing returning id into result;
 if result is null then select id into result from outbound_messages where dedupe_key='crm-rehearsal:'||rid||':'||cid and business_id=b.business_id and crm_contact_id=cid and status='held' and hold_reason='rehearsal_only'; end if;
 if result is null then raise exception 'rehearsal_conflict'; end if;
 return result;
end $$;
revoke all on function app.crm_rehearsal_hold(uuid,uuid,text,text,text,timestamptz) from public;
select app.grant_runtime();
-- A future provider worker must not be able to promote a rehearsal by bulk updating held rows.
alter table outbound_messages add constraint crm_rehearsal_never_deliver check(
 (template_key<>'crm_campaign_rehearsal' and dedupe_key not like 'crm-rehearsal:%') or
 (template_key='crm_campaign_rehearsal' and dedupe_key like 'crm-rehearsal:%' and status='held' and (hold_reason is not distinct from 'rehearsal_only')
  and provider is null and provider_message_id is null and sent_at is null and delivered_at is null and attempts=0)
);
create function app.prevent_rehearsal_promotion() returns trigger language plpgsql as $$
begin
 if old.template_key='crm_campaign_rehearsal' and (new.template_key is distinct from old.template_key or new.dedupe_key is distinct from old.dedupe_key) then
 raise exception 'Rehearsal cannot be converted into a deliverable message'; end if;
 return new;
end $$;
create trigger crm_rehearsal_immutable_kind before update on outbound_messages for each row execute function app.prevent_rehearsal_promotion();

-- Harden the existing workflow outbox helper. It is used by the internal worker; runtime calls
-- must still be scoped to the business and cannot substitute another address.
create or replace function app.outbox_put_crm(b uuid,c uuid,ch text,addr text,tpl text,loc text,subj text,body text,dk text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if session_user<>current_user and not (coalesce(app.biz_in_assoc(b),false) and coalesce(app.in_biz(b),false)) then
 raise exception 'not_allowed' using errcode='42501'; end if;
 insert into outbound_messages(business_id,crm_contact_id,channel,to_address,template_key,locale,subject,body_text,is_marketing,dedupe_key,status)
 select b,c,ch,lower(addr),tpl,loc,subj,body,true,dk,case when app.is_suppressed(addr,ch) then 'suppressed' else 'queued' end
 where exists(select 1 from crm_contacts x where x.id=c and x.business_id=b and x.archived_at is null and x.merged_into is null and not x.do_not_contact
 and case ch when 'email' then x.email_ok and lower(x.email::text)=lower(addr) when 'sms' then x.sms_ok and x.phone=addr else false end)
 on conflict(dedupe_key) do nothing;
end $$;
select app.grant_runtime();
