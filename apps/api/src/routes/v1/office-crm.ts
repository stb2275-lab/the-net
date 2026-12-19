import type {FastifyPluginAsyncZod} from 'fastify-type-provider-zod';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {requirePerm} from '../../lib/guard.js';
import {bad,conflict,notFound} from '../../lib/errors.js';
import {audit} from '../../lib/audit.js';
import {officeStages,officeRenewals,officeTaskStates,calendarDate,officeSearch,taskChange} from '../../lib/office-crm.js';
import type {Tx} from '../../db.js';
const uuid=z.string().uuid(),params=z.object({businessId:uuid});
const page=z.coerce.number().int().min(0).max(100000).default(0);
const scope=(kind:string,id:string,business:string)=>'office-crm:'+kind+':'+business+':'+id;
async function subject(t:Tx,business:string){
 const x=(await t.query('select * from app.office_crm_records($1)',[business])).rows[0];
 if(!x)throw notFound('membership office record');
 return x;
}
const day=(x:Date|string|null)=>x instanceof Date?x.toISOString().slice(0,10):x;
function record(x:any){return {businessId:x.business_id,name:x.display_name,city:x.city,region:x.region,applicationId:x.application_id,applicationStatus:x.application_status,submittedAt:x.submitted_at,reviewedAt:x.reviewed_at,membershipStatus:x.membership_status,directoryListed:x.directory_listed,paidThrough:day(x.paid_through),renewalDate:day(x.renewal_date),renewalState:x.renewal_state,sponsorStatus:x.sponsor_status,agreementStatus:x.agreement_status,sponsorEnd:day(x.sponsor_end),stage:x.stage,openTasks:x.open_tasks??null,nextFollowup:x.next_followup??null}}
export const officeCrmRoutes:FastifyPluginAsyncZod=async app=>{
 app.get('/office-crm',{schema:{tags:['admin'],querystring:z.object({q:z.string().trim().max(120).default(''),stage:z.enum(officeStages).default('all'),renewal:z.enum(officeRenewals).default('all'),followup:z.enum(['all','open','due']).default('all'),offset:page})}},async(req,reply)=>{
  req.requireUser();reply.header('Cache-Control','no-store');const q=req.query;
  return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'members.approve');
   const rows=(await t.query(`select r.*,f.open_tasks,to_char(f.next_followup,'YYYY-MM-DD') next_followup from app.office_crm_records() r
    cross join lateral (select count(*)::int open_tasks,min(due_on) next_followup from office_crm_tasks t
      where t.association_id=app.cur_assoc() and t.business_id=r.business_id and t.status='open') f
    where ($1='all' or stage=$1) and ($2='all' or renewal_state=$2)
    and (display_name ilike $3 or coalesce(city,'') ilike $3)
    and ($5='all' or $5='open' and f.open_tasks>0 or $5='due' and f.next_followup<=app.verification_day(app.cur_assoc()))
    order by case when $5<>'all' then f.next_followup end nulls last,lower(display_name),business_id limit 51 offset $4`,[q.stage,q.renewal,officeSearch(q.q),q.offset,q.followup])).rows;
   return {records:rows.slice(0,50).map(record),hasMore:rows.length>50};
  });
 });
 app.get('/office-crm/:businessId',{schema:{tags:['admin'],params,querystring:z.object({notesOffset:page,tasksOffset:page})}},async(req,reply)=>{
  req.requireUser();reply.header('Cache-Control','no-store');const business=req.params.businessId;
  return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'members.approve');const x=await subject(t,business);
   const notes=(await t.query('select * from office_crm_notes where association_id=app.cur_assoc() and business_id=$1 order by created_at desc,id desc limit 51 offset $2',[business,req.query.notesOffset])).rows;
   const tasks=(await t.query("select *,to_char(due_on,'YYYY-MM-DD') due from office_crm_tasks where association_id=app.cur_assoc() and business_id=$1 order by (status='open') desc,due_on,id limit 51 offset $2",[business,req.query.tasksOffset])).rows;
   const invoices=x.renewal_state!==null?(await t.query(`select p.amount_cents,p.currency,coalesce(p.period_end,p.created_at) period_end,p.status,coalesce(p.paid_at,p.created_at) updated_at,p.purpose,p.livemode
    from payments p where p.association_id=app.cur_assoc() and p.business_id=$1 and p.purpose in ('dues','application')
    and (app.has_perm('subscriptions.manage') or app.has_perm('finance.read'))
    order by p.created_at desc limit 10`,[business])).rows:[];
   return {record:record(x),testInvoices:invoices.map(i=>({amountCents:i.amount_cents,currency:i.currency,periodEnd:i.period_end instanceof Date?i.period_end.toISOString():String(i.period_end),status:i.status,updatedAt:i.updated_at,purpose:i.purpose,testMode:!i.livemode})),notes:notes.slice(0,50).map(n=>({id:n.id,body:app.crypto.decrypt(n.body_enc,scope('note',n.id,business)),createdAt:n.created_at,createdBy:n.created_by})),
    tasks:tasks.slice(0,50).map(n=>({id:n.id,title:app.crypto.decrypt(n.title_enc,scope('task',n.id,business)),dueOn:n.due,status:n.status,revision:n.revision,createdBy:n.created_by,resolvedAt:n.resolved_at})),moreNotes:notes.length>50,moreTasks:tasks.length>50};
  });
 });
 app.post('/office-crm/:businessId/notes',{schema:{tags:['admin'],params,body:z.object({requestKey:uuid,body:z.string().trim().min(1).max(3000)})}},async(req,reply)=>{
  const user=req.requireUser(),business=req.params.businessId,b=req.body;
  const out=await app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'members.approve');await subject(t,business);
   const id=randomUUID();
   const inserted=(await t.query(`insert into office_crm_notes(id,business_id,created_by,request_key,body_enc) values($1,$2,$3,$4,$5)
    on conflict(association_id,business_id,created_by,request_key) do nothing returning id`,[id,business,user.userId,b.requestKey,app.crypto.encrypt(b.body,scope('note',id,business))])).rows[0];
   if(!inserted){
    const old=(await t.query('select id,body_enc from office_crm_notes where association_id=app.cur_assoc() and business_id=$1 and created_by=$2 and request_key=$3',[business,user.userId,b.requestKey])).rows[0];
    if(!old||app.crypto.decrypt(old.body_enc,scope('note',old.id,business))!==b.body)throw conflict('request_key_reused','This request key was already used for a different note.');
    return {id:old.id,replayed:true};
   }
   await audit(t,{actor:user.userId,associationId:req.ctx().associationId,action:'office_crm.note_created',targetType:'office_crm_note',targetId:id,businessId:business});
   return {id,replayed:false};
  });return reply.code(out.replayed?200:201).send(out);
 });
 app.post('/office-crm/:businessId/tasks',{schema:{tags:['admin'],params,body:z.object({requestKey:uuid,title:z.string().trim().min(1).max(200),dueOn:z.string().refine(calendarDate,'Use a valid YYYY-MM-DD date')})}},async(req,reply)=>{
  const user=req.requireUser(),business=req.params.businessId,b=req.body;
  const out=await app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'members.approve');await subject(t,business);
   const id=randomUUID();
   const inserted=(await t.query(`insert into office_crm_tasks(id,business_id,created_by,request_key,title_enc,due_on)
    values($1,$2,$3,$4,$5,$6) on conflict(association_id,business_id,created_by,request_key) do nothing returning id`,[id,business,user.userId,b.requestKey,app.crypto.encrypt(b.title,scope('task',id,business)),b.dueOn])).rows[0];
   if(!inserted){
    const old=(await t.query("select id,title_enc,to_char(due_on,'YYYY-MM-DD') due from office_crm_tasks where association_id=app.cur_assoc() and business_id=$1 and created_by=$2 and request_key=$3",[business,user.userId,b.requestKey])).rows[0];
    if(!old||old.due!==b.dueOn||app.crypto.decrypt(old.title_enc,scope('task',old.id,business))!==b.title)throw conflict('request_key_reused','This request key was already used for a different task.');
    return {id:old.id,replayed:true};
   }
   await audit(t,{actor:user.userId,associationId:req.ctx().associationId,action:'office_crm.task_created',targetType:'office_crm_task',targetId:id,businessId:business});
   return {id,replayed:false};
  });return reply.code(out.replayed?200:201).send(out);
 });
 app.patch('/office-crm/:businessId/tasks/:id',{schema:{tags:['admin'],params:params.extend({id:uuid}),body:z.object({status:z.enum(officeTaskStates),revision:z.number().int().nonnegative()})}},async req=>{
  const user=req.requireUser(),{businessId,id}=req.params,b=req.body;
  return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'members.approve');await subject(t,businessId);
   const old=(await t.query('select status,revision from office_crm_tasks where association_id=app.cur_assoc() and business_id=$1 and id=$2 for update',[businessId,id])).rows[0];
   if(!old)throw notFound('office CRM task');
   const decision=taskChange(old.status,old.revision,b.status,b.revision);
   if(decision==='stale')throw conflict('task_changed','This task changed. Refresh before changing it.');
   if(decision==='noop')return {id,status:old.status,revision:old.revision};
   const next=(await t.query(`update office_crm_tasks set status=$3,revision=revision+1,
    resolved_at=case when $3='open' then null else now() end,resolved_by=case when $3='open' then null else app.uid() end
    where association_id=app.cur_assoc() and business_id=$1 and id=$2 returning status,revision`,[businessId,id,b.status])).rows[0];
   if(!next)throw bad('task_unavailable','The task cannot be updated.');
   await audit(t,{actor:user.userId,associationId:req.ctx().associationId,action:'office_crm.task_status',targetType:'office_crm_task',targetId:id,businessId,detail:{from:old.status,to:next.status,revision:next.revision}});
   return {id,...next};
  });
 });
};
