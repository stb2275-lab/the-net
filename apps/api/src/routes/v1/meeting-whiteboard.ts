import type {FastifyPluginAsyncZod} from 'fastify-type-provider-zod';
import {z} from 'zod';
import {bad,conflict,forbidden,notFound} from '../../lib/errors.js';
import {requireActiveMember,requireBizRole} from '../../lib/guard.js';
import {notify} from '../../lib/notify.js';
import {audit} from '../../lib/audit.js';
import {emit} from '../../lib/workflows/engine.js';
import type {Tx} from '../../db.js';
const uuid=z.string().uuid(),P=z.object({id:uuid});
export function dueDate(value:string,now=Date.now()){const ms=Date.parse(value);if(!Number.isFinite(ms)||ms<=now)throw bad('followup_due_date','Choose a future follow-up deadline.');return new Date(ms).toISOString();}
async function manager(t:Tx,businessId:string|null){
 if(!businessId)throw forbidden('business_board_required','Follow-ups are private to the board’s business.');
 await requireActiveMember(t);
 await requireBizRole(t,businessId,['owner','manager']);
 if(!(await t.query('select app.launch_member($1) ok',[businessId])).rows[0]?.ok)throw forbidden('membership_required');
}
export const meetingWhiteboardRoutes:FastifyPluginAsyncZod=async app=>{
 app.get('/whiteboards/event/:id',{schema:{params:P}},async req=>{
  req.requireUser();return app.db.tx(req.ctx(),async t=>{
   const e=(await t.query('select id,app.event_invite_host(id) host from events where id=$1 and association_id=app.cur_assoc()',[req.params.id])).rows[0];if(!e)throw notFound('event');
   const board=e.host?(await t.query('select id,archived from whiteboards where event_id=$1',[e.id])).rows[0]:null;
   const canContribute=!!(await t.query('select app.meeting_contribution_board($1) is not null ok',[e.id])).rows[0]?.ok;
   return {host:!!e.host,boardId:board?.id??null,archived:!!board?.archived,canContribute};
  });
 });
 app.post('/whiteboards/event/:id',{schema:{params:P}},async(req,reply)=>{
  const a=req.requireUser();const r=await app.db.tx(req.ctx(),async t=>{
   const e=(await t.query('select id,title,organizer_business_id,status,app.event_invite_host(id) host from events where id=$1 and association_id=app.cur_assoc()',[req.params.id])).rows[0];
   if(!e?.host)throw forbidden();
   if(['canceled','suspended'].includes(e.status))throw conflict('event_closed');
   const row=(await t.query(`insert into whiteboards(business_id,event_id,title,created_by) values($1,$2,$3,$4)
    on conflict(event_id) do nothing returning id`,[e.organizer_business_id,e.id,('Meeting: '+e.title).slice(0,120),a.userId])).rows[0];
   if(!row)return {id:(await t.query('select id from whiteboards where event_id=$1',[e.id])).rows[0]?.id};
   await audit(t,{actor:a.userId,action:'whiteboard.meeting.create',targetType:'whiteboard',targetId:row.id,businessId:e.organizer_business_id,detail:{eventId:e.id}});return {id:row.id};
  });return reply.code(201).send(r);
 });
 app.post('/whiteboards/event/:id/contribute',{config:{rateLimit:{max:20,timeWindow:'1 hour'}},schema:{params:P,body:z.object({lane:z.enum(['offers','needs','ideas']),body:z.string().trim().min(1).max(1000),clientKey:uuid,shareWithOrganizer:z.literal(true)})}},async(req,reply)=>{
  req.requireUser();const b=req.body;const r=await app.db.tx(req.ctx(),async t=>{
   const result=(await t.query('select app.meeting_contribute($1,$2,$3,$4) id',[req.params.id,b.lane,b.body,b.clientKey])).rows[0]?.id;
   if(!result)throw forbidden('meeting_contribution_unavailable','Register for an event with an open meeting board.');return {id:result};
  });return reply.code(201).send(r);
 });
 app.get('/whiteboards/:id/followup-options',{schema:{params:P,querystring:z.object({q:z.string().trim().max(100).default('')})}},async req=>{
  req.requireUser();return app.db.tx(req.ctx(),async t=>{
   const w=(await t.query('select business_id,archived from whiteboards where id=$1 and association_id=app.cur_assoc()',[req.params.id])).rows[0];
   if(!w)throw notFound('whiteboard');await manager(t,w.business_id);
   const team=(await t.query(`select bm.user_id id,p.display_name name from business_members bm join public_people p on p.id=bm.user_id
    where bm.business_id=$1 and bm.status='active' and bm.role in ('owner','manager','sales_rep','assistant','finance') order by p.display_name,p.id`,[w.business_id])).rows;
   const contacts=(await t.query(`select id,coalesce(nullif(trim(concat_ws(' ',first_name,last_name)),''),email::text,phone,'Unnamed contact') name
    from crm_contacts where business_id=$1 and archived_at is null and merged_into is null
    and ($2='' or strpos(lower(concat_ws(' ',first_name,last_name,email::text,phone)),lower($2))>0) order by updated_at desc,id limit 100`,[w.business_id,req.query.q])).rows;
   return {team,contacts};
  });
 });
 app.post('/whiteboards/notes/:id/followup',{schema:{params:P,body:z.object({title:z.string().trim().min(1).max(300),assignedTo:uuid,dueAt:z.string().datetime({offset:true}),contactId:uuid.optional()})}},async(req,reply)=>{
  const a=req.requireUser(),b=req.body;
  const result=await app.db.tx(req.ctx(),async t=>{
   const w=(await t.query(`select w.id,w.business_id,w.archived from whiteboards w join whiteboard_notes n on n.board_id=w.id
    where n.id=$1 and w.association_id=app.cur_assoc() for update of w`,[req.params.id])).rows[0];
   if(!w)throw notFound('note');await manager(t,w.business_id);if(w.archived)throw conflict('board_archived');
   const n=(await t.query('select id,followup_task_id from whiteboard_notes where id=$1 and board_id=$2 for update',[req.params.id,w.id])).rows[0];if(!n)throw notFound('note');
   if(n.followup_task_id)return {id:n.followup_task_id,existing:true};
   const due=dueDate(b.dueAt);
   const assignee=(await t.query(`select bm.role from business_members bm join public_people p on p.id=bm.user_id where bm.business_id=$1 and bm.user_id=$2 and bm.status='active'`,[w.business_id,b.assignedTo])).rows[0];
   if(!assignee)throw bad('assignee_not_on_team');
   if(b.contactId){
    const c=(await t.query('select owner_user_id from crm_contacts where id=$1 and business_id=$2 and merged_into is null and archived_at is null',[b.contactId,w.business_id])).rows[0];
    if(!c)throw bad('reference_not_in_business');
    if(assignee.role==='sales_rep'&&c.owner_user_id&&c.owner_user_id!==b.assignedTo)throw bad('contact_not_visible_to_assignee');
   }
   const task=(await t.query(`insert into crm_tasks(business_id,title,due_at,assigned_to,contact_id,origin,dedupe_key,created_by)
    values($1,$2,$3,$4,$5,'whiteboard',$6,$7) returning id`,[w.business_id,b.title,due,b.assignedTo,b.contactId??null,'whiteboard:'+n.id,a.userId])).rows[0];
   await t.query("update whiteboard_notes set followup_task_id=$2,lane='doing' where id=$1",[n.id,task.id]);
   await t.query('update whiteboards set updated_at=now() where id=$1',[w.id]);
   await emit(t,w.business_id,'task.added',{contactId:b.contactId??null,payload:{taskId:task.id,origin:'whiteboard'}});
   await notify(t,{userId:b.assignedTo,event:'whiteboard.followup',title:'A meeting follow-up has been assigned to you',link:'/portal/whiteboard?id='+w.id,dedupeKey:'whiteboard-task:'+task.id});
   await audit(t,{actor:a.userId,action:'whiteboard.followup.create',targetType:'whiteboard',targetId:w.id,businessId:w.business_id,detail:{noteId:n.id,taskId:task.id}});
   return {id:task.id,existing:false};
  });return reply.code(201).send(result);
 });
};
