import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, conflict, forbidden, notFound } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { audit } from '../../lib/audit.js';
import type { Tx } from '../../db.js';

// RR-138 (C21-0163 weekly business promotion; matching member app R-137). Weeks start on Monday, Central time.
// Members (owner or manager) ask to be featured for this week or a later one, with an optional note, once per week, and may withdraw until
// featured. Only the business and the office (spotlight.manage) see requests. The office makes one week per Monday (theme up to 80, note up
// to 300), features up to 5 businesses that asked for that week and are in good standing, publishes (at least one featured), unpublishes and
// removes. Every office change is audited. During a published week Home shows it with a ready post for each business; nothing is posted.
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const MAX = 5;
const thisMonday = `date_trunc('week', (now() at time zone 'America/Chicago')::date)::date`;
const isMonday = (d: string) => { const x = new Date(d + 'T12:00:00Z'); return !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d && x.getUTCDay() === 1; };
const weekEnd = (d: string) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 6); return x.toISOString().slice(0, 10); };
const ds = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

async function ownerOrManager(t: Tx, b: string) {
  const r = (await t.query('select app.biz_role($1) r', [b])).rows[0].r as string | null;
  if (!r) throw forbidden('business_only', 'Only people in this business can see its promotion requests.');
  return r;
}
async function week(t: Tx, id: string) {
  const w = (await t.query('select * from promo_weeks where id = $1 for update', [id])).rows[0];
  if (!w) throw notFound('promotion week');
  return w;
}

