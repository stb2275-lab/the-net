import type {FastifyPluginAsyncZod} from 'fastify-type-provider-zod';
import {z} from 'zod';
import {audit} from '../../lib/audit.js';
import {bad,conflict,notFound,forbidden} from '../../lib/errors.js';
import {requireBizRole,requireActiveMember} from '../../lib/guard.js';
import {renderTemplate} from '../../lib/templates.js';
import {unsubscribeToken} from '../../lib/workflows/engine.js';
import {segmentSchema,previewRecipients} from '../../lib/operations/campaign-rehearsal.js';
const P=z.object({businessId:z.string().uuid()});
const I=P.extend({id:z.string().uuid()});
const body=z.object({name:z.string().trim().min(1).max(120),channel:z.enum(['email','sms']),locale:z.enum(['en','es']).default('en'),subject:z.string().trim().max(160).optional(),body:z.string().trim().min(1).max(10000),segment:segmentSchema,campaignId:z.string().uuid().optional()}).superRefine((b,c)=>{if(b.channel==='email'&&!b.subject)c.addIssue({code:'custom',path:['subject'],message:'Email subject is required'});if(b.channel==='sms'&&b.body.length>480)c.addIssue({code:'custom',path:['body'],message:'Text is limited to 480 characters'})});
export const campaignRehearsalRoutes:FastifyPluginAsyncZod=async(app)=>{
 const requireManager=async(t:Parameters<typeof requireBizRole>[0],id:string)=>{await requireBizRole(t,id,['owner','manager']);await requireActiveMember(t);if(!(await t.query('select app.biz_listed($1) ok',[id])).rows[0].ok)throw forbidden('membership_required')};
 const path='/:businessId/marketing/rehearsals';
 app.get(path,{schema:{tags:['crm'],params:P}},async req=>{req.requireUser();return app.db.tx(req.ctx(),async t=>{
  await requireManager(t,req.params.businessId);
  const rows=(await t.query(`select r.*, (select count(*)::int from crm_campaign_rehearsal_contacts c where c.rehearsal_id=r.id and c.outbound_id is not null) held
  from crm_campaign_rehearsals r where business_id=$1 order by created_at desc limit 100`,[req.params.businessId])).rows;
  return {mode:'rehearsal_only',rehearsals:rows.map(r=>({id:r.id,name:r.name,channel:r.channel,locale:r.locale,subject:r.subject,body:r.body,campaignId:r.campaign_id,segment:r.segment,matched:r.matched_count,eligible:r.eligible_count,excluded:r.exclusions,status:r.status,createdAt:r.created_at,recordedAt:r.recorded_at,held:r.held,sent:0}))};
 })});
 app.post(path,{schema:{tags:['crm'],params:P,body}},async(req,reply)=>{const u=req.requireUser(),b=req.body,biz=req.params.businessId;
 const out=await app.db.tx(req.ctx(),async t=>{
  await requireManager(t,biz);
  if(b.campaignId&&!(await t.query('select 1 from crm_campaigns where id=$1 and business_id=$2',[b.campaignId,biz])).rowCount)throw notFound('campaign');
  const p=await previewRecipients(t,biz,b.channel,b.segment);
  const row=(await t.query(`insert into crm_campaign_rehearsals(business_id,campaign_id,created_by,name,channel,locale,subject,body,segment,matched_count,eligible_count,audience_digest,exclusions)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,[biz,b.campaignId??null,u.userId,b.name,b.channel,b.locale,b.subject??null,b.body,JSON.stringify(b.segment),p.matched,p.planned.length,p.digest,JSON.stringify(p.excluded)])).rows[0];
  for(const c of p.planned)await t.query('insert into crm_campaign_rehearsal_contacts(rehearsal_id,contact_id,destination_digest,planned_at) values($1,$2,$3,$4)',[row.id,c.id,c.digest,c.at]);
  await audit(t,{actor:u.userId,action:'crm.campaign_rehearsal_preview',targetType:'crm_campaign_rehearsal',targetId:row.id,businessId:biz,detail:{matched:p.matched,eligible:p.planned.length,sent:0}});
  return {id:row.id,matched:p.matched,eligible:p.planned.length,excluded:p.excluded,mode:'rehearsal_only',sent:0};
 });return reply.code(201).send(out)});
 app.post(path+'/:id/record',{schema:{tags:['crm'],params:I}},async req=>{const u=req.requireUser(),biz=req.params.businessId;return app.db.tx(req.ctx(),async t=>{
  await requireManager(t,biz);
  const r=(await t.query('select * from crm_campaign_rehearsals where id=$1 and business_id=$2 for update',[req.params.id,biz])).rows[0];
  if(!r)throw notFound('rehearsal');
  if(r.status==='recorded')return {id:r.id,held:r.eligible_count,sent:0,mode:'rehearsal_only'};
  if(r.status!=='preview')throw conflict('rehearsal_cancelled');
  if((await t.query("select app.control('communications.paused') paused")).rows[0].paused)throw conflict('communications_paused');
  const p=await previewRecipients(t,biz,r.channel,segmentSchema.parse(r.segment));
  if(p.digest!==r.audience_digest)throw conflict('audience_changed','Permission, audience or sender changed. Cancel and create a new preview.');
  if(!p.planned.length)throw bad('no_eligible_recipients');
  for(const c of p.planned){
   const vars={subject:r.subject??'',body:r.body,sender:r.channel==='sms'?p.sender.sender.slice(0,40):p.sender.sender,address:p.sender.address,unsubscribe:app.cfg.API_PUBLIC_URL.replace(/\/$/,'')+'/v1/crm-public/unsubscribe/'+unsubscribeToken(app.cfg,c.id)};
   const rendered=renderTemplate(r.channel==='email'?'crm_workflow_email':'crm_workflow_sms',r.locale,vars);
   const held=(await t.query('select app.crm_rehearsal_hold($1,$2,$3,$4,$5,$6) id',[r.id,c.id,c.address,rendered.subject||null,rendered.text,c.at])).rows[0].id;
   await t.query('update crm_campaign_rehearsal_contacts set outbound_id=$3,planned_at=$4 where rehearsal_id=$1 and contact_id=$2',[r.id,c.id,held,c.at]);
  }
  await t.query("update crm_campaign_rehearsals set status='recorded',recorded_at=now() where id=$1",[r.id]);
  await audit(t,{actor:u.userId,action:'crm.campaign_rehearsal_recorded',targetType:'crm_campaign_rehearsal',targetId:r.id,businessId:biz,detail:{held:p.planned.length,sent:0}});
  return {id:r.id,held:p.planned.length,sent:0,mode:'rehearsal_only'};
 })});
 app.post(path+'/:id/cancel',{schema:{tags:['crm'],params:I}},async req=>{const u=req.requireUser(),biz=req.params.businessId;return app.db.tx(req.ctx(),async t=>{
  await requireManager(t,biz);const r=(await t.query('select * from crm_campaign_rehearsals where id=$1 and business_id=$2 for update',[req.params.id,biz])).rows[0];
  if(!r)throw notFound('rehearsal');if(r.status==='recorded')throw conflict('already_recorded');
  if(r.status==='preview'){await t.query("update crm_campaign_rehearsals set status='cancelled',cancelled_at=now() where id=$1",[r.id]);await audit(t,{actor:u.userId,action:'crm.campaign_rehearsal_cancelled',targetType:'crm_campaign_rehearsal',targetId:r.id,businessId:biz,detail:{sent:0}})}
  return {id:r.id,cancelled:true,sent:0};
 })});
};
