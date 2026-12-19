import type {Db} from '../../db.js';
import type {Config} from '../../config.js';
import {createHash} from 'node:crypto';

/** Durable digest queue. No external provider is called. Only the number of eligible updates and a
 * sign-in link appear in the digest. Never include private message text or data belonging to another user. */
export async function queueNotificationDigests(db:Db,cfg:Config){
 return db.system(async t=>{
  if(!(await t.query("select pg_try_advisory_xact_lock(hashtextextended('notification-digests',0)) ok")).rows[0].ok)return 0;
  if((await t.query("select app.control('communications.paused') paused")).rows[0].paused)return 0;
  const rows=(await t.query(`with eligible as (
    select n.id,n.user_id,u.email,u.phone_e164,u.phone_verified_at,u.locale,ch.channel,
     app.pref(u.id,n.event_key,ch.channel) mode,
     (now() at time zone tz.name)::date period,
     coalesce(ns.digest_hour,8) as d_hour,coalesce(ns.weekly_digest_dow,1) as d_dow
    from notifications n join users u on u.id=n.user_id
    join pg_timezone_names tz on tz.name=u.time_zone
    left join notification_settings ns on ns.user_id=u.id
    cross join (values ('email'),('sms'),('push')) ch(channel)
    where u.status='active' and n.read_at is null and n.created_at>=now()-interval '8 days'
    and n.created_at<(((now() at time zone tz.name)::date+make_interval(hours=>coalesce(ns.digest_hour,8))) at time zone tz.name)
    and extract(hour from now() at time zone tz.name)>=coalesce(ns.digest_hour,8)
    and not exists(select 1 from notification_digest_items i where i.notification_id=n.id and i.channel=ch.channel)
    and (ns.quiet_start is null or ns.quiet_end is null or ns.quiet_start=ns.quiet_end or not(
       case when ns.quiet_start<ns.quiet_end then (now() at time zone tz.name)::time>=ns.quiet_start and (now() at time zone tz.name)::time<ns.quiet_end
       else (now() at time zone tz.name)::time>=ns.quiet_start or (now() at time zone tz.name)::time<ns.quiet_end end))
    and (ch.channel<>'sms' or (u.phone_verified_at is not null and u.phone_e164 is not null and app.has_consent(u.id,'sms') is not null
       and extract(hour from now() at time zone tz.name)>=8 and extract(hour from now() at time zone tz.name)<21))
    and (ch.channel<>'email' or (u.email_verified_at is not null and not app.is_suppressed(u.email,'email')))
    and (ch.channel<>'sms' or not app.is_suppressed(u.phone_e164,'sms'))
    and (ch.channel<>'push' or exists(select 1 from push_devices d where d.user_id=u.id and d.revoked_at is null))
   ), digest_groups as (
    select user_id,email,phone_e164,locale,channel,mode,period,array_agg(id order by id) ids
    from eligible where mode='daily' or (mode='weekly' and extract(dow from period)=d_dow)
    group by user_id,email,phone_e164,locale,channel,mode,period
   ) select *,period::text period_key from digest_groups order by period,user_id,channel,mode limit 100`)).rows;
  let queued=0;
  for(const g of rows){
   const ids=g.ids as string[]; if(!ids.length)continue;
   const hash=createHash('sha256').update(ids.join(',')).digest('hex').slice(0,24);
   const key='digest:'+g.user_id+':'+g.channel+':'+g.mode+':'+g.period_key+':'+hash;
   const count=ids.length, spanish=g.locale==='es';
   const title=spanish?'Resumen de THE NET':'THE NET digest';
   const link=new URL('/portal/notifications',cfg.PUBLIC_WEB_URL).toString();
   const body=spanish?`Tienes ${count} ${count===1?'actualización':'actualizaciones'} sin leer. Inicia sesión para ${count===1?'verla':'verlas'}: ${link}`:`You have ${count} unread ${count===1?'update':'updates'}. Sign in to see ${count===1?'it':'them'}: ${link}`;
   let targets:string[]=[];
   if(g.channel==='email')targets=[g.email];
   else if(g.channel==='sms')targets=[g.phone_e164];
   else targets=(await t.query('select expo_push_token from push_devices where user_id=$1 and revoked_at is null',[g.user_id])).rows.map(x=>x.expo_push_token);
   if(!targets.length)continue;
   const consent=g.channel==='sms'?(await t.query("select app.has_consent($1,'sms') id",[g.user_id])).rows[0].id:null;
   if(g.channel==='sms'&&!consent)continue;
   for(const addr of targets){
    const dk=key+':'+createHash('sha256').update(addr).digest('hex').slice(0,20);
    const sent=await t.query(`insert into outbound_messages(user_id,channel,to_address,template_key,locale,subject,body_text,consent_record_id,dedupe_key)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict(dedupe_key) do nothing returning id`,
      [g.user_id,g.channel,addr,'notification_digest_'+g.mode,g.locale,title,body,consent,dk]);
    queued+=sent.rowCount??0;
   }
   await t.query(`insert into notification_digest_items(notification_id,channel,mode,period_key)
     select id,$2,$3,$4::date from unnest($1::uuid[]) as x(id) on conflict do nothing`,[ids,g.channel,g.mode,g.period_key]);
  }
  return queued;
 });
}