export const promotionRoutes: FastifyPluginAsyncZod = async (app) => {
  const post = (name: string, services: string | null, slug: string) =>
    `This week THE NET is promoting ${name}${services ? `: ${services.replace(/\s+/g, ' ').trim().slice(0, 200).replace(/[.\s]+$/, '')}` : ''}. ${app.cfg.PUBLIC_WEB_URL}/m/${slug}`;

  // Home: the published week running today, with featured businesses still in good standing.
  app.get('/current', { schema: { tags: ['promotions'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const rows = (await t.query('select * from app.current_promotion()')).rows;
      if (!rows.length) return { week: null };
      const w = rows[0];
      return { week: { id: w.week_id, weekStart: ds(w.week_start), weekEnd: weekEnd(ds(w.week_start)), theme: w.theme, note: w.note,
        businesses: rows.filter(r => r.business_id).map(r => ({ businessId: r.business_id, name: r.business_name, slug: r.slug, post: post(r.business_name, r.services, r.slug) })) } };
    });
  });

  // The business's own requests, and the weeks it can ask for.
  app.get('/requests', { schema: { tags: ['promotions'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const role = await ownerOrManager(t, req.query.businessId);
      const rows = (await t.query(`select id, week_start, note, status, created_at from promo_requests where business_id = $1 order by week_start desc`, [req.query.businessId])).rows;
      const first = ds((await t.query(`select ${thisMonday} d`)).rows[0].d);
      const weeks = Array.from({ length: 12 }, (_, i) => { const x = new Date(first + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 7 * i); return x.toISOString().slice(0, 10); });
      return { canAsk: ['owner', 'manager'].includes(role), weeks, requests: rows.map(r => ({ id: r.id, weekStart: ds(r.week_start), weekEnd: weekEnd(ds(r.week_start)), note: r.note, status: r.status, createdAt: r.created_at })) };
    });
  });
  app.post('/requests', { schema: { tags: ['promotions'], body: z.object({ businessId: uuid, weekStart: day, note: z.string().trim().max(200).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!isMonday(b.weekStart)) throw bad('week_start', 'Weeks start on a Monday.');
    return app.db.tx(req.ctx(), async t => {
      const role = await ownerOrManager(t, b.businessId);
      if (!['owner', 'manager'].includes(role)) throw forbidden('owner_or_manager', 'The owner or a manager asks for a promotion week.');
      if ((await t.query(`select $1::date < ${thisMonday} past`, [b.weekStart])).rows[0].past) throw bad('week_past', 'Choose this week or a later one.');
      const old = (await t.query('select id, status from promo_requests where business_id = $1 and week_start = $2 for update', [b.businessId, b.weekStart])).rows[0];
      if (old && old.status !== 'withdrawn') throw conflict('already_requested', 'Your business already asked for this week.');
      const r = old
        ? (await t.query(`update promo_requests set status = 'requested', note = $2, requested_by = $3, updated_at = now() where id = $1 returning id`, [old.id, b.note || null, a.userId])).rows[0]
        : (await t.query(`insert into promo_requests(business_id, week_start, note, requested_by) values ($1,$2,$3,$4) returning id`, [b.businessId, b.weekStart, b.note || null, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'promotion.requested', targetType: 'promo_request', targetId: r.id, businessId: b.businessId, detail: { weekStart: b.weekStart } });
      reply.code(201); return { id: r.id };
    });
  });
  app.post('/requests/:id/withdraw', { schema: { tags: ['promotions'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select id, business_id, status from promo_requests where id = $1 for update', [req.params.id])).rows[0];
      if (!r) throw notFound('promotion request');
      const role = await ownerOrManager(t, r.business_id);
      if (!['owner', 'manager'].includes(role)) throw forbidden('owner_or_manager', 'The owner or a manager withdraws a request.');
      if (r.status !== 'requested') throw conflict('not_withdrawable', r.status === 'featured' ? 'This business is already featured for that week.' : 'This request was already withdrawn.');
      await t.query(`update promo_requests set status = 'withdrawn', updated_at = now() where id = $1`, [r.id]);
      await audit(t, { actor: a.userId, action: 'promotion.withdrawn', targetType: 'promo_request', targetId: r.id, businessId: r.business_id });
      return { ok: true };
    });
  });

  // Office.
  app.get('/admin', { schema: { tags: ['promotions'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage');
      const first = ds((await t.query(`select ${thisMonday} d`)).rows[0].d);
      const weeks = (await t.query(`select * from promo_weeks where association_id = app.cur_assoc() and week_start >= $1::date - 28 order by week_start`, [first])).rows;
      const reqs = (await t.query(`select r.id, r.business_id, r.week_start, r.note, r.status, r.created_at, b.display_name, b.slug, app.biz_listed(r.business_id) standing
        from promo_requests r left join businesses b on b.id = r.business_id where r.association_id = app.cur_assoc() and r.week_start >= $1::date - 28 and r.status <> 'withdrawn'
        order by r.week_start, r.created_at`, [first])).rows;
      const feats = (await t.query(`select f.week_id, f.business_id, f.added_at, b.display_name, b.slug, app.biz_listed(f.business_id) standing from promo_features f
        join promo_weeks w on w.id = f.week_id left join businesses b on b.id = f.business_id where w.association_id = app.cur_assoc() order by f.added_at`)).rows;
      const reqView = (r: any) => ({ id: r.id, businessId: r.business_id, business: r.display_name, slug: r.slug, weekStart: ds(r.week_start), note: r.note, status: r.status, inStanding: r.standing, createdAt: r.created_at });
      return { thisWeek: first, max: MAX,
        weeks: weeks.map(w => ({ id: w.id, weekStart: ds(w.week_start), weekEnd: weekEnd(ds(w.week_start)), theme: w.theme, note: w.note, status: w.status, publishedAt: w.published_at,
          featured: feats.filter(f => f.week_id === w.id).map(f => ({ businessId: f.business_id, business: f.display_name, slug: f.slug, inStanding: f.standing })),
          requests: reqs.filter(r => ds(r.week_start) === ds(w.week_start)).map(reqView) })),
        unscheduled: reqs.filter(r => !weeks.some(w => ds(w.week_start) === ds(r.week_start))).map(reqView) };
    });
  });
  app.post('/admin/weeks', { schema: { tags: ['promotions'], body: z.object({ weekStart: day, theme: z.string().trim().min(1).max(80), note: z.string().trim().max(300).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!isMonday(b.weekStart)) throw bad('week_start', 'Weeks start on a Monday.');
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage');
      if ((await t.query(`select $1::date < ${thisMonday} past`, [b.weekStart])).rows[0].past) throw bad('week_past', 'Choose this week or a later one.');
      const r = (await t.query(`insert into promo_weeks(week_start, theme, note, created_by) values ($1,$2,$3,$4) on conflict (association_id, week_start) do nothing returning id`,
        [b.weekStart, b.theme, b.note || null, a.userId])).rows[0];
      if (!r) throw conflict('week_exists', 'There is already a promotion week for that Monday.');
      await audit(t, { actor: a.userId, action: 'promotion.week_created', targetType: 'promo_week', targetId: r.id, detail: { weekStart: b.weekStart, theme: b.theme } });
      reply.code(201); return { id: r.id };
    });
  });
  app.put('/admin/weeks/:id', { schema: { tags: ['promotions'], params: z.object({ id: uuid }), body: z.object({ theme: z.string().trim().min(1).max(80), note: z.string().trim().max(300).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage'); await week(t, req.params.id);
      await t.query('update promo_weeks set theme = $2, note = $3, updated_at = now() where id = $1', [req.params.id, req.body.theme, req.body.note || null]);
      await audit(t, { actor: a.userId, action: 'promotion.week_changed', targetType: 'promo_week', targetId: req.params.id, detail: { theme: req.body.theme } });
      return { ok: true };
    });
  });
  app.post('/admin/weeks/:id/feature', { schema: { tags: ['promotions'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid }) } }, async (req) => {
    const a = req.requireUser(); const biz = req.body.businessId;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage'); const w = await week(t, req.params.id);
      const r = (await t.query(`select id, status from promo_requests where business_id = $1 and week_start = $2 for update`, [biz, w.week_start])).rows[0];
      if (!r || r.status === 'withdrawn') throw bad('not_requested', 'This business did not ask to be featured that week.');
      if (r.status === 'featured') throw conflict('already_featured', 'This business is already featured that week.');
      if (!(await t.query('select app.biz_listed($1) ok', [biz])).rows[0].ok) throw bad('not_in_standing', 'Only businesses in good standing can be featured.');
      if ((await t.query('select count(*)::int n from promo_features where week_id = $1', [w.id])).rows[0].n >= MAX) throw conflict('week_full', 'A week features up to 5 businesses.');
      await t.query('insert into promo_features(week_id, business_id, added_by) values ($1,$2,$3)', [w.id, biz, a.userId]);
      await t.query(`update promo_requests set status = 'featured', updated_at = now() where id = $1`, [r.id]);
      await audit(t, { actor: a.userId, action: 'promotion.featured', targetType: 'promo_week', targetId: w.id, businessId: biz });
      return { ok: true };
    });
  });
  app.post('/admin/weeks/:id/remove', { schema: { tags: ['promotions'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid }) } }, async (req) => {
    const a = req.requireUser(); const biz = req.body.businessId;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage'); const w = await week(t, req.params.id);
      const d = await t.query('delete from promo_features where week_id = $1 and business_id = $2', [w.id, biz]);
      if (!d.rowCount) throw notFound('featured business');
      await t.query(`update promo_requests set status = 'requested', updated_at = now() where business_id = $1 and week_start = $2 and status = 'featured'`, [biz, w.week_start]);
      if (w.status === 'published' && !(await t.query('select count(*)::int n from promo_features where week_id = $1', [w.id])).rows[0].n)
        await t.query(`update promo_weeks set status = 'draft', published_at = null, updated_at = now() where id = $1`, [w.id]);
      await audit(t, { actor: a.userId, action: 'promotion.removed', targetType: 'promo_week', targetId: w.id, businessId: biz });
      return { ok: true };
    });
  });
  app.post('/admin/weeks/:id/:act', { schema: { tags: ['promotions'], params: z.object({ id: uuid, act: z.enum(['publish', 'unpublish']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage'); const w = await week(t, req.params.id);
      if (req.params.act === 'publish') {
        if (!(await t.query('select count(*)::int n from promo_features where week_id = $1', [w.id])).rows[0].n) throw bad('nothing_featured', 'Feature at least one business before publishing.');
        await t.query(`update promo_weeks set status = 'published', published_at = now(), updated_at = now() where id = $1`, [w.id]);
      } else await t.query(`update promo_weeks set status = 'draft', published_at = null, updated_at = now() where id = $1`, [w.id]);
      await audit(t, { actor: a.userId, action: `promotion.${req.params.act}ed`, targetType: 'promo_week', targetId: w.id });
      return { ok: true };
    });
  });
};
