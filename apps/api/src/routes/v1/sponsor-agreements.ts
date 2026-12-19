import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Tx } from '../../db.js';
import { requireBizRole, requirePerm } from '../../lib/guard.js';
import { audit } from '../../lib/audit.js';
import { notify } from '../../lib/notify.js';
import { bad, conflict, notFound } from '../../lib/errors.js';

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => { const d = new Date(s+'T00:00:00Z'); return Number.isFinite(+d) && d.toISOString().slice(0,10)===s; });
const slot = z.enum(['network','home','feed','events','directory_footer','newsletter','spotlight','communities','products']);
const text = z.string().trim();
const fields = { applicationId: uuid, startsOn:date, endsOn:date, amountCents:z.number().int().min(0).max(100000000000), slot, exclusive:z.boolean().default(false), terms:text.min(10).max(10000), deliverables:z.array(text.min(1).max(200)).max(20).optional() };
async function appLock(t:Tx,id:string) {
  const a=(await t.query('select a.*,st.name tier_name,st.key tier_key from sponsor_applications a join sponsor_tiers st on st.id=a.tier_id where a.id=$1 for update of a',[id])).rows[0];
  if(!a) throw notFound('sponsor_application'); return a;
}
async function lockAgreement(t:Tx,id:string) {
  const a=(await t.query('select * from sponsor_agreements where id=$1 for update',[id])).rows[0];
  if(!a) throw notFound('sponsor_agreement'); return a;
}
async function tellOwners(t:Tx,businessId:string,id:string,event:string,title:string) {
  for(const {u} of (await t.query('select * from app.biz_leads($1) as u',[businessId])).rows)
    await notify(t,{userId:u,event,title,link:'/portal/sponsors',dedupeKey:event+':'+id+':'+u});
}
const view=(g:any)=>({id:g.id,applicationId:g.application_id,businessId:g.business_id,business:g.display_name,tier:g.tier_name,startsOn:g.starts_on_s,endsOn:g.ends_on_s,amountCents:Number(g.amount_cents),currency:g.currency,slot:g.slot,exclusive:g.exclusive,terms:g.terms,status:g.status,createdAt:g.created_at,acceptedAt:g.accepted_at,paidAt:g.paid_at,paidReference:g.paid_reference,activatedAt:g.activated_at,endedAt:g.ended_at,endReason:g.end_reason,renewalDue:g.renewal_due,deliverables:g.items,applicationStatus:g.application_status});

// RR-223 (Steven, 19 December 2026 12:06 UTC): every sponsor package includes a paid membership. On activation, a sponsor business without
// an active membership gets one, covered by the agreement through its end date: a waiting membership application is approved with the
// note that dues come with the sponsorship. A business already paying dues keeps its own membership unchanged.
export async function coverMembership(t:Tx,g:any,actor:string){
 const r=(await t.query('select app.sponsor_cover_membership($1,$2) r',[g.id,actor])).rows[0].r as string;
 if(r==='covered')await audit(t,{actor,action:'membership.sponsor_covered',targetType:'sponsor_agreement',targetId:g.id,businessId:g.business_id});
 return r;
}
// When the agreement that carries a membership ends, the membership ends with it unless dues were paid separately past that day.
export async function uncoverMembership(t:Tx,agreementId:string,businessId:string){
 const r=(await t.query('select app.sponsor_uncover_membership($1) r',[agreementId])).rows[0].r as string;
 if(r==='expired')for(const {u} of (await t.query('select * from app.biz_leads($1) as u',[businessId])).rows)
  await notify(t,{userId:u,event:'sponsor.ended',title:'The membership that came with your sponsorship has ended',body:'Renew the sponsorship or pay membership dues to keep using the member tools.',link:'/join/pay',dedupeKey:'spmem-end:'+agreementId+':'+u});
 return r;
}

