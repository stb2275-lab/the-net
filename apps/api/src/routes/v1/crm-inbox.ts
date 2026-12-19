// RR-203 (V30 0056 port): CRM conversation inbox. A business links one of its member's own conversations to a CRM contact and keeps encrypted
// internal notes on it. The link never gives the team the conversation itself; only participants read messages.
import type {FastifyPluginAsyncZod} from 'fastify-type-provider-zod';
import {z} from 'zod';
import {bad,conflict,forbidden,notFound} from '../../lib/errors.js';
import {requireBizRole} from '../../lib/guard.js';
import {audit} from '../../lib/audit.js';
import type {Tx} from '../../db.js';
import {emit} from '../../lib/workflows/engine.js';
const uuid=z.string().uuid();
const P=z.object({businessId:uuid});
const status=z.enum(['open','pending','resolved','archived']);
const readRoles=['owner','manager','sales_rep','assistant','finance'];
const writeRoles=['owner','manager','sales_rep'];
const selectThread=`select i.id,i.contact_id,i.status,i.created_at,i.updated_at,
  case when app.in_conversation(i.conversation_id) then i.conversation_id end conversation_id,
  app.crm_inbox_contact_access(i.business_id,i.contact_id,true) can_edit,
  coalesce(nullif(trim(concat_ws(' ',c.first_name,c.last_name)),''),c.email::text,c.phone,'CRM contact') contact_name,
  (select count(*)::int from crm_inbox_notes n where n.thread_id=i.id) note_count
  from crm_inbox_threads i join crm_contacts c on c.id=i.contact_id and c.business_id=i.business_id`;
const view=(r:any)=>({id:r.id,contactId:r.contact_id,contactName:r.contact_name,conversationId:r.conversation_id??null,canEdit:!!r.can_edit,status:r.status,createdAt:r.created_at,updatedAt:r.updated_at,noteCount:Number(r.note_count??0)});
async function threadAccess(t:Tx,b:string,id:string,writing=false){
 const r=(await t.query(`select i.id,i.status,i.contact_id,app.crm_inbox_contact_access(i.business_id,i.contact_id,$3) allowed
 from crm_inbox_threads i where i.id=$1 and i.business_id=$2${writing?' for update of i':''}`,[id,b,writing])).rows[0];
 if(!r)throw notFound('CRM inbox thread');
 if(!r.allowed)throw forbidden();
 return r;
}

