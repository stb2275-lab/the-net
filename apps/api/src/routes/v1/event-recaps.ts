// Ported from V30 event-recaps.ts. Recaps use photos and videos from the host business media library only; the YouTube and Vimeo
// recording links are left out (Steven, 19 December 2026 02:40 UTC: on-site uploads only).
import type {FastifyPluginAsyncZod} from 'fastify-type-provider-zod';
import {z} from 'zod';
import {bad,forbidden,notFound,conflict} from '../../lib/errors.js';
import {audit} from '../../lib/audit.js';
import type {Tx} from '../../db.js';
const uuid=z.string().uuid();
const P=z.object({id:uuid});
const kind=z.enum(['photo','video','recording']);
const page=z.object({offset:z.coerce.number().int().min(0).max(10000).default(0)});
async function recapContext(t:Tx,id:string){
 const e=(await t.query(`select e.id,e.organizer_business_id,e.visibility,e.status,e.ends_at,e.post_id,app.event_recap_host(e.id) host,
 app.event_recap_staff(e.id) staff,app.event_recap_visible(e.id) visible from events e where e.id=$1`,[id])).rows[0];
 if(!e||(!e.host&&!e.staff&&!e.visible))throw notFound('event recap');return e;
}
async function host(t:Tx,id:string){
 await t.query('select pg_advisory_xact_lock(hashtextextended($1::text,7274))',[id]);
 const e=await recapContext(t,id);if(!e.host)throw forbidden();return e;
}
export const eventRecapRoutes:FastifyPluginAsyncZod=async app=>{
 app.get('/:id/recap',{schema:{tags:['events'],params:P,querystring:page}},async req=>app.db.tx(req.ctx(),async t=>{
  const e=await recapContext(t,req.params.id),manage=e.host||e.staff;
  const media=(await t.query(`select em.asset_id,em.kind,em.caption,em.recap_state,em.rights_confirmed_at,em.removed_reason,
    app.event_recap_asset(em.event_id,em.asset_id,em.kind) eligible,a.original_name
    from event_media em left join media_assets a on a.id=em.asset_id where em.event_id=$1
    and ($2::boolean or (em.recap_state='visible' and em.rights_confirmed_at is not null and app.event_recap_asset(em.event_id,em.asset_id,em.kind)))
    order by em.added_at desc,em.asset_id limit 51 offset $3`,[e.id,manage,req.query.offset])).rows;
  const post=e.visible&&e.post_id?(await t.query("select id from posts where id=$1 and event_id=$2 and status='published'",[e.post_id,e.id])).rows[0]?.id:null;
  return {canManage:!!e.host,canModerate:!!e.staff,visibility:e.visibility,discussionPostId:post??null,
    assets:media.slice(0,50).map(m=>({id:m.asset_id,kind:m.kind,caption:m.caption,state:m.recap_state,confirmed:!!m.rights_confirmed_at,eligible:!!m.eligible,name:manage?m.original_name??null:null,reason:manage?m.removed_reason:null})),hasMore:media.length>50};
 }));
 app.get('/:id/recap/options',{schema:{tags:['events'],params:P,querystring:page.extend({q:z.string().trim().max(100).optional()})}},async req=>{
  req.requireUser();return app.db.tx(req.ctx(),async t=>{
   const e=await recapContext(t,req.params.id);if(!e.host)throw forbidden();
   const rows=(await t.query(`select id,kind,original_name from media_assets where business_id=$1 and status='ready' and visibility=$2 and kind in ('image','video')
    and ($3::text is null or strpos(lower(coalesce(original_name,'')),lower($3))>0)
    order by created_at desc,id limit 51 offset $4`,[e.organizer_business_id,e.visibility,req.query.q??null,req.query.offset])).rows;
   return {assets:rows.slice(0,50).map(x=>({id:x.id,kind:x.kind,name:x.original_name})),hasMore:rows.length>50};
  });
 });
 // Preserve the existing media attachment path, now with rights, ownership and visibility validation.
 app.post('/:id/media',{schema:{tags:['events'],params:P,body:z.object({assetId:uuid,kind,caption:z.string().trim().max(500).default(''),rightsConfirmed:z.literal(true)})}},async(req,reply)=>{
  const a=req.requireUser(),b=req.body;
  const out=await app.db.tx(req.ctx(),async t=>{
   const e=await host(t,req.params.id);
   if(!(await t.query('select app.event_recap_asset($1,$2,$3) ok',[e.id,b.assetId,b.kind])).rows[0]?.ok)throw bad('recap_asset_ineligible','Choose a ready asset owned by the hosting business, matching the event audience and media type.');
   // RR-220: refuse an item THE NET removed before the upsert. Otherwise the update policy (host only while not removed) can raise an
   // RLS error (403) on some Postgres builds instead of skipping the update (409).
   if((await t.query(`select 1 from event_media where event_id=$1 and asset_id=$2 and recap_state='removed'`,[e.id,b.assetId])).rowCount)throw conflict('recap_removed');
   const r=await t.query(`insert into event_media(event_id,asset_id,kind,caption,rights_confirmed_by,rights_confirmed_at)
    values($1,$2,$3,$4,$5,now()) on conflict(event_id,asset_id) do update set kind=excluded.kind,caption=excluded.caption,
    rights_confirmed_by=excluded.rights_confirmed_by,rights_confirmed_at=excluded.rights_confirmed_at,recap_state='visible',removed_reason=null
    where event_media.recap_state<>'removed' returning asset_id`,[e.id,b.assetId,b.kind,b.caption,a.userId]);
   if(!r.rowCount)throw conflict('recap_removed');
   await audit(t,{actor:a.userId,action:'event.recap.asset',targetType:'event',targetId:e.id,businessId:e.organizer_business_id,detail:{assetId:b.assetId,kind:b.kind}});
   return {id:b.assetId};
  });return reply.code(201).send(out);
 });
 app.post('/:id/recap/:type/:itemId/remove',{schema:{tags:['events'],params:P.extend({type:z.enum(['asset']),itemId:uuid}),body:z.object({reason:z.string().trim().min(3).max(500),moderation:z.boolean().default(false)})}},async req=>{
  const a=req.requireUser(),b=req.body;
  return app.db.tx(req.ctx(),async t=>{
   await t.query('select pg_advisory_xact_lock(hashtextextended($1::text,7274))',[req.params.id]);
   const e=await recapContext(t,req.params.id);
   if(b.moderation){if(!e.staff||!a.mfa)throw forbidden()}else if(!e.host)throw forbidden();
   const table='event_media',id='asset_id';
   const result=await t.query(`update ${table} set recap_state=$3,removed_reason=$4 where event_id=$1 and ${id}=$2 and recap_state<>'removed' returning ${id}`,[e.id,req.params.itemId,b.moderation?'removed':'withdrawn',b.reason]);
   if(!result.rowCount)throw notFound('recap item');
   await audit(t,{actor:a.userId,action:b.moderation?'event.recap.moderated':'event.recap.withdrawn',targetType:'event',targetId:e.id,businessId:e.organizer_business_id,detail:{itemId:req.params.itemId,kind:req.params.type,reason:b.reason}});
   return {ok:true};
  });
 });
};