export const sponsorAgreementRoutes: FastifyPluginAsyncZod = async app => {
 app.get('/sponsors/agreements',{schema:{tags:['sponsors'],querystring:z.object({businessId:uuid.optional(),offset:z.coerce.number().int().min(0).max(100000).default(0)})}},async req=>{
  req.requireUser();
  return app.db.tx(req.ctx(),async t=>{
   if(req.query.businessId) await requireBizRole(t,req.query.businessId,['owner','manager']); else await requirePerm(req,t,'sponsors.manage');
   const rows=(await t.query(`select g.*,b.display_name,sa.status application_status,to_char(g.starts_on,'YYYY-MM-DD') starts_on_s,to_char(g.ends_on,'YYYY-MM-DD') ends_on_s,
     (g.status='active' and sa.status='approved' and g.ends_on between (now() at time zone 'America/Chicago')::date and (now() at time zone 'America/Chicago')::date+app.sponsor_renewal_days() and not exists(select 1 from sponsor_agreements n where n.application_id=g.application_id and n.starts_on>g.ends_on and n.status in ('offered','accepted','active'))) renewal_due,
     coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'label',d.label,'completedAt',d.completed_at,'evidence',d.evidence) order by d.ordinal) from sponsor_deliverables d where d.agreement_id=g.id),'[]'::jsonb) items
    from sponsor_agreements g join businesses b on b.id=g.business_id join sponsor_applications sa on sa.id=g.application_id
    where ($1::uuid is null or g.business_id=$1) order by g.created_at desc,g.id limit 51 offset $2`,[req.query.businessId??null,req.query.offset])).rows;
   const renewalDays=(await t.query('select app.sponsor_renewal_days() d')).rows[0].d as number;
   return {agreements:rows.slice(0,50).map(view),nextOffset:rows.length>50?req.query.offset+50:null,renewalDays};
  });
 });
 app.post('/sponsors/agreements',{schema:{tags:['sponsors'],body:z.object(fields)}},async(req,reply)=>{
  const actor=req.requireUser(),b=req.body; if(b.endsOn<b.startsOn)throw bad('invalid_period');
  if(b.deliverables&&new Set(b.deliverables).size!==b.deliverables.length)throw bad('duplicate_deliverable');
  const result=await app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'sponsors.manage'); const a=await appLock(t,b.applicationId);
   if(a.status!=='approved')throw conflict('application_not_approved');
   if((await t.query(`select $1::date<(now() at time zone 'America/Chicago')::date as expired`,[b.endsOn])).rows[0].expired)throw bad('expired_period');
   if((await t.query(`select 1 from sponsor_agreements where application_id=$1 and status in ('offered','accepted','active') and daterange(starts_on,ends_on,'[]') && daterange($2::date,$3::date,'[]')`,[a.id,b.startsOn,b.endsOn])).rowCount)throw conflict('agreement_period_overlap');
   // RR-190: with no list given, the package's deliverables template fills the agreement.
   const deliverables=b.deliverables?.length?b.deliverables:((await t.query('select deliverables_template d from sponsor_tiers where key=$1',[a.tier_key])).rows[0]?.d??[]) as string[];
   if(!deliverables.length)throw bad('deliverables_required','List what the sponsor receives, or add a deliverables template to the package.');
   const {id}=(await t.query(`insert into sponsor_agreements(application_id,business_id,tier_name,tier_key,starts_on,ends_on,amount_cents,slot,exclusive,terms,deliverables,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,[a.id,a.business_id,a.tier_name,a.tier_key,b.startsOn,b.endsOn,b.amountCents,b.slot,b.exclusive,b.terms,deliverables,actor.userId])).rows[0];
   await t.query('insert into sponsor_deliverables(agreement_id,label,ordinal) select $1,x,(n-1)::int from unnest($2::text[]) with ordinality u(x,n)',[id,deliverables]);
   await audit(t,{actor:actor.userId,action:'sponsorship.offer',targetType:'sponsor_agreement',targetId:id,businessId:a.business_id,detail:{startsOn:b.startsOn,endsOn:b.endsOn,amountCents:b.amountCents,slot:b.slot,exclusive:b.exclusive}});
   await tellOwners(t,a.business_id,id,'sponsor.offer','Sponsorship terms are ready for your review');
   return {id};
  });
  return reply.code(201).send(result);
 });
 app.post('/sponsors/agreements/:id/respond',{schema:{tags:['sponsors'],params:z.object({id:uuid}),body:z.discriminatedUnion('decision',[z.object({decision:z.literal('accept'),attest:z.literal(true)}),z.object({decision:z.literal('decline')})])}},async req=>{
  const actor=req.requireUser(),b=req.body;
  return app.db.tx(req.ctx(),async t=>{
   // Owner permission is required even if a staff account can read this agreement.
   const g=(await t.query('select * from sponsor_agreements where id=$1',[req.params.id])).rows[0];
   if(!g)throw notFound('sponsor_agreement'); await requireBizRole(t,g.business_id,['owner']);
   const a=(await t.query('select status from sponsor_applications where id=$1',[g.application_id])).rows[0];
   if(a?.status!=='approved')throw conflict('application_not_approved');
   const status=b.decision==='accept'?'accepted':'declined';
   if(g.status===status)return {ok:true,status};
   if(g.status!=='offered')throw conflict('offer_not_open');
   const expired=(await t.query(`select $1::date<(now() at time zone 'America/Chicago')::date as expired`,[g.ends_on])).rows[0].expired;
   if(expired)throw conflict('offer_expired');
   const r=await t.query(`update sponsor_agreements set status=$2,accepted_by=case when $2='accepted' then $3::uuid end,accepted_at=case when $2='accepted' then now() end where id=$1 and status='offered' returning id`,[g.id,status,actor.userId]);
   if(!r.rowCount)throw conflict('offer_not_open');
   await audit(t,{actor:actor.userId,action:'sponsorship.'+status,targetType:'sponsor_agreement',targetId:g.id,businessId:g.business_id});
   return {ok:true,status};
  });
 });
 app.post('/sponsors/agreements/:id/receipt',{schema:{tags:['sponsors'],params:z.object({id:uuid}),body:z.object({reference:text.min(3).max(200),amountCents:z.number().int().min(1).max(100000000000),confirmed:z.literal(true)})}},async req=>{
  const actor=req.requireUser(),b=req.body;
  return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'sponsors.manage');const g=await lockAgreement(t,req.params.id);
   if(g.paid_at){if(g.paid_reference===b.reference&&Number(g.amount_cents)===b.amountCents)return {ok:true};throw conflict('receipt_already_recorded');}
   if(g.status!=='accepted'||Number(g.amount_cents)!==b.amountCents)throw conflict('receipt_invalid','An accepted agreement and exact total are required.');
   await t.query('update sponsor_agreements set paid_at=now(),paid_by=$2,paid_reference=$3 where id=$1',[g.id,actor.userId,b.reference]);
   await audit(t,{actor:actor.userId,action:'sponsorship.external_receipt',targetType:'sponsor_agreement',targetId:g.id,businessId:g.business_id,detail:{amountCents:b.amountCents}});
   return {ok:true};
  });
 });
 app.post('/sponsors/agreements/:id/activate',{schema:{tags:['sponsors'],params:z.object({id:uuid}),body:z.object({confirmed:z.literal(true)})}},async req=>{
  const actor=req.requireUser();
  return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'sponsors.manage');
   // Serialize placement activations across all slots in the same association; network exclusivity conflicts with any slot.
   await t.query("select pg_advisory_xact_lock(hashtextextended('sponsor-placement:'||app.cur_assoc()::text,0))");
   const g=await lockAgreement(t,req.params.id);
   if(g.status==='active')return {ok:true};
   const a=await appLock(t,g.application_id);
   if(a.status!=='approved'||g.status!=='accepted'||(Number(g.amount_cents)>0&&!g.paid_at))throw conflict('agreement_not_ready');
   if((await t.query(`select $1::date<(now() at time zone 'America/Chicago')::date as expired`,[g.ends_on])).rows[0].expired)throw conflict('agreement_expired');
   if((await t.query(`select 1 from sponsor_agreements where id<>$1 and status='active' and daterange(starts_on,ends_on,'[]') && daterange($2::date,$3::date,'[]')
     and (business_id=$4 or ((exclusive or $5) and (slot=$6 or slot='network' or $6='network')))`,[g.id,g.starts_on,g.ends_on,g.business_id,g.exclusive,g.slot])).rowCount)throw conflict('placement_unavailable','A sponsorship or exclusive placement overlaps this term.');
   await t.query("update sponsor_agreements set status='active',activated_at=now() where id=$1",[g.id]);
   await audit(t,{actor:actor.userId,action:'sponsorship.activate',targetType:'sponsor_agreement',targetId:g.id,businessId:g.business_id});
   const membership=await coverMembership(t,g,actor.userId);
   await tellOwners(t,g.business_id,g.id,'sponsor.active',membership==='covered'?'Your sponsorship has been activated, and your membership with it':'Your sponsorship has been activated');
   return {ok:true,membership};
  });
 });
 app.post('/sponsors/agreements/:id/end',{schema:{tags:['sponsors'],params:z.object({id:uuid}),body:z.object({reason:text.min(5).max(500)})}},async req=>{
  const actor=req.requireUser();return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'sponsors.manage');const g=await lockAgreement(t,req.params.id);
   if(g.status==='ended'||g.status==='canceled')return {ok:true};
   if(!['offered','accepted','active'].includes(g.status))throw conflict('agreement_not_open');
   const status=g.status==='active'?'ended':'canceled';
   await t.query('update sponsor_agreements set status=$2,ended_at=now(),end_reason=$3 where id=$1',[g.id,status,req.body.reason]);
   if(status==='ended')await uncoverMembership(t,g.id,g.business_id);
   await audit(t,{actor:actor.userId,action:'sponsorship.'+status,targetType:'sponsor_agreement',targetId:g.id,businessId:g.business_id,detail:{reason:req.body.reason}});
   await tellOwners(t,g.business_id,g.id,'sponsor.'+status,'Your sponsorship agreement was '+status);
   return {ok:true};
  });
 });
 app.post('/sponsors/agreements/:id/deliverables/:itemId',{schema:{tags:['sponsors'],params:z.object({id:uuid,itemId:uuid}),body:z.object({evidence:text.min(5).max(2000)})}},async req=>{
  const actor=req.requireUser();return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'sponsors.manage');const g=await lockAgreement(t,req.params.id);
   if(!['active','ended'].includes(g.status))throw conflict('agreement_not_active');
   const d=(await t.query('select * from sponsor_deliverables where id=$1 and agreement_id=$2 for update',[req.params.itemId,g.id])).rows[0];
   if(!d)throw notFound('deliverable');if(d.completed_at)return {ok:true};
   await t.query('update sponsor_deliverables set completed_at=now(),completed_by=$2,evidence=$3 where id=$1',[d.id,actor.userId,req.body.evidence]);
   await audit(t,{actor:actor.userId,action:'sponsorship.deliverable_complete',targetType:'sponsor_agreement',targetId:g.id,businessId:g.business_id,detail:{itemId:d.id}});
   return {ok:true};
  });
 });
};

// Ends active sponsorships after their last day (Central time). Run by the worker as the system.
export async function endExpiredSponsorships(t:Tx) {
 const rows=(await t.query(`update sponsor_agreements set status='ended',ended_at=now(),end_reason='Term ended'
   where status='active' and ends_on<(now() at time zone 'America/Chicago')::date returning id,business_id,association_id`)).rows;
 for(const g of rows){
  await audit(t,{actor:null,kind:'system',action:'sponsorship.ended',targetType:'sponsor_agreement',targetId:g.id,businessId:g.business_id,associationId:g.association_id,detail:{reason:'Term ended'}});
  await tellOwners(t,g.business_id,g.id,'sponsor.ended','Your sponsorship term has ended');
  await uncoverMembership(t,g.id,g.business_id);
 }
 return rows.length;
}

// One stage per application for the staff pipeline: the latest agreement decides it when there is one.
// RR-192: the sponsor program stages. Open inquiries from the public page come first (Inquiry, Conversation, Proposal sent);
// an application is Applied, Agreement sent or Signed; terms go Offered, Accepted, Active; an active term near its end is
// Renewal due; an active term that follows an earlier one is Renewed; a term that ended with nothing after it is Lapsed or ended.
const STAGES=['inquiry','conversation','proposal_sent','prospecting','agreement','signed','offer','accepted','active','renewal','renewed','ended','declined'] as const;
export const sponsorPipelineRoutes: FastifyPluginAsyncZod = async app => {
 app.get('/sponsors/pipeline',{schema:{tags:['sponsors']}},async req=>{
  req.requireUser();
  return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'sponsors.manage');
   const rows=(await t.query(`with last as (
     select distinct on (g.application_id) g.application_id,g.id,g.status,g.amount_cents,g.paid_at,to_char(g.ends_on,'YYYY-MM-DD') ends_on_s,g.ends_on,g.created_at
     from sponsor_agreements g order by g.application_id,g.created_at desc,g.id)
    select a.id,a.status application_status,b.display_name business,a.business_id,st.name tier,l.id agreement_id,l.status agreement_status,l.amount_cents,l.paid_at,l.ends_on_s,
     (select name from app.sponsor_manager_of(a.business_id)) manager,
     case
      when a.status='declined' or l.status='declined' then 'declined'
      when l.status='active' and l.ends_on<=(now() at time zone 'America/Chicago')::date+app.sponsor_renewal_days() then 'renewal'
      when l.status='active' and exists(select 1 from sponsor_agreements e where e.application_id=a.id and e.id<>l.id and e.created_at<l.created_at and e.status in ('active','ended')) then 'renewed'
      when l.status='active' then 'active'
      when l.status='accepted' then 'accepted'
      when l.status='offered' then 'offer'
      when l.status in ('ended','canceled') or a.status='ended' then 'ended'
      when a.status in ('signed','approved') then 'signed'
      when a.status='agreement_sent' then 'agreement'
      else 'prospecting' end stage
    from sponsor_applications a join businesses b on b.id=a.business_id join sponsor_tiers st on st.id=a.tier_id left join last l on l.application_id=a.id
    order by a.created_at desc limit 500`)).rows;
   const inq=(await t.query(`select i.id,i.company,i.interest,i.stage,(select display_name from users where id=i.manager_id) manager from sponsor_inquiries i where i.stage<>'closed' order by i.created_at desc limit 200`)).rows;
   const stages=STAGES.map(key=>({key,items:key==='inquiry'||key==='conversation'||key==='proposal_sent'
     ?inq.filter(r=>r.stage===key).map(r=>({inquiryId:r.id,business:r.company,tier:r.interest,manager:r.manager,applicationId:null,businessId:null,agreementId:null,agreementStatus:null,amountCents:null,paid:false,endsOn:null}))
     :rows.filter(r=>r.stage===key).map(r=>({applicationId:r.id,applicationStatus:r.application_status,businessId:r.business_id,business:r.business,tier:r.tier,manager:r.manager,
     agreementId:r.agreement_id,agreementStatus:r.agreement_status,amountCents:r.amount_cents==null?null:Number(r.amount_cents),paid:!!r.paid_at,endsOn:r.ends_on_s}))}));
   return {stages,renewalDays:(await t.query('select app.sponsor_renewal_days() d')).rows[0].d as number};
  });
 });
};

// RR-132 (S25-0631; matching member app R-134): renewal notices for active sponsorships, on the office's settings. In-app only.
// RR-193: each notice opens the sponsor's report, which carries the year to date next to the month (sponsor plan build list item 7).
const CT_LONG=(d:string)=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',day:'numeric',year:'numeric'}).format(new Date(d+'T00:00:00Z'));
const DUE=`select g.id,g.business_id,g.association_id,g.tier_name,b.display_name,to_char(g.ends_on,'YYYY-MM-DD') ends_on_s,
   (g.ends_on-(now() at time zone 'America/Chicago')::date)::int days_left,coalesce(s.first_days,90) first_days,coalesce(s.second_days,30) second_days,coalesce(s.notify_sponsor,true) notify_sponsor
  from sponsor_agreements g join businesses b on b.id=g.business_id left join sponsor_renewal_settings s on s.association_id=g.association_id
  where g.status='active' and coalesce(s.enabled,true) and g.ends_on>=(now() at time zone 'America/Chicago')::date
   and g.ends_on-(now() at time zone 'America/Chicago')::date<=coalesce(s.first_days,90)
   and not exists(select 1 from sponsor_agreements n where n.application_id=g.application_id and n.starts_on>g.ends_on and n.status in ('offered','accepted','active'))`;
export async function sponsorRenewalNotices(t:Tx) {
 let sent=0;
 for(const g of (await t.query(DUE)).rows){
  const second=g.second_days>0&&g.days_left<=g.second_days; const stage=second?'second':'first'; const date=CT_LONG(g.ends_on_s);
  const office=(await t.query(`select distinct a.user_id from admin_role_assignments a join admin_roles r on r.id=a.role_id where a.revoked_at is null
    and ('*'=any(r.permissions) or 'sponsors.manage'=any(r.permissions)) and (a.association_id is null or a.association_id=$1)`,[g.association_id])).rows.map(r=>r.user_id as string);
  for(const u of office) if(await notify(t,{userId:u,event:'sponsor.renewal',title:`Sponsorship renewal for ${g.display_name} is due ${date}${second?' (second notice)':''}`,link:`/portal/governance?tab=ads&report=${g.business_id}`,dedupeKey:`sprenew:${g.id}:${stage}:${u}`})) sent++;
  if(g.notify_sponsor) for(const {u} of (await t.query('select * from app.biz_leads($1) as u',[g.business_id])).rows)
   if(await notify(t,{userId:u,event:'sponsor.renewal',title:`Your sponsorship ${g.tier_name} ends on ${date}. Contact the office to renew.`,link:`/portal/governance?tab=ads&report=${g.business_id}`,dedupeKey:`sprenew-biz:${g.id}:${stage}:${u}`})) sent++;
 }
 return sent;
}
const renewalBody=z.object({enabled:z.boolean(),firstDays:z.number().int().min(1).max(180),secondDays:z.number().int().min(0).max(179).default(0),notifySponsor:z.boolean().default(true)});
export const sponsorRenewalRoutes: FastifyPluginAsyncZod = async app => {
 const read=async(t:Tx)=>{const s=(await t.query('select * from sponsor_renewal_settings where association_id=app.cur_assoc()')).rows[0];
  return {enabled:s?.enabled??true,firstDays:s?.first_days??90,secondDays:s?.second_days??30,notifySponsor:s?.notify_sponsor??true,updatedAt:s?.updated_at??null};};
 app.get('/sponsors/renewal-settings',{schema:{tags:['sponsors']}},async req=>{
  req.requireUser(); return app.db.tx(req.ctx(),async t=>{await requirePerm(req,t,'sponsors.manage'); return read(t);});
 });
 app.put('/sponsors/renewal-settings',{schema:{tags:['sponsors'],body:renewalBody}},async req=>{
  const a=req.requireUser(),b=req.body;
  if(b.secondDays>0&&b.secondDays>=b.firstDays)throw bad('second_notice_too_early','The second notice must come fewer days before the end date than the first.');
  return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'sponsors.manage');
   await t.query(`insert into sponsor_renewal_settings(enabled,first_days,second_days,notify_sponsor,updated_by) values($1,$2,$3,$4,$5)
     on conflict(association_id) do update set enabled=excluded.enabled,first_days=excluded.first_days,second_days=excluded.second_days,notify_sponsor=excluded.notify_sponsor,updated_by=excluded.updated_by,updated_at=now()`,
     [b.enabled,b.firstDays,b.secondDays,b.notifySponsor,a.userId]);
   await audit(t,{actor:a.userId,action:'sponsorship.renewal_settings',targetType:'association',detail:b});
   return read(t);
  });
 });
 // The sponsor business's own renewal notices for Home: active sponsorships inside the first notice window, when notices are on and the
 // office tells sponsors.
 app.get('/sponsors/renewal-notices',{schema:{tags:['sponsors'],querystring:z.object({businessId:uuid})}},async req=>{
  req.requireUser();
  return app.db.tx(req.ctx(),async t=>{
   await requireBizRole(t,req.query.businessId,['owner','manager','sales_rep','assistant','finance']);
   const rows=(await t.query(`select * from app.sponsor_renewal_due($1)`,[req.query.businessId])).rows;
   return {notices:rows.map(r=>({agreementId:r.id,tier:r.tier_name,endsOn:r.ends_on_s,daysLeft:r.days_left,
    text:`Your sponsorship ${r.tier_name} ends on ${CT_LONG(r.ends_on_s)}. Contact the office to renew.`}))};
  });
 });
};