export const crmInboxRoutes:FastifyPluginAsyncZod=async app=>{
 app.get('/:businessId/inbox',{schema:{tags:['crm'],params:P,querystring:z.object({contactId:uuid.optional(),conversationId:uuid.optional(),status:status.optional(),offset:z.coerce.number().int().min(0).max(100000).default(0)})}},async req=>{
  req.requireUser();const b=req.params.businessId,q=req.query;
  return app.db.tx(req.ctx(),async t=>{
   await requireBizRole(t,b,readRoles);
   if(q.conversationId&&!(await t.query('select app.in_conversation($1) ok',[q.conversationId])).rows[0]?.ok)throw notFound('conversation');
   const rows=(await t.query(selectThread+' where i.business_id=$1 and ($2::uuid is null or i.contact_id=$2) and ($3::uuid is null or i.conversation_id=$3) and ($4::text is null or i.status=$4) order by i.updated_at desc,i.id limit 51 offset $5',[b,q.contactId??null,q.conversationId??null,q.status??null,q.offset])).rows;
   return {threads:rows.slice(0,50).map(view),hasMore:rows.length>50};
  });
 });
 app.get('/:businessId/inbox/options',{schema:{tags:['crm'],params:P,querystring:z.object({conversationId:uuid,q:z.string().trim().max(120).optional(),offset:z.coerce.number().int().min(0).max(100000).default(0)})}},async req=>{
  req.requireUser();const b=req.params.businessId,q=req.query;
  return app.db.tx(req.ctx(),async t=>{
   await requireBizRole(t,b,writeRoles);
   if(!(await t.query('select app.in_conversation($1) ok',[q.conversationId])).rows[0]?.ok)throw notFound('conversation');
   const rows=(await t.query(`select c.id,coalesce(nullif(trim(concat_ws(' ',c.first_name,c.last_name)),''),c.email::text,c.phone,'CRM contact') name
    from crm_contacts c where c.business_id=$1 and c.archived_at is null and c.merged_into is null
    and ($3::text is null or concat_ws(' ',c.first_name,c.last_name,c.email::text,c.phone) ilike $3)
    and app.crm_inbox_can_link($1,c.id,$2) order by c.updated_at desc,c.id limit 51 offset $4`,[b,q.conversationId,q.q?'%'+q.q.replace(/[%_]/g,'')+'%':null,q.offset])).rows;
   return {contacts:rows.slice(0,50).map(c=>({id:c.id,name:c.name})),hasMore:rows.length>50};
  });
 });
 app.post('/:businessId/inbox',{schema:{tags:['crm'],params:P,body:z.object({conversationId:uuid,contactId:uuid,confirm:z.literal(true)})}},async(req,reply)=>{
  const a=req.requireUser(),b=req.params.businessId,x=req.body;
  const out=await app.db.tx(req.ctx(),async t=>{
   await requireBizRole(t,b,writeRoles);
   if(!(await t.query('select app.crm_inbox_can_link($1,$2,$3) ok',[b,x.contactId,x.conversationId])).rows[0]?.ok)throw bad('inbox_link_unavailable','Choose an accessible contact and a conversation you participate in. Known member identities must match.');
   const r=(await t.query(`insert into crm_inbox_threads(business_id,conversation_id,contact_id,linked_by)
    values($1,$2,$3,$4) on conflict(business_id,conversation_id,contact_id) do nothing returning id`,[b,x.conversationId,x.contactId,a.userId])).rows[0];
   if(r){await audit(t,{actor:a.userId,action:'crm.inbox.link',targetType:'crm_inbox_thread',targetId:r.id,businessId:b});
    // RR-203: workflows may start when a conversation is linked; the event carries the link only, never message text.
    await emit(t,b,'conversation.applied',{contactId:x.contactId,payload:{threadId:r.id,status:'open'}});return {id:r.id,created:true}}
   const old=(await t.query('select id from crm_inbox_threads where business_id=$1 and conversation_id=$2 and contact_id=$3',[b,x.conversationId,x.contactId])).rows[0];
   if(!old)throw conflict('inbox_link_changed','Refresh and try again.');
   return {id:old.id,created:false};
  });
  return reply.code(out.created?201:200).send(out);
 });
 app.get('/:businessId/inbox/:id',{schema:{tags:['crm'],params:P.extend({id:uuid}),querystring:z.object({offset:z.coerce.number().int().min(0).max(100000).default(0)})}},async req=>{
  req.requireUser();const b=req.params.businessId,id=req.params.id;
  return app.db.tx(req.ctx(),async t=>{
   await requireBizRole(t,b,readRoles);
   const r=(await t.query(selectThread+' where i.business_id=$1 and i.id=$2',[b,id])).rows[0];
   if(!r)throw notFound('CRM inbox thread');
   const notes=(await t.query('select id,author_id,body_enc,created_at from crm_inbox_notes where thread_id=$1 order by created_at desc,id desc limit 51 offset $2',[id,req.query.offset])).rows;
   return {thread:view(r),notes:notes.slice(0,50).map(n=>{let body:string|null=null;try{body=app.crypto.decrypt(n.body_enc,'crm-inbox:'+id)}catch{/* no false plaintext */}return {id:n.id,authorId:n.author_id,body,createdAt:n.created_at}}),hasMore:notes.length>50};
  });
 });
 app.patch('/:businessId/inbox/:id',{schema:{tags:['crm'],params:P.extend({id:uuid}),body:z.object({status})}},async req=>{
  const a=req.requireUser(),b=req.params.businessId,id=req.params.id;
  return app.db.tx(req.ctx(),async t=>{
   await requireBizRole(t,b,writeRoles);
   const r=await threadAccess(t,b,id,true);
   if(r.status!==req.body.status){
    await t.query('update crm_inbox_threads set status=$2 where id=$1',[id,req.body.status]);
    await audit(t,{actor:a.userId,action:'crm.inbox.status',targetType:'crm_inbox_thread',targetId:id,businessId:b,detail:{from:r.status,to:req.body.status}});
   }
   return {status:req.body.status};
  });
 });
 app.post('/:businessId/inbox/:id/notes',{config:{rateLimit:{max:60,timeWindow:'1 minute'}},schema:{tags:['crm'],params:P.extend({id:uuid}),body:z.object({body:z.string().trim().min(1).max(5000),requestKey:z.string().regex(/^[a-zA-Z0-9_-]{16,100}$/)})}},async(req,reply)=>{
  const a=req.requireUser(),b=req.params.businessId,id=req.params.id,x=req.body;
  const out=await app.db.tx(req.ctx(),async t=>{
   await requireBizRole(t,b,writeRoles);
   const thread=await threadAccess(t,b,id,true);
   // The row lock serializes note insertion vs archive, and duplicate requests.
   const prior=(await t.query('select id,author_id,body_enc from crm_inbox_notes where thread_id=$1 and request_key=$2',[id,x.requestKey])).rows[0];
   if(prior){if(prior.author_id!==a.userId||app.crypto.decrypt(prior.body_enc,'crm-inbox:'+id)!==x.body)throw conflict('note_request_key_reused');return {id:prior.id,created:false}}
   if(thread.status==='archived')throw bad('inbox_archived','Reopen the thread before adding a note.');
   const r=(await t.query('insert into crm_inbox_notes(thread_id,author_id,body_enc,request_key) values($1,$2,$3,$4) returning id',[id,a.userId,app.crypto.encrypt(x.body,'crm-inbox:'+id),x.requestKey])).rows[0];
   await t.query('update crm_inbox_threads set updated_at=now() where id=$1',[id]);
   // Internal-only metadata; never insert a message, activity body, notification, workflow or outbound send.
   await audit(t,{actor:a.userId,action:'crm.inbox.note',targetType:'crm_inbox_thread',targetId:id,businessId:b,detail:{noteId:r.id}});
   return {id:r.id,created:true};
  });
  return reply.code(out.created?201:200).send(out);
 });
};
