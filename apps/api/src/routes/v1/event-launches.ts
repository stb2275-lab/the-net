import type {FastifyPluginAsyncZod} from 'fastify-type-provider-zod';
import {z} from 'zod';
import {audit} from '../../lib/audit.js';
import {bad,forbidden,notFound,conflict} from '../../lib/errors.js';
import {requirePerm} from '../../lib/guard.js';
import {notify} from '../../lib/notify.js';
import type {Tx} from '../../db.js';
const uuid=z.string().uuid(),instant=z.string().datetime({offset:true});
const kind=z.enum(['grand_opening','ribbon_cutting','anniversary']);
const packageKey=z.enum(['ceremony','showcase','network_launch']);
export const launchPackages=[
 {key:'ceremony',name:'Ceremony coordination',description:'Request ribbon, remarks and ceremony coordination.'},
 {key:'showcase',name:'Business showcase',description:'Request ceremony coordination, an event listing and a business showcase review.'},
 {key:'network_launch',name:'Network launch',description:'Request an event listing, ambassador participation and member promotion review.'}
] as const;
export function launchWindow(start:string,end:string,now=Date.now()){
 const s=Date.parse(start),e=Date.parse(end);
 if(!Number.isFinite(s)||!Number.isFinite(e)||s<=now||e<=s||e-s>86400000)throw bad('invalid_launch_window','Choose a future event window of up to 24 hours.');
}
async function lock(t:Tx){await t.query("select pg_advisory_xact_lock(hashtextextended(app.cur_assoc()::text,6060))")}
async function member(t:Tx,id:string){if(!(await t.query('select app.launch_member($1) ok',[id])).rows[0]?.ok)throw forbidden()}
const path='/portal/events?tab=launches';
async function notice(t:Tx,uid:string|null,id:string,revision:number,title:string){
 if(uid)await notify(t,{userId:uid,event:'event.launch',title,link:path,dedupeKey:'launch:'+id+':'+revision+':'+uid+':'+title});
}
const base=z.object({clientKey:uuid,businessId:uuid,kind,packageKey,title:z.string().trim().min(3).max(160),address:z.string().trim().min(3).max(400),details:z.string().trim().max(3000).default(''),preferredStart:instant,preferredEnd:instant});
const action=z.discriminatedUnion('action',[
 z.object({action:z.literal('schedule'),revision:z.number().int().min(0),scheduledStart:instant,scheduledEnd:instant,ambassadorId:uuid.optional(),note:z.string().trim().max(1000).default('')}),
 z.object({action:z.enum(['decline','cancel']),revision:z.number().int().min(0),note:z.string().trim().min(3).max(1000)}),
 z.object({action:z.enum(['accept_assignment','decline_assignment','complete','create_event']),revision:z.number().int().min(0)})
]);
// Ported from V30. Members' events take no registrations or tickets (Steven, 19 December 2026 02:42 UTC), so the linked event is a
// plain member event draft: the business posts it, invites members and co-hosts; guests contact the host.
export const eventLaunchRoutes:FastifyPluginAsyncZod=async app=>{
 app.get('/launches',{schema:{querystring:z.object({staff:z.enum(['true','false']).default('false'),offset:z.coerce.number().int().min(0).max(100000).default(0)})}},async req=>{
  const a=req.requireUser(),staff=req.query.staff==='true';return app.db.tx(req.ctx(),async t=>{
   if(staff)await requirePerm(req,t,'events.manage');
   const canStaff=!!(await t.query("select app.has_perm('events.manage') ok")).rows[0]?.ok;
   const rows=(await t.query(`select r.*,b.display_name business_name,p.display_name ambassador_name,c.display_name coordinator_name,app.launch_member(r.business_id) member
    from launch_requests r left join businesses b on b.id=r.business_id left join public_people p on p.id=r.ambassador_id left join public_people c on c.id=r.coordinator_id
    where r.association_id=app.cur_assoc() and ($1::boolean or app.launch_member(r.business_id) or r.ambassador_id=$2)
    order by case when r.status='submitted' then 0 when r.status='scheduled' then 1 else 2 end,coalesce(r.scheduled_start,r.preferred_start),r.id limit 51 offset $3`,[staff,a.userId,req.query.offset])).rows;
   return {canStaff,packages:launchPackages,hasMore:rows.length>50,requests:rows.slice(0,50).map(r=>({
    id:r.id,businessId:r.business_id,businessName:r.business_name??'Member business',kind:r.kind,packageKey:r.package_key,title:r.title,address:r.address,details:r.details,
    preferredStart:r.preferred_start,preferredEnd:r.preferred_end,status:r.status,scheduledStart:r.scheduled_start,scheduledEnd:r.scheduled_end,coordinatorName:r.coordinator_name,
    ambassadorId:r.ambassador_id,ambassadorName:r.ambassador_name,ambassadorResponse:r.ambassador_response,decisionNote:r.decision_note,eventId:r.event_id,
    revision:r.revision,canManage:!!r.member,isAmbassador:r.ambassador_id===a.userId
   }))};
  });
 });
 app.get('/launches/ambassadors',{schema:{querystring:z.object({q:z.string().trim().max(100).default('')})}},async req=>{
  req.requireUser();return app.db.tx(req.ctx(),async t=>{await requirePerm(req,t,'events.manage');return {people:(await t.query('select * from app.launch_candidates($1)',[req.query.q])).rows}});
 });
 app.post('/launches',{schema:{body:base}},async(req,reply)=>{
  const a=req.requireUser(),b=req.body;launchWindow(b.preferredStart,b.preferredEnd);
  const result=await app.db.tx(req.ctx(),async t=>{
   await member(t,b.businessId);
   const r=(await t.query(`insert into launch_requests(business_id,requested_by,client_key,kind,package_key,title,address,details,preferred_start,preferred_end) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    on conflict(business_id,client_key) do nothing returning id`,[b.businessId,a.userId,b.clientKey,b.kind,b.packageKey,b.title,b.address,b.details,b.preferredStart,b.preferredEnd])).rows[0];
   if(!r)return {id:(await t.query('select id from launch_requests where business_id=$1 and client_key=$2',[b.businessId,b.clientKey])).rows[0]?.id};
   await audit(t,{actor:a.userId,action:'event.launch.submit',targetType:'launch',targetId:r.id,businessId:b.businessId});return {id:r.id};
  });return reply.code(201).send(result);
 });
 app.post('/launches/:id/action',{schema:{params:z.object({id:uuid}),body:action}},async req=>{
  const a=req.requireUser(),b=req.body;return app.db.tx(req.ctx(),async t=>{
   await lock(t);
   const r=(await t.query('select * from launch_requests where id=$1 and association_id=app.cur_assoc() for update',[req.params.id])).rows[0];
   if(!r)throw notFound('launch request');
   const staff=!!(await t.query("select app.has_perm('events.manage') ok")).rows[0]?.ok;
   if(['schedule','decline','complete'].includes(b.action))await requirePerm(req,t,'events.manage');
   else if(b.action==='accept_assignment'||b.action==='decline_assignment'){
    if(r.ambassador_id!==a.userId||!(await t.query('select app.launch_eligible($1) ok',[a.userId])).rows[0]?.ok)throw forbidden();
   }else if(b.action!=='cancel'||!staff)await member(t,r.business_id);
   if(r.revision!==b.revision)throw conflict('launch_revision','Refresh this request before changing it.');
   const next=r.revision+1;let eventId=r.event_id;
   switch(b.action){
    case 'schedule': {
     if(!['submitted','scheduled'].includes(r.status))throw conflict('launch_not_schedulable');
     if(r.event_id&&(new Date(r.scheduled_start).getTime()!==Date.parse(b.scheduledStart)||new Date(r.scheduled_end).getTime()!==Date.parse(b.scheduledEnd)))throw conflict('launch_event_already_created','The date is locked after creating the linked event; ambassador reassignment is still available.');
     launchWindow(b.scheduledStart,b.scheduledEnd);
     if(b.ambassadorId&&(b.ambassadorId===a.userId||!(await t.query('select app.launch_eligible($1) ok',[b.ambassadorId])).rows[0]?.ok))throw bad('ambassador_ineligible');
     const busy=(await t.query(`select 1 from launch_requests where association_id=app.cur_assoc() and id<>$1 and status='scheduled' and scheduled_start<$3 and scheduled_end>$2
      and (coordinator_id=$4 or (ambassador_id=$4 and ambassador_response<>'declined') or ($5::uuid is not null and (coordinator_id=$5 or (ambassador_id=$5 and ambassador_response<>'declined')))) limit 1`,[r.id,b.scheduledStart,b.scheduledEnd,a.userId,b.ambassadorId??null])).rowCount;
     if(busy)throw conflict('launch_calendar_conflict','The coordinator or ambassador already has an overlapping scheduled launch.');
     await t.query(`update launch_requests set status='scheduled',scheduled_start=$2,scheduled_end=$3,coordinator_id=$4,ambassador_id=$5,ambassador_response=case when $5::uuid is null then null else 'pending' end,decision_note=$6,revision=revision+1 where id=$1`,[r.id,b.scheduledStart,b.scheduledEnd,a.userId,b.ambassadorId??null,b.note]);
     await notice(t,r.requested_by,r.id,next,'Your launch has been scheduled');
     await notice(t,b.ambassadorId??null,r.id,next,'A launch ambassador assignment awaits your response');
     if(r.ambassador_id&&r.ambassador_id!==b.ambassadorId)await notice(t,r.ambassador_id,r.id,next,'Your launch assignment was removed');
     break;
    }
    case 'accept_assignment': case 'decline_assignment':
     if(r.status!=='scheduled'||r.ambassador_response!=='pending'||Date.parse(r.scheduled_start)<=Date.now())throw conflict('assignment_closed');
     await t.query('update launch_requests set ambassador_response=$2,revision=revision+1 where id=$1',[r.id,b.action==='accept_assignment'?'accepted':'declined']);
     await notice(t,r.coordinator_id,r.id,next,b.action==='accept_assignment'?'Ambassador accepted launch assignment':'Ambassador declined launch assignment');break;
    case 'cancel': case 'decline':
     if(!['submitted','scheduled'].includes(r.status))throw conflict('launch_closed');
     await t.query('update launch_requests set status=$2,decision_note=$3,revision=revision+1 where id=$1',[r.id,b.action==='cancel'?'canceled':'declined',b.note]);
     await notice(t,r.requested_by,r.id,next,'Your launch request was '+(b.action==='cancel'?'canceled':'declined'));
     await notice(t,r.ambassador_id,r.id,next,'Launch assignment canceled');
     if(b.action==='cancel')await notice(t,r.coordinator_id,r.id,next,'Member canceled the launch request');break;
    case 'complete':
     if(r.status!=='scheduled'||Date.parse(r.scheduled_end)>Date.now())throw conflict('launch_not_complete');
     await t.query("update launch_requests set status='completed',revision=revision+1 where id=$1",[r.id]);break;
    case 'create_event':
     if(r.status!=='scheduled'||Date.parse(r.scheduled_start)<=Date.now())throw conflict('launch_not_schedulable');
     if(r.event_id)return {id:r.id,eventId:r.event_id};
     const e=(await t.query(`insert into events(organizer_business_id,created_by,kind,title,description,address,starts_at,ends_at,time_zone,visibility,guest_eligibility)
      values($1,$2,$3,$4,'',$5,$6,$7,'America/Chicago','members','members_and_guests') returning id`,[r.business_id,a.userId,r.kind,r.title,r.address,r.scheduled_start,r.scheduled_end])).rows[0];
     eventId=e.id;
     await t.query('update launch_requests set event_id=$2,revision=revision+1 where id=$1',[r.id,eventId]);break;
   }
   await audit(t,{actor:a.userId,action:'event.launch.'+b.action,targetType:'launch',targetId:r.id,businessId:r.business_id,detail:{eventId:eventId??null,revision:next}});
   return {id:r.id,eventId,revision:next};
  });
 });
};
