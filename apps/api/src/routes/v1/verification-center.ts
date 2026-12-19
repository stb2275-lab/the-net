import type {FastifyPluginAsyncZod} from 'fastify-type-provider-zod';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {bad,conflict,forbidden,notFound} from '../../lib/errors.js';
import {requireBizRole,requirePerm} from '../../lib/guard.js';
import {audit} from '../../lib/audit.js';
import {notify} from '../../lib/notify.js';
import {CREDENTIAL_KINDS,REVIEW_METHODS,identityKind,credentialInput,credentialReview,reviewProblem,publicCredentialBadges} from '../../lib/verification.js';
import type {Tx} from '../../db.js';
const uuid=z.string().uuid(),params=z.object({id:uuid}),n=z.coerce.number().int().min(0).max(100000).default(0);
const status=z.enum(['submitted','verified','rejected','expired','withdrawn','revoked','all']).default('submitted');
const choose=z.object({businessId:uuid.optional(),queue:z.enum(['true','false']).default('false').transform(v=>v==='true'),status,offset:n});
const path='/portal/governance?tab=credentials';
const PROBLEM:Record<string,string>={not_pending:'This credential is not waiting for that decision.',verification_method_required:'Pick how the credential was checked. A representative identity is checked by sighting only.',expired:'The credential has expired.',invalid_verification_period:'The verification end date must be within the next 365 days and not after the issuer expiry.'};
async function currentCredential(t:Tx,b:string,id:string,kind:string){
 return (await t.query("select id,app.credential_valid_until(credentials) valid_until from credentials where id=$1 and business_id=$2 and association_id=app.cur_assoc() and kind=$3 and app.credential_current(credentials)",[id,b,kind])).rows[0];
}
const visible=(c:any)=>({id:c.id,businessId:c.business_id,business:c.biz,kind:c.kind,issuer:c.issuer,jurisdiction:c.jurisdiction,scope:c.scope,numberLast4:c.number_last4,expiresOn:c.exp,validUntil:c.valid,expired:c.status==='verified'&&!c.current||c.status==='expired',status:c.status==='verified'&&!c.current?'expired':c.status,recordedStatus:c.status,verifyUrl:c.verify_url,showOnProfile:c.show_on_profile,reviewNote:c.review_note,reviewMethod:c.review_method,reviewedAt:c.reviewed_at,hasEvidence:!!c.evidence_media_id,canManage:!!c.mine,canReview:!!c.can_review});
export const verificationCenterRoutes:FastifyPluginAsyncZod=async app=>{
 app.get('/credentials',{schema:{tags:['governance'],querystring:choose}},async req=>{
  req.requireUser();const q=req.query;
  return app.db.tx(req.ctx(),async t=>{
   if(q.queue)await requirePerm(req,t,'credentials.verify');
   else if(q.businessId){
    const mine=(await t.query('select app.biz_manage($1) mine,app.active_member() active',[q.businessId])).rows[0];
    if(!mine?.mine){
     if(!mine?.active)return {kinds:CREDENTIAL_KINDS,methods:REVIEW_METHODS,credentials:[],hasMore:false};
     const badges=await publicCredentialBadges(t,q.businessId);
     return {kinds:CREDENTIAL_KINDS,methods:REVIEW_METHODS,credentials:badges.map(c=>({...c,businessId:q.businessId,status:'verified',numberLast4:null,expired:false,showOnProfile:true})),hasMore:false};
    }
   }
   const rows=(await t.query(`select c.*,b.display_name biz,app.biz_manage(c.business_id) mine,
    app.has_perm('credentials.verify') and not app.in_biz(c.business_id) and c.created_by<>app.uid() can_review,
    to_char(c.expires_on,'YYYY-MM-DD') exp,to_char(app.credential_valid_until(c),'YYYY-MM-DD') valid,app.credential_current(c) current
    from credentials c join businesses b on b.id=c.business_id
    where c.association_id=app.cur_assoc() and ($1::uuid is null or c.business_id=$1)
    and ($2 or app.biz_manage(c.business_id)) and (not $2 or $3='all' or
       ($3='expired' and (c.status='expired' or c.status='verified' and not app.credential_current(c))) or
       ($3=c.status and ($3<>'verified' or app.credential_current(c))))
    order by c.created_at desc,c.id limit 51 offset $4`,[q.businessId??null,q.queue,q.status,q.offset])).rows;
   return {kinds:CREDENTIAL_KINDS,methods:REVIEW_METHODS,credentials:rows.slice(0,50).map(visible),hasMore:rows.length>50};
  });
 });
 app.get('/credentials/evidence-options',{schema:{tags:['governance'],querystring:z.object({businessId:uuid})}},async req=>{
  req.requireUser();return app.db.tx(req.ctx(),async t=>{
   await requireBizRole(t,req.query.businessId,['owner','manager']);
   const r=await t.query("select id,original_name from media_assets where business_id=$1 and status='ready' and visibility='private' and kind in ('image','document') order by created_at desc limit 100",[req.query.businessId]);
   return {assets:r.rows.map(a=>({id:a.id,name:a.original_name??'Private document'}))};
  });
 });
 app.post('/credentials',{config:{rateLimit:{max:20,timeWindow:'1 hour'}},schema:{tags:['governance'],body:credentialInput}},async(req,reply)=>{
  const user=req.requireUser(),b=req.body;
  const out=await app.db.tx(req.ctx(),async t=>{
   await requireBizRole(t,b.businessId,b.kind===identityKind?['owner']:['owner','manager']);
   if(b.evidenceMediaId&&!(await t.query("select 1 from media_assets where id=$1 and business_id=$2 and visibility='private' and status='ready' and kind in ('image','document') for share",[b.evidenceMediaId,b.businessId])).rowCount)throw bad('invalid_credential_evidence','Choose a scanned, ready private document from your own business.');
   const id=randomUUID();
   await t.query(`insert into credentials(id,business_id,kind,issuer,jurisdiction,scope,number_enc,number_last4,expires_on,verify_url,evidence_media_id,show_on_profile,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[id,b.businessId,b.kind,b.issuer,b.jurisdiction,b.scope,b.number?app.crypto.encrypt(b.number,'cred:'+id):null,b.number?b.number.replace(/[^A-Za-z0-9]/g,'').slice(-4)||null:null,b.expiresOn??null,b.verifyUrl??null,b.evidenceMediaId??null,b.showOnProfile,user.userId]);
   await audit(t,{actor:user.userId,action:'credential.submitted',targetType:'credential',targetId:id,businessId:b.businessId,detail:{kind:b.kind,publicRequested:b.showOnProfile}});
   return {id,status:'submitted'};
  });return reply.code(201).send(out);
 });
 app.get('/credentials/:id/number',{config:{rateLimit:{max:20,timeWindow:'1 hour'}},schema:{tags:['governance'],params}},async(req,reply)=>{
  const user=req.requireUser();reply.header('Cache-Control','no-store');return app.db.tx(req.ctx(),async t=>{
   const c=(await t.query('select id,number_enc,business_id,app.biz_manage(business_id) mine from credentials where id=$1 and association_id=app.cur_assoc()',[req.params.id])).rows[0];
   if(!c)throw notFound('credential');if(!c.mine)await requirePerm(req,t,'credentials.verify');
   await audit(t,{actor:user.userId,action:'credential.number_viewed',targetType:'credential',targetId:c.id,businessId:c.business_id});
   return {number:c.number_enc?app.crypto.decrypt(c.number_enc,'cred:'+c.id):null};
  });
 });
 app.get('/credentials/:id/evidence',{config:{rateLimit:{max:20,timeWindow:'1 hour'}},schema:{tags:['governance'],params}},async(req,reply)=>{
  const user=req.requireUser();reply.header('Cache-Control','no-store');
  return app.db.tx(req.ctx(),async t=>{
   const c=(await t.query('select id,business_id,app.biz_manage(business_id) mine from credentials where id=$1 and association_id=app.cur_assoc()',[req.params.id])).rows[0];
   if(!c)throw notFound('credential');if(!c.mine)await requirePerm(req,t,'credentials.verify');
   const key=(await t.query('select storage_key from app.credential_evidence_key($1)',[c.id])).rows[0]?.storage_key;
   if(!key)throw notFound('private evidence');
   const url=await app.storage.getUrl(key,120,'credential-evidence');
   await audit(t,{actor:user.userId,action:'credential.evidence_viewed',targetType:'credential',targetId:c.id,businessId:c.business_id});
   return {url,expiresIn:120};
  });
 });
 app.post('/credentials/:id/review',{schema:{tags:['governance'],params,body:credentialReview}},async req=>{
  const user=req.requireUser(),b=req.body;return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'credentials.verify');
   const c=(await t.query(`select c.*,to_char(c.expires_on,'YYYY-MM-DD') exp,to_char(app.verification_day(c.association_id),'YYYY-MM-DD') today,app.in_biz(c.business_id) mine from credentials c where c.id=$1 and c.association_id=app.cur_assoc() for update`,[req.params.id])).rows[0];
   if(!c)throw notFound('credential');
   if(c.created_by===user.userId||c.mine)throw forbidden('own_credential','Another reviewer must check this credential.');
   const problem=reviewProblem(c.kind,c.status,b.decision,b.method,c.today,c.exp,b.validUntil);
   if(problem)throw conflict(problem,PROBLEM[problem]);
   if(b.decision==='verified'&&(!c.jurisdiction||!c.scope))throw conflict('credential_incomplete','Submit a new credential with jurisdiction and scope before verification.');
   await t.query(`update credentials set status=$2,review_note=$3,reviewed_by=$4,reviewed_at=now(),review_method=$5,
      review_valid_until=case when $2='verified' then least(expires_on,coalesce($6::date,app.verification_day(association_id)+365)) else null end where id=$1`,[c.id,b.decision,b.note,user.userId,b.method??null,b.validUntil??null]);
   await audit(t,{actor:user.userId,action:'credential.'+b.decision,targetType:'credential',targetId:c.id,businessId:c.business_id,detail:{kind:c.kind,method:b.method??null}});
   await notify(t,{userId:c.created_by,event:'credential.update',title:'Your '+String(c.kind).toLowerCase()+(b.decision==='verified'?' was checked':' was not accepted'),body:'See the result in Governance, Credentials.',link:path,dedupeKey:'cr:'+c.id+':'+b.decision});
   return {ok:true,status:b.decision};
  });
 });
 app.post('/credentials/:id/withdraw',{schema:{tags:['governance'],params}},async req=>{
  const user=req.requireUser();return app.db.tx(req.ctx(),async t=>{
   const c=(await t.query("update credentials set status='withdrawn' where id=$1 and association_id=app.cur_assoc() and app.biz_manage(business_id) and status in ('submitted','verified','expired') returning id,business_id",[req.params.id])).rows[0];
   if(!c)throw notFound('withdrawable credential');
   await audit(t,{actor:user.userId,action:'credential.withdrawn',targetType:'credential',targetId:c.id,businessId:c.business_id});return {ok:true};
  });
 });
 app.get('/business-verification',{schema:{tags:['governance'],querystring:z.object({businessId:uuid.optional(),queue:z.enum(['true','false']).default('false').transform(v=>v==='true'),offset:n})}},async req=>{
  req.requireUser();const q=req.query;return app.db.tx(req.ctx(),async t=>{
   if(q.queue)await requirePerm(req,t,'business.verify');else{if(!q.businessId)throw bad('business_required');await requireBizRole(t,q.businessId,['owner','manager']);}
   const rows=(await t.query(`select r.id,r.business_id,r.legal_name,b.display_name,r.status,r.submitted_at,r.reviewed_at,r.review_note,
      r.identity_credential_id,r.registration_credential_id,
      app.credential_current(i) identity_current,app.credential_current(c) registration_current,
      i.issuer identity_issuer,i.review_method identity_method,c.issuer registration_issuer,c.jurisdiction registration_jurisdiction,c.scope registration_scope,
      (not app.in_biz(r.business_id) and r.applicant_id<>app.uid() and app.has_perm('business.verify')) can_review
      from business_verification_requests r join businesses b on b.id=r.business_id
      join credentials i on i.id=r.identity_credential_id join credentials c on c.id=r.registration_credential_id
      where r.association_id=app.cur_assoc() and ($1::uuid is null or r.business_id=$1) and (not $2 or r.status='submitted') order by r.submitted_at desc,r.id limit 51 offset $3`,[q.businessId??null,q.queue,q.offset])).rows;
   const business=q.businessId&&!q.queue?(await t.query("select app.business_verification_state(id) status,to_char(verification_expires_on,'YYYY-MM-DD') expires,to_char(verification_expires_on-30,'YYYY-MM-DD') renew_from,(app.business_verification_state(id)='verified' and verification_expires_on>current_date+30) renew_later from businesses where id=$1",[q.businessId])).rows[0]:null;
   return {business:business?{status:business.status,expires:business.expires,renewFrom:business.renew_from,canAsk:!business.renew_later}:null,requests:rows.slice(0,50).map(r=>({id:r.id,businessId:r.business_id,business:r.display_name,legalName:r.legal_name,status:r.status,submittedAt:r.submitted_at,reviewedAt:r.reviewed_at,reviewNote:r.review_note,identityCredentialId:r.identity_credential_id,registrationCredentialId:r.registration_credential_id,identityCurrent:r.identity_current,registrationCurrent:r.registration_current,identityIssuer:r.identity_issuer,identityMethod:r.identity_method,registrationIssuer:r.registration_issuer,registrationJurisdiction:r.registration_jurisdiction,registrationScope:r.registration_scope,canReview:r.can_review})),hasMore:rows.length>50};
  });
 });
 app.post('/business-verification',{schema:{tags:['governance'],body:z.object({businessId:uuid,identityCredentialId:uuid,registrationCredentialId:uuid,attest:z.literal(true)})}},async(req,reply)=>{
  const user=req.requireUser(),b=req.body;
  const r=await app.db.tx(req.ctx(),async t=>{
   await requireBizRole(t,b.businessId,['owner']);
   const biz=(await t.query("select id,legal_name,app.business_verification_state(id) verification,to_char(verification_expires_on,'YYYY-MM-DD') expires,(verification_expires_on>current_date+30) early from businesses where id=$1 and association_id=app.cur_assoc() for update",[b.businessId])).rows[0];
   if(!biz)throw notFound('business');
   // RR-221 (click test P3-W06): a verified business asks again only in the last 30 days of its check.
   if(biz.verification==='verified'&&biz.early)throw conflict('already_verified','The business is verified through '+biz.expires+'. You can ask again in the last 30 days before that date.');
   if(!await currentCredential(t,b.businessId,b.identityCredentialId,identityKind)||!await currentCredential(t,b.businessId,b.registrationCredentialId,'Company registration'))throw conflict('verified_credentials_required','A current independently verified representative identity and company registration are required.');
   const existing=(await t.query("select id,identity_credential_id,registration_credential_id from business_verification_requests where business_id=$1 and status='submitted'",[b.businessId])).rows[0];
   if(existing){if(existing.identity_credential_id!==b.identityCredentialId||existing.registration_credential_id!==b.registrationCredentialId)throw conflict('verification_already_pending','A verification request for this business is already waiting for review.');return {id:existing.id,status:'submitted',replay:true}}
   const row=(await t.query(`insert into business_verification_requests(association_id,business_id,applicant_id,legal_name,identity_credential_id,registration_credential_id) values(app.cur_assoc(),$1,$2,$3,$4,$5) returning id`,[b.businessId,user.userId,biz.legal_name,b.identityCredentialId,b.registrationCredentialId])).rows[0];
   if(biz.verification!=='verified')await t.query("update businesses set verification_status='pending',verified_at=null,verified_by=null,verification_expires_on=null,verification_basis_request_id=null where id=$1",[b.businessId]);
   await audit(t,{actor:user.userId,action:'business.verification_requested',targetType:'business_verification',targetId:row.id,businessId:b.businessId});return {id:row.id,status:'submitted',replay:false};
  });return reply.code(r.replay?200:201).send(r);
 });
 app.post('/business-verification/:id/review',{schema:{tags:['governance'],params,body:z.object({decision:z.enum(['verified','rejected']),note:z.string().trim().min(10).max(1000)})}},async req=>{
  const user=req.requireUser(),b=req.body;return app.db.tx(req.ctx(),async t=>{
   await requirePerm(req,t,'business.verify');
   const found=(await t.query('select business_id from business_verification_requests where id=$1 and association_id=app.cur_assoc()',[req.params.id])).rows[0];
   if(!found)throw notFound('business verification');
   const biz=(await t.query('select id,legal_name,app.business_verification_state(id) verification from businesses where id=$1 for update',[found.business_id])).rows[0];
   const r=(await t.query('select *,app.in_biz(business_id) mine from business_verification_requests where id=$1 for update',[req.params.id])).rows[0];
   if(!biz||!r)throw notFound('business verification');
   if(r.mine||r.applicant_id===user.userId)throw forbidden('own_business','Another reviewer must check your own business.');
   if(r.status!=='submitted')throw conflict('already_decided','This request was already decided.');
   if(b.decision==='verified'){
    const identity=await currentCredential(t,biz.id,r.identity_credential_id,identityKind),registration=await currentCredential(t,biz.id,r.registration_credential_id,'Company registration');
    if(!identity||!registration||r.legal_name!==biz.legal_name)throw conflict('verification_basis_changed','The credentials or legal name changed. Reject this request and ask for a fresh submission.');
   }
   await t.query('update business_verification_requests set status=$2,review_note=$3,reviewed_at=now(),reviewed_by=$4 where id=$1',[r.id,b.decision,b.note,user.userId]);
   if(b.decision==='verified')await t.query(`update businesses set verification_status='verified',verified_at=now(),verified_by=$2,verification_basis_request_id=$3,
      verification_expires_on=(select least(app.credential_valid_until(i),app.credential_valid_until(c)) from credentials i,credentials c where i.id=$4 and c.id=$5) where id=$1`,[biz.id,user.userId,r.id,r.identity_credential_id,r.registration_credential_id]);
   else if(biz.verification!=='verified')await t.query("update businesses set verification_status='rejected',verified_at=null,verified_by=null,verification_basis_request_id=null,verification_expires_on=null where id=$1",[biz.id]);
   await audit(t,{actor:user.userId,action:'business.verification_'+b.decision,targetType:'business_verification',targetId:r.id,businessId:biz.id});
   await notify(t,{userId:r.applicant_id,event:'credential.update',title:b.decision==='verified'?'Your business was verified':'Your request to verify the business was not accepted',body:'See the result in Governance, Credentials.',link:path,dedupeKey:'bvr:'+r.id});
   return {ok:true,status:b.decision};
  });
 });
 app.post('/business-verification/:id/withdraw',{schema:{tags:['governance'],params}},async req=>{
  const user=req.requireUser();return app.db.tx(req.ctx(),async t=>{
   const f=(await t.query("select business_id from business_verification_requests where id=$1 and association_id=app.cur_assoc()",[req.params.id])).rows[0];
   if(!f)throw notFound('business verification');await requireBizRole(t,f.business_id,['owner']);
   await t.query('select id from businesses where id=$1 for update',[f.business_id]);
   const r=await t.query("update business_verification_requests set status='withdrawn' where id=$1 and status='submitted' returning id",[req.params.id]);if(!r.rowCount)throw conflict('already_decided','This request was already decided.');
   await t.query("update businesses set verification_status='unverified' where id=$1 and verification_status='pending'",[f.business_id]);
   await audit(t,{actor:user.userId,action:'business.verification_withdrawn',targetType:'business_verification',targetId:req.params.id,businessId:f.business_id});return {ok:true};
  });
 });
};
