import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, notFound, forbidden, conflict } from '../../lib/errors.js';
import { requireActiveMember, requireBizRole, requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';
import { award } from './classroom.js';

// Spotlight interviews and Spotlight of the Month, the content library, the share scoreboard, sponsors, collaboration rooms and monthly pairings.
const uuid = z.string().uuid();
const month = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])(-01)?$/).transform(v => v.length === 7 ? v + '-01' : v);
const https = z.string().regex(/^https:\/\//).max(500);
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant'];
async function leadsOf(t: Tx, b: string) { return (await t.query('select * from app.biz_leads($1) as u', [b])).rows.map(r => r.u as string); }

export const spotlightRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---------------------------------------------------------------- interviews
  const ivView = (r: any) => ({ id: r.id, business: { id: r.business_id, name: r.display_name, slug: r.slug }, preferredMonth: r.preferred_month, topics: r.topics, status: r.status,
    scheduledAt: r.scheduled_at, location: r.location, prepNotes: r.prep_notes, consented: !!r.honoree_consent_at, createdAt: r.created_at });
  app.post('/interviews', { config: { rateLimit: { max: 5, timeWindow: '1 day' } }, schema: { tags: ['spotlight'], body: z.object({ businessId: uuid, preferredMonth: month, topics: z.string().trim().min(5).max(2000) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ['owner', 'manager']);
      if ((await t.query(`select 1 from spotlight_interviews where business_id = $1 and status in ('requested','scheduled','recorded')`, [b.businessId])).rowCount) throw bad('interview_open', 'Your business already has an interview in progress.');
      return (await t.query('insert into spotlight_interviews(business_id, user_id, preferred_month, topics) values ($1,$2,$3,$4) returning id', [b.businessId, a.userId, b.preferredMonth, b.topics])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.get('/interviews', { schema: { tags: ['spotlight'], querystring: z.object({ businessId: uuid.optional(), status: z.string().max(20).optional() }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      if (q.businessId) await requireBizRole(t, q.businessId, ANY_ROLE); else await requirePerm(req, t, 'spotlight.manage');
      const rows = (await t.query(`select i.*, b.display_name, b.slug from spotlight_interviews i join businesses b on b.id = i.business_id
        where ($1::uuid is null or i.business_id = $1) and ($2::text is null or i.status = $2) order by i.preferred_month, i.created_at limit 300`, [q.businessId ?? null, q.status ?? null])).rows;
      return { interviews: rows.map(ivView) };
    });
  });
  // The Spotlight team schedules and records; the member consents before anything recorded can be published.
  app.post('/interviews/:id', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['schedule', 'recorded', 'decline', 'cancel', 'consent']),
    scheduledAt: z.string().datetime({ offset: true }).optional(), location: z.string().max(300).optional(), prepNotes: z.string().max(4000).optional() }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const i = (await t.query('select * from spotlight_interviews where id = $1 for update', [req.params.id])).rows[0];
      if (!i) throw notFound('interview');
      if (b.action === 'consent' || b.action === 'cancel') {
        await requireBizRole(t, i.business_id, ['owner']);
        if (b.action === 'consent') { if (i.status !== 'recorded') throw bad('not_recorded'); await t.query(`update spotlight_interviews set honoree_consent_at = now(), status = 'approved' where id = $1`, [i.id]); }
        else { if (!['requested', 'scheduled'].includes(i.status)) throw bad('not_open'); await t.query(`update spotlight_interviews set status = 'canceled' where id = $1`, [i.id]); }
        return { ok: true };
      }
      await requirePerm(req, t, 'spotlight.manage');
      if (!['requested','scheduled'].includes(i.status)) throw bad('not_open');
      if (b.action === 'schedule') {
        if (!b.scheduledAt) throw bad('time_required');
        await t.query(`update spotlight_interviews set status = 'scheduled', scheduled_at = $2, location = $3, prep_notes = coalesce($4, prep_notes) where id = $1`, [i.id, b.scheduledAt, b.location ?? null, b.prepNotes ?? null]);
      } else if (b.action === 'recorded') { if (i.status !== 'scheduled') throw bad('not_scheduled'); await t.query(`update spotlight_interviews set status = 'recorded' where id = $1`, [i.id]); }
      else await t.query(`update spotlight_interviews set status = 'declined' where id = $1`, [i.id]);
      for (const u of await leadsOf(t, i.business_id)) await notify(t, { userId: u, event: 'spotlight.update', title: `Your Spotlight interview is ${b.action === 'recorded' ? 'recorded and waiting for your approval' : b.action === 'schedule' ? 'scheduled' : 'declined'}`, link: '/portal/interviews', dedupeKey: `si:${i.id}:${b.action}:${Date.now()}:${u}` });
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- Spotlight of the Month
  const fView = (f: any) => ({ id: f.id, month: f.month, headline: f.headline, story: f.story, videoUrl: f.video_url, status: f.status, publishedAt: f.published_at,
    business: { id: f.business_id, name: f.display_name, slug: f.slug, city: f.city } });
  app.get('/features', { schema: { tags: ['spotlight'], querystring: z.object({ limit: z.coerce.number().int().min(1).max(60).default(12) }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const rows = (await t.query(`select f.*, b.display_name, b.slug, b.city from spotlight_features f join businesses b on b.id = f.business_id where f.status = 'published' and f.interview_id is not null and app.biz_listed(f.business_id) and f.month <= date_trunc('month',now() at time zone 'America/Chicago')::date order by f.month desc limit $1`, [req.query.limit])).rows;
      return { features: rows.map(fView) };
    });
  });
  app.post('/features', { schema: { tags: ['spotlight'], body: z.object({ month, businessId: uuid, interviewId: uuid.optional(), headline: z.string().trim().min(5).max(160),
    story: z.string().trim().min(20).max(8000), videoUrl: https.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage');
      if (!(await t.query('select app.biz_listed($1) x', [b.businessId])).rows[0].x) throw bad('not_active_member', 'Spotlight of the Month goes to an active member business.');
      if ((await t.query('select 1 from spotlight_features where month = $1', [b.month])).rowCount) throw bad('month_taken', 'That month already has a Spotlight.');
      if (!b.interviewId || !(await t.query('select 1 from spotlight_interviews where id=$1 and business_id=$2',[b.interviewId,b.businessId])).rowCount) throw bad('interview_required');
      return (await t.query(`insert into spotlight_features(month, business_id, interview_id, headline, story, video_url, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [b.month, b.businessId, b.interviewId ?? null, b.headline, b.story, b.videoUrl ?? null, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/features/:id/publish', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ publish: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.publish');
      const f = (await t.query('select * from spotlight_features where id = $1', [req.params.id])).rows[0];
      if (!f) throw notFound('feature');
      if (req.body.publish) {
        if (!f.interview_id) throw bad('consent_required');
        const iv = (await t.query("select honoree_consent_at from spotlight_interviews where id = $1 and business_id = $2 and status = 'approved' for update", [f.interview_id, f.business_id])).rows[0];
        if (!iv?.honoree_consent_at) throw bad('consent_required', 'The member has not approved the recorded interview yet.');
      }
      await t.query(`update spotlight_features set status = $2, published_at = case when $2 = 'published' then now() else published_at end where id = $1`, [f.id, req.body.publish ? 'published' : 'withdrawn']);
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- content library
  const liView = (i: any) => ({ id: i.id, kind: i.kind, title: i.title, url: i.url, caption: i.caption, approved: !!i.approved_at, public: !!i.public_at,
    takenDown: i.taken_down_at ? { at: i.taken_down_at, reason: i.taken_down_reason } : null, business: { id: i.business_id, name: i.display_name, slug: i.slug }, createdAt: i.created_at });
  app.get('/library', { schema: { tags: ['spotlight'], querystring: z.object({ businessId: uuid.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const rows = (await t.query(`select i.*, b.display_name, b.slug from library_items i join businesses b on b.id = i.business_id where ($1::uuid is null or i.business_id = $1) order by i.created_at desc limit 300`, [req.query.businessId ?? null])).rows;
      return { items: rows.map(liView) };
    });
  });
  app.post('/library', { schema: { tags: ['spotlight'], body: z.object({ businessId: uuid, kind: z.enum(['clip', 'photo', 'story', 'quote', 'graphic']), title: z.string().trim().min(3).max(160),
    url: https, caption: z.string().max(1000).optional(), featureId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const own = (await t.query('select app.in_biz($1) x', [b.businessId])).rows[0].x;
      if (!own) await requirePerm(req, t, 'spotlight.manage');
      // Items a business adds about itself are approved by that act; items the Spotlight team adds wait for the business.
      // Clips post to the Event Gallery right away with no approval step (Steven 2026-12-16); administrators can take one down afterwards.
      if (b.kind === 'clip' && (await t.query('select app.gallery_restricted($1) x', [b.businessId])).rows[0].x) throw forbidden('gallery_restricted', 'This business is restricted from posting clips. Contact the membership office.');
      const r = (await t.query(`insert into library_items(business_id, kind, title, url, caption, feature_id, created_by, approved_at, public_at) values ($1,$2,$3,$4,$5,$6,$7, case when $8 then now() end, case when $2 = 'clip' then now() end) returning id`,
        [b.businessId, b.kind, b.title, b.url, b.caption ?? null, b.featureId ?? null, a.userId, own])).rows[0];
      if (!own) for (const u of await leadsOf(t, b.businessId)) await notify(t, { userId: u, event: 'library.approval', title: 'New Spotlight material is waiting for your approval', body: b.title, link: '/portal/library', dedupeKey: 'li:' + r.id + ':' + u });
      return r;
    });
    return reply.code(201).send(out);
  });
  // Public: the newest posted clips, for the Event Gallery. Taken down clips are left out.
  app.get('/clips', { schema: { tags: ['spotlight'], querystring: z.object({ limit: z.coerce.number().int().min(1).max(12).default(3) }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const rows = (await t.query(`select i.id, i.title, i.url, i.caption, i.public_at, b.display_name, b.slug from library_items i join businesses b on b.id = i.business_id
      where i.public_at is not null and i.kind = 'clip' and i.taken_down_at is null and app.biz_listed(i.business_id) order by i.public_at desc limit $1`, [req.query.limit])).rows;
    return { clips: rows.map(r => ({ id: r.id, title: r.title, url: r.url, caption: r.caption, business: { name: r.display_name, slug: r.slug } })) };
  }));
  app.post('/library/:id/public', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ show: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const i = (await t.query('select * from library_items where id = $1', [req.params.id])).rows[0];
      if (!i) throw notFound('item');
      await requireBizRole(t, i.business_id, ['owner', 'manager']);
      if (req.body.show && i.kind !== 'clip') throw bad('not_a_clip', 'Only a clip can be shown in the Event Gallery.');
      if (req.body.show && i.taken_down_at) throw forbidden('taken_down', 'An administrator took this clip down.');
      if (req.body.show && (await t.query('select app.gallery_restricted($1) x', [i.business_id])).rows[0].x) throw forbidden('gallery_restricted', 'This business is restricted from posting clips.');
      await t.query('update library_items set public_at = case when $2 then now() else null end where id = $1', [i.id, req.body.show]);
      return { ok: true };
    });
  });
  // ---------------------------------------------------------------- Event Gallery moderation (content.moderate)
  app.get('/gallery/moderation', { schema: { tags: ['spotlight'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      const clips = (await t.query(`select i.*, b.display_name, b.slug from library_items i join businesses b on b.id = i.business_id where i.kind = 'clip' and i.public_at is not null order by i.public_at desc limit 200`)).rows;
      const restr = (await t.query(`select r.id, r.business_id, r.reason, r.restricted_at, b.display_name from gallery_restrictions r join businesses b on b.id = r.business_id where r.lifted_at is null order by r.restricted_at desc`)).rows;
      const log = (await t.query(`select l.action, l.reason, l.at, p.display_name actor, coalesce(b.display_name, ib.display_name) business, i.title from library_moderation_log l
        left join public_people p on p.id = l.actor_id left join businesses b on b.id = l.business_id left join library_items i on i.id = l.item_id left join businesses ib on ib.id = i.business_id order by l.at desc limit 100`)).rows;
      return { clips: clips.map(liView), restrictions: restr.map(x => ({ id: x.id, businessId: x.business_id, business: x.display_name, reason: x.reason, at: x.restricted_at })),
        log: log.map(x => ({ action: x.action, reason: x.reason, at: x.at, by: x.actor, business: x.business, clip: x.title })) };
    });
  });
  app.post('/gallery/clips/:id/take-down', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      const i = (await t.query(`update library_items set taken_down_at = now(), taken_down_by = $2, taken_down_reason = $3 where id = $1 and kind = 'clip' and taken_down_at is null returning id, business_id, title`, [req.params.id, a.userId, req.body.reason])).rows[0];
      if (!i) throw notFound('clip');
      await t.query(`insert into library_moderation_log(item_id, actor_id, action, reason) values ($1,$2,'take_down',$3)`, [i.id, a.userId, req.body.reason]);
      for (const u of await leadsOf(t, i.business_id)) await notify(t, { userId: u, event: 'gallery.moderation', title: 'A clip was taken down from the Event Gallery', body: `${i.title}: ${req.body.reason}`, link: '/portal/library', dedupeKey: `gtd:${i.id}:${u}` });
      return { ok: true };
    });
  });
  app.post('/gallery/clips/:id/restore', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      const i = (await t.query(`update library_items set taken_down_at = null, taken_down_by = null, taken_down_reason = null where id = $1 and taken_down_at is not null returning id`, [req.params.id])).rows[0];
      if (!i) throw notFound('clip');
      await t.query(`insert into library_moderation_log(item_id, actor_id, action, reason) values ($1,$2,'restore',$3)`, [i.id, a.userId, req.body.reason]);
      return { ok: true };
    });
  });
  app.post('/gallery/restrictions', { schema: { tags: ['spotlight'], body: z.object({ businessId: uuid, reason: z.string().trim().min(5).max(500) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      if ((await t.query('select app.gallery_restricted($1) x', [req.body.businessId])).rows[0].x) throw conflict('already_restricted', 'This business is already restricted from posting clips.');
      const r = (await t.query(`insert into gallery_restrictions(business_id, reason, restricted_by) values ($1,$2,$3) returning id`, [req.body.businessId, req.body.reason, a.userId])).rows[0];
      await t.query(`insert into library_moderation_log(business_id, actor_id, action, reason) values ($1,$2,'restrict',$3)`, [req.body.businessId, a.userId, req.body.reason]);
      for (const u of await leadsOf(t, req.body.businessId)) await notify(t, { userId: u, event: 'gallery.moderation', title: 'Your business is restricted from posting clips', body: req.body.reason, link: '/portal/library', dedupeKey: `grs:${r.id}:${u}` });
      return r;
    });
    return reply.code(201).send(out);
  });
  app.post('/gallery/restrictions/:id/lift', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      const r = (await t.query(`update gallery_restrictions set lifted_at = now(), lifted_by = $2, lift_reason = $3 where id = $1 and lifted_at is null returning business_id`, [req.params.id, a.userId, req.body.reason])).rows[0];
      if (!r) throw notFound('restriction');
      await t.query(`insert into library_moderation_log(business_id, actor_id, action, reason) values ($1,$2,'lift',$3)`, [r.business_id, a.userId, req.body.reason]);
      return { ok: true };
    });
  });
  app.post('/library/:id/approve', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ approve: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const i = (await t.query('select * from library_items where id = $1', [req.params.id])).rows[0];
      if (!i) throw notFound('item');
      await requireBizRole(t, i.business_id, ['owner', 'manager']);
      if (req.body.approve) await t.query('update library_items set approved_at = now() where id = $1', [i.id]);
      else await t.query('delete from library_items where id = $1', [i.id]);
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- share scoreboard
  // A share counts when a member records the public link of the post. THE NET feed reposts of a member's post count automatically.
  app.post('/shares', { config: { rateLimit: { max: 60, timeWindow: '1 hour' } }, schema: { tags: ['spotlight'], body: z.object({ businessId: uuid, featuredBusinessId: uuid,
    platform: z.enum(['linkedin', 'facebook', 'instagram', 'x', 'tiktok', 'youtube', 'email', 'other']), url: https, itemId: uuid.optional(),
    reach: z.number().int().min(0).max(1_000_000_000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.businessId === b.featuredBusinessId) throw bad('own_business', 'Shares count when you feature another member.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ANY_ROLE);
      if ((await t.query('select 1 from shares where business_id = $1 and url = $2', [b.businessId, b.url])).rowCount) throw bad('already_recorded');
      const s = (await t.query(`insert into shares(business_id, user_id, featured_business_id, platform, url, item_id, reach, reach_updated_at) values ($1,$2,$3,$4,$5,$6,$7, case when $7::int is null then null else now() end) returning id`,
        [b.businessId, a.userId, b.featuredBusinessId, b.platform, b.url, b.itemId ?? null, b.reach ?? null])).rows[0];
      await award(t, a.userId, 'share_recorded', s.id);
      return s;
    });
    return reply.code(201).send(out);
  });
  // Reach is the number the platform shows on the post, entered by the member who posted it. It can be updated as the post keeps reaching people.
  app.patch('/shares/:id', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ reach: z.number().int().min(0).max(1_000_000_000) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query('update shares set reach = $2, reach_updated_at = now() where id = $1 returning id', [req.params.id, req.body.reach]);
      if (!r.rowCount) throw notFound('share');
      return { ok: true };
    });
  });
  app.get('/shares', { schema: { tags: ['spotlight'], querystring: z.object({ businessId: uuid, direction: z.enum(['given', 'received']).default('given'), limit: z.coerce.number().int().min(1).max(100).default(50) }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, q.businessId, ANY_ROLE);
      const col = q.direction === 'given' ? 's.business_id' : 's.featured_business_id';
      const r = (await t.query(`select s.*, gb.display_name giver, fb.display_name featured from shares s join businesses gb on gb.id = s.business_id join businesses fb on fb.id = s.featured_business_id
        where ${col} = $1 order by s.created_at desc limit $2`, [q.businessId, q.limit])).rows;
      return { shares: r.map(x => ({ id: x.id, giver: { businessId: x.business_id, name: x.giver }, featured: { businessId: x.featured_business_id, name: x.featured },
        platform: x.platform, url: x.url, reach: x.reach, reachUpdatedAt: x.reach_updated_at, createdAt: x.created_at, mine: q.direction === 'given' })) };
    });
  });
  app.get('/scoreboard', { schema: { tags: ['spotlight'], querystring: z.object({ month: month.optional(), businessId: uuid.optional() }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    const m = q.month ?? new Date().toISOString().slice(0, 8) + '01';
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const rows = (await t.query(`with s as (
          select business_id, featured_business_id, 'link' src from shares where created_at >= $1::date and created_at < ($1::date + interval '1 month')
          union all
          select p.business_id, o.business_id, 'feed' from posts p join posts o on o.id = coalesce(p.repost_of, p.quote_of)
          where p.business_id is not null and o.business_id is not null and p.business_id <> o.business_id and p.status = 'published'
            and p.published_at >= $1::date and p.published_at < ($1::date + interval '1 month'))
        select b.id, b.display_name, b.slug, count(*)::int given, count(distinct s.featured_business_id)::int members_featured,
          (select count(*)::int from s s2 where s2.featured_business_id = b.id) received
        from s join businesses b on b.id = s.business_id group by b.id order by given desc, members_featured desc limit 50`, [m])).rows;
      let mine = null;
      if (q.businessId) {
        await requireBizRole(t, q.businessId, ANY_ROLE);
        const r = (await t.query(`select count(*)::int given, count(distinct featured_business_id)::int featured, coalesce(sum(reach), 0)::bigint reach from shares where business_id = $1 and created_at >= $2::date and created_at < ($2::date + interval '1 month')`, [q.businessId, m])).rows[0];
        const f = (await t.query(`select count(*)::int n from posts p join posts o on o.id = coalesce(p.repost_of, p.quote_of) where p.business_id = $1 and o.business_id is not null and o.business_id <> $1
          and p.published_at >= $2::date and p.published_at < ($2::date + interval '1 month')`, [q.businessId, m])).rows[0];
        const rec = (await t.query(`select count(*)::int n, coalesce(sum(reach), 0)::bigint reach from shares where featured_business_id = $1 and created_at >= $2::date and created_at < ($2::date + interval '1 month')`, [q.businessId, m])).rows[0];
        mine = { given: r.given + f.n, membersFeatured: r.featured, received: rec.n, goal: 3, reachGiven: Number(r.reach), reachReceived: Number(rec.reach) };
      }
      return { month: m, leaders: rows.map(r => ({ businessId: r.id, name: r.display_name, slug: r.slug, given: r.given, membersFeatured: r.members_featured, received: r.received })), mine };
    });
  });

  // ---------------------------------------------------------------- sponsors
  app.get('/sponsors/tiers', { schema: { tags: ['sponsors'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const r = (await t.query('select * from sponsor_tiers where active order by rank, name')).rows;
    return { tiers: r.map(x => ({ id: x.id, key: x.key, name: x.name, priceCents: x.price_cents == null ? null : Number(x.price_cents), interval: x.interval, benefits: x.benefits })) };
  }));
  app.get('/sponsors/current', { schema: { tags: ['sponsors'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const r = (await t.query(`select b.display_name, b.slug, st.name tier, st.key tier_key, st.rank from sponsor_applications a join businesses b on b.id = a.business_id join sponsor_tiers st on st.id = a.tier_id
      where a.status = 'approved' and (a.starts_on is null or a.starts_on <= current_date) and (a.ends_on is null or a.ends_on >= current_date) order by st.rank, b.display_name`)).rows;
    return { sponsors: r.map(x => ({ name: x.display_name, slug: x.slug, tier: x.tier, tierKey: x.tier_key })) };
  }));
  app.post('/sponsors/tiers', { schema: { tags: ['sponsors'], body: z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{1,29}$/), name: z.string().min(2).max(60), rank: z.number().int().default(100),
    priceCents: z.number().int().min(0).optional(), interval: z.enum(['month', 'quarter', 'year', 'event']).optional(), benefits: z.array(z.string().max(200)).max(20).default([]) }) } }, async (req, reply) => {
    req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      return (await t.query(`insert into sponsor_tiers(key, name, rank, price_cents, interval, benefits) values ($1,$2,$3,$4,$5,$6) returning id`, [b.key, b.name, b.rank, b.priceCents ?? null, b.interval ?? null, b.benefits])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/sponsors/applications', { schema: { tags: ['sponsors'], body: z.object({ businessId: uuid, tierId: uuid, message: z.string().max(2000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b.businessId, ['owner', 'manager']);
      if ((await t.query(`select 1 from sponsor_applications where business_id = $1 and status = 'pending'`, [b.businessId])).rowCount) throw bad('application_pending');
      return (await t.query('insert into sponsor_applications(business_id, user_id, tier_id, message) values ($1,$2,$3,$4) returning id', [b.businessId, a.userId, b.tierId, b.message ?? null])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.get('/sponsors/applications', { schema: { tags: ['sponsors'], querystring: z.object({ businessId: uuid.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (req.query.businessId) await requireBizRole(t, req.query.businessId, ANY_ROLE); else await requirePerm(req, t, 'sponsors.manage');
      const r = (await t.query(`select a.*, b.display_name, st.name tier from sponsor_applications a join businesses b on b.id = a.business_id join sponsor_tiers st on st.id = a.tier_id
        where ($1::uuid is null or a.business_id = $1) order by a.created_at desc limit 200`, [req.query.businessId ?? null])).rows;
      return { applications: r.map(x => ({ id: x.id, business: x.display_name, tier: x.tier, message: x.message, status: x.status, startsOn: x.starts_on, endsOn: x.ends_on, decisionNote: x.decision_note, createdAt: x.created_at })) };
    });
  });
  // Approval places the sponsor on the site. No payment is taken here; sponsor billing stays off until merchant terms are approved.
  app.post('/sponsors/applications/:id/decision', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['approved', 'declined', 'ended']),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), note: z.string().min(3).max(500) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const s = (await t.query(`update sponsor_applications set status = $2, starts_on = coalesce($3, starts_on), ends_on = coalesce($4, ends_on), decided_by = $5, decided_at = now(), decision_note = $6
        where id = $1 returning business_id`, [req.params.id, b.decision, b.startsOn ?? null, b.endsOn ?? null, a.userId, b.note])).rows[0];
      if (!s) throw notFound('application');
      for (const u of await leadsOf(t, s.business_id)) await notify(t, { userId: u, event: 'sponsor.decision', title: `Your sponsorship was ${b.decision}`, body: b.note, link: '/portal/sponsors', dedupeKey: `sp:${req.params.id}:${b.decision}:${u}` });
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- collaboration rooms
  const enc = (room: string, body: string) => app.crypto.encrypt(body, 'room:' + room);
  const dec = (room: string, blob: string) => { try { return app.crypto.decrypt(blob, 'room:' + room); } catch { return null; } };
  app.get('/rooms', { schema: { tags: ['rooms'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`select r.*, i.name_en industry, (select count(*)::int from collab_room_members m where m.room_id = r.id) members, app.room_member(r.id) joined
        from collab_rooms r left join industries i on i.id = r.industry_id where r.status = 'active' order by joined desc, r.created_at desc limit 200`)).rows;
      return { rooms: r.map(x => ({ id: x.id, name: x.name, kind: x.kind, industry: x.industry, description: x.description, members: x.members, joined: x.joined, openToJoin: x.open_to_join })), me: a.userId };
    });
  });
  app.post('/rooms', { schema: { tags: ['rooms'], body: z.object({ name: z.string().trim().min(3).max(120), kind: z.enum(['industry', 'project']), industryId: z.number().int().optional(),
    description: z.string().max(2000).optional(), openToJoin: z.boolean().default(true), businessId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const r = (await t.query('insert into collab_rooms(name, kind, industry_id, description, open_to_join, created_by) values ($1,$2,$3,$4,$5,$6) returning id', [b.name, b.kind, b.industryId ?? null, b.description ?? null, b.openToJoin, a.userId])).rows[0];
      await t.query(`insert into collab_room_members(room_id, user_id, business_id, role) values ($1,$2,$3,'host')`, [r.id, a.userId, b.businessId ?? null]);
      return r;
    });
    return reply.code(201).send(out);
  });
  app.post('/rooms/:id/join', { schema: { tags: ['rooms'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid.optional(), leave: z.boolean().default(false) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (req.body.leave) { await t.query('delete from collab_room_members where room_id = $1 and user_id = $2', [req.params.id, a.userId]); return { ok: true }; }
      await requireActiveMember(t);
      const r = (await t.query('select * from collab_rooms where id = $1', [req.params.id])).rows[0];
      if (!r) throw notFound('room');
      if (!r.open_to_join) throw forbidden('invite_only', 'This room is by invitation.');
      await t.query('insert into collab_room_members(room_id, user_id, business_id) values ($1,$2,$3) on conflict do nothing', [r.id, a.userId, req.body.businessId ?? null]);
      return { ok: true };
    });
  });
  app.get('/rooms/:id', { schema: { tags: ['rooms'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select * from collab_rooms where id = $1', [req.params.id])).rows[0];
      if (!r) throw notFound('room');
      if (!(await t.query('select app.room_member($1) x', [r.id])).rows[0].x) throw forbidden('join_first', 'Join the room to read it.');
      const m = (await t.query(`select m.role, p.display_name, b.display_name biz, b.slug from collab_room_members m join public_people p on p.id = m.user_id left join businesses b on b.id = m.business_id where m.room_id = $1 order by m.joined_at`, [r.id])).rows;
      const posts = (await t.query(`select x.*, p.display_name from collab_room_posts x join public_people p on p.id = x.user_id where x.room_id = $1 order by x.created_at desc limit 200`, [r.id])).rows;
      return { room: { id: r.id, name: r.name, kind: r.kind, description: r.description }, members: m.map(x => ({ name: x.display_name, business: x.biz, slug: x.slug, role: x.role })),
        posts: posts.reverse().map(x => ({ id: x.id, author: x.display_name, body: dec(r.id, x.body_enc), createdAt: x.created_at })) };
    });
  });
  app.post('/rooms/:id/posts', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['rooms'], params: z.object({ id: uuid }), body: z.object({ body: z.string().trim().min(1).max(4000) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.room_member($1) x', [req.params.id])).rows[0].x) throw forbidden('join_first');
      return (await t.query('insert into collab_room_posts(room_id, user_id, body_enc) values ($1,$2,$3) returning id', [req.params.id, a.userId, enc(req.params.id, req.body.body)])).rows[0];
    });
    return reply.code(201).send(out);
  });

  // ---------------------------------------------------------------- monthly pairings
  // Pairs active member businesses that were not paired with each other in the previous six months. Each pair gets a private room.
  app.post('/pairings/generate', { schema: { tags: ['rooms'], body: z.object({ month }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      if ((await t.query('select 1 from pairings where month = $1', [req.body.month])).rowCount) throw bad('month_done', 'Pairings for that month already exist.');
      const biz = (await t.query(`select b.id, b.display_name from businesses b where app.biz_listed(b.id) order by md5(b.id::text || $1)`, [req.body.month])).rows as { id: string; display_name: string }[];
      const recent = new Set((await t.query(`select business_a || ':' || business_b k from pairings where month >= ($1::date - interval '6 months')`, [req.body.month])).rows.map(r => r.k));
      const used = new Set<string>(); const pairs: [typeof biz[0], typeof biz[0]][] = [];
      for (const x of biz) {
        if (used.has(x.id)) continue;
        const y = biz.find(z => z.id !== x.id && !used.has(z.id) && !recent.has([x.id, z.id].sort().join(':')));
        if (!y) continue;
        used.add(x.id); used.add(y.id); pairs.push(x.id < y.id ? [x, y] : [y, x]);
      }
      for (const [x, y] of pairs) {
        const room = (await t.query(`insert into collab_rooms(name, kind, description, open_to_join, created_by) values ($1,'pairing',$2,false,$3) returning id`,
          [`${x.display_name} and ${y.display_name}`, `Monthly pairing for ${req.body.month.slice(0, 7)}`, a.userId])).rows[0];
        await t.query('insert into pairings(month, business_a, business_b, room_id) values ($1,$2,$3,$4)', [req.body.month, x.id, y.id, room.id]);
        for (const b of [x.id, y.id]) for (const u of await leadsOf(t, b)) {
          await t.query('insert into collab_room_members(room_id, user_id, business_id) values ($1,$2,$3) on conflict do nothing', [room.id, u, b]);
          await notify(t, { userId: u, event: 'pairing.new', title: 'Your monthly pairing is ready', body: `${x.display_name} and ${y.display_name}`, link: `/portal/rooms/${room.id}`, dedupeKey: `pair:${req.body.month}:${u}` });
        }
      }
      return { pairs: pairs.length, unpaired: biz.length - pairs.length * 2 };
    });
  });
  app.get('/pairings', { schema: { tags: ['rooms'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const r = (await t.query(`select p.*, a.display_name an, a.slug asl, b.display_name bn, b.slug bsl from pairings p join businesses a on a.id = p.business_a join businesses b on b.id = p.business_b
        where p.business_a = $1 or p.business_b = $1 order by p.month desc limit 24`, [req.query.businessId])).rows;
      return { pairings: r.map(x => { const other = x.business_a === req.query.businessId ? { name: x.bn, slug: x.bsl } : { name: x.an, slug: x.asl }; return { id: x.id, month: x.month, partner: other, roomId: x.room_id }; }) };
    });
  });
};