/** Non-delivery rehearsal: classify queued and held records using current recipient identity, current
 * consent, current suppression, membership, pause switches, quiet hours and destination. No network
 * calls and no writes to status, attempts, provider IDs, sent_at or delivered_at. These assessments expire
 * after five minutes; a future provider adapter MUST independently repeat the guards at send time. */
export async function evaluateOutboundReadiness(db:Db){
 return db.system(async t=>{
  const result=await t.query(`with candidates as (
   select m.*,c.id cid,c.business_id contact_business,c.archived_at,c.merged_into,c.do_not_contact,c.email_ok,c.sms_ok,c.email contact_email,c.phone contact_phone,c.time_zone contact_zone,
    b.status business_status,ms.status membership_status,cs.sender_name,cs.mailing_address,coalesce(cs.sms_start_hour,8) start_hour,coalesce(cs.sms_end_hour,21) end_hour,
    u.status user_status,u.email user_email,u.email_verified_at,u.phone_e164 user_phone,u.phone_verified_at,u.time_zone user_zone,ns.quiet_start,ns.quiet_end,
    now() at time zone coalesce(tz.name,'UTC') local_now,tz.name known_zone,coalesce(app.control('communications.paused'),false) paused,
    case when m.channel in ('email','sms') then app.is_suppressed(m.to_address,m.channel) else false end suppressed
   from outbound_messages m
   left join outbound_readiness r on r.message_id=m.id
   left join crm_contacts c on c.id=m.crm_contact_id
   left join businesses b on b.id=m.business_id
   left join memberships ms on ms.business_id=b.id
   left join crm_settings cs on cs.business_id=b.id
   left join users u on u.id=m.user_id
   left join notification_settings ns on ns.user_id=u.id
   left join pg_timezone_names tz on tz.name=case when m.crm_contact_id is not null then c.time_zone else u.time_zone end
   where m.status in ('queued','held','suppressed') and (r.message_id is null or r.next_check_at<=now())
   order by r.checked_at nulls first,m.created_at,m.id limit 250 for update of m skip locked
  ), reasons as (
   select x.id,case
    when x.status='suppressed' or x.suppressed then 'address_suppressed'
    when x.paused then 'communications_paused'
    when x.status='held' then 'explicit_hold'
    when x.next_attempt_at>now() then 'not_due'
    when x.crm_contact_id is not null and (x.cid is null or x.contact_business is distinct from x.business_id or x.archived_at is not null or x.merged_into is not null) then 'contact_inactive'
    when x.business_id is not null and (x.business_status is distinct from 'active' or coalesce(x.membership_status,'') not in ('active','past_due','grace')) then 'business_not_in_standing'
    when x.crm_contact_id is not null and (x.do_not_contact or (x.channel='email' and not x.email_ok) or (x.channel='sms' and not x.sms_ok)) then 'contact_permission_withdrawn'
    when x.crm_contact_id is not null and x.channel='email' and (x.contact_email is null or lower(x.contact_email::text)<>lower(x.to_address)) then 'destination_changed'
    when x.crm_contact_id is not null and x.channel='sms' and (x.contact_phone is null or regexp_replace(x.contact_phone,'[^0-9+]','','g')<>regexp_replace(x.to_address,'[^0-9+]','','g')) then 'destination_changed'
    when x.crm_contact_id is not null and x.channel='email' and (nullif(trim(x.sender_name),'') is null or nullif(trim(x.mailing_address),'') is null) then 'sender_identity_missing'
    when x.user_id is not null and x.user_status is distinct from 'active' then 'recipient_inactive'
    when x.user_id is not null and x.channel='email' and lower(x.user_email::text) is distinct from lower(x.to_address) then 'destination_changed'
    when x.user_id is not null and x.channel='sms' and (x.user_phone is distinct from x.to_address or x.phone_verified_at is null or app.has_consent(x.user_id,'sms') is null) then 'verified_sms_consent_required'
    when x.user_id is not null and x.channel='email' and x.template_key like 'notification_digest_%' and x.email_verified_at is null then 'verified_email_required'
    when x.channel='push' and (x.user_id is null or not exists(select 1 from push_devices d where d.user_id=x.user_id and d.expo_push_token=x.to_address and d.revoked_at is null)) then 'device_revoked'
    when x.is_marketing and x.crm_contact_id is null and (x.user_id is null or app.has_consent(x.user_id,case x.channel when 'email' then 'marketing_email' when 'sms' then 'marketing_sms' else 'push' end) is null) then 'marketing_permission_withdrawn'
    when x.user_id is null and x.crm_contact_id is null and not (x.channel='email' and not x.is_marketing and x.template_key='event_registration_guest') then 'recipient_review_required'
    when x.channel='sms' and x.known_zone is null then 'recipient_timezone_unconfirmed'
    when x.channel='sms' and (extract(hour from x.local_now)<x.start_hour or extract(hour from x.local_now)>=x.end_hour) then 'recipient_quiet_hours'
    when x.user_id is not null and x.quiet_start is not null and x.quiet_end is not null and x.quiet_start<>x.quiet_end and
      (case when x.quiet_start<x.quiet_end then x.local_now::time>=x.quiet_start and x.local_now::time<x.quiet_end else x.local_now::time>=x.quiet_start or x.local_now::time<x.quiet_end end) then 'recipient_quiet_hours'
    when x.user_id is not null and x.dedupe_key ~ '^(email|sms|push):[0-9a-f-]{36}(:|$)' and not exists(
      select 1 from notifications n where n.id::text=split_part(x.dedupe_key,':',2) and n.user_id=x.user_id and app.pref(x.user_id,n.event_key,x.channel)='immediate') then 'notification_preference_changed'
    else 'provider_not_connected' end reason
   from candidates x
  ) insert into outbound_readiness(message_id,disposition,reason,checked_at,next_check_at)
  select id,case when reason='provider_not_connected' then 'ready_for_provider'
    when reason in ('communications_paused','not_due','recipient_quiet_hours','explicit_hold','recipient_timezone_unconfirmed') then 'deferred' else 'blocked' end,
   reason,now(),now()+interval '5 minutes' from reasons
  on conflict(message_id) do update set disposition=excluded.disposition,reason=excluded.reason,checked_at=excluded.checked_at,next_check_at=excluded.next_check_at returning message_id`);
  return result.rowCount??0;
 });
}
