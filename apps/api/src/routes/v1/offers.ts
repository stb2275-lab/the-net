import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { randomInt } from 'node:crypto';
import QRCode from 'qrcode';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, conflict, forbidden, notFound } from '../../lib/errors.js';
import { requireBizRole } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';

// B-15 Member-only offers with single-use codes or QR passes, redemption limits, and confirmed savings only.
const uuid = z.string().uuid();
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 10 }, () => ALPHA[randomInt(ALPHA.length)]).join('');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
async function leadsOf(t: Tx, b: string) { return (await t.query('select * from app.biz_leads($1) as u', [b])).rows.map(r => r.u as string); }

const offerView = (o: any, used?: number) => ({ id: o.id, businessId: o.business_id, business: o.display_name, slug: o.slug, title: o.title, details: o.details, terms: o.terms,
  startsOn: o.starts_on, endsOn: o.ends_on, totalLimit: o.total_limit, perMemberLimit: o.per_member_limit, status: o.status, claimsUsed: used ?? null,
  remaining: o.total_limit == null || used == null ? null : Math.max(0, o.total_limit - used) });
const claimView = (c: any) => ({ id: c.id, offerId: c.offer_id, offer: c.title, offeredBy: c.offer_business, claimant: c.claimant_name, code: c.code, status: c.status,
  claimedAt: c.claimed_at, redeemedAt: c.redeemed_at, savingsCents: c.savings_cents, savingsConfirmedAt: c.savings_confirmed_at, savingsDisputedAt: c.savings_disputed_at });
const CLAIM_SQL = `select c.*, o.title, ob.display_name offer_business, cb.display_name claimant_name from offer_claims c join member_offers o on o.id = c.offer_id
  join businesses ob on ob.id = o.business_id join businesses cb on cb.id = c.claimant_business_id`;

const offerBody = z.object({ businessId: uuid, title: z.string().trim().min(3).max(120), details: z.string().trim().min(10).max(2000), terms: z.string().trim().max(2000).optional(),
  startsOn: date.optional(), endsOn: date.optional(), totalLimit: z.number().int().min(1).max(100000).optional(), perMemberLimit: z.number().int().min(1).max(100).default(1) });

export const offerRoutes: FastifyPluginAsyncZod = async (app) => {
  // Offers live today, for members. The offering business also sees its own paused and ended offers with ?businessId.
  app.get('/', { schema: { tags: ['offers'], querystring: z.object({ businessId: uuid.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (req.query.businessId) await requireBizRole(t, req.query.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      else if (!(await t.query('select app.active_member() m')).rows[0].m) throw forbidden('members_only', 'Member offers are for active members of THE NET.');
      const r = (await t.query(`select o.*, b.display_name, b.slug, app.offer_claims_used(o.id) used from member_offers o join businesses b on b.id = o.business_id
        where ${req.query.businessId ? 'o.business_id = $1' : `$1::uuid is null and o.status = 'active' and o.starts_on <= current_date and (o.ends_on is null or o.ends_on >= current_date) and app.biz_listed(o.business_id)`}
        order by o.created_at desc limit 200`, [req.query.businessId ?? null])).rows;
      return { offers: r.map(o => offerView(o, o.used)) };
    });
  });

  app.post('/', { schema: { tags: ['offers'], body: offerBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b.businessId, ['owner', 'manager']);
      if (!(await t.query('select app.biz_listed($1) l', [b.businessId])).rows[0].l) throw bad('membership_not_active', 'Offers can be posted once your membership is in good standing.');
      if (b.endsOn && b.startsOn && b.endsOn < b.startsOn) throw bad('dates', 'The end date is before the start date.');
      const r = (await t.query(`insert into member_offers(business_id, title, details, terms, starts_on, ends_on, total_limit, per_member_limit, created_by) values ($1,$2,$3,$4,coalesce($5::date, current_date),$6,$7,$8,$9) returning id`,
        [b.businessId, b.title, b.details, b.terms || null, b.startsOn ?? null, b.endsOn ?? null, b.totalLimit ?? null, b.perMemberLimit, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'offer.create', targetType: 'member_offer', targetId: r.id, businessId: b.businessId });
      return r;
    });
    return reply.code(201).send(out);
  });

  app.post('/:id/status', { schema: { tags: ['offers'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['active', 'paused', 'ended']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const o = (await t.query('select * from member_offers where id = $1', [req.params.id])).rows[0];
      if (!o) throw notFound('offer');
      await requireBizRole(t, o.business_id, ['owner', 'manager']);
      if (o.status === 'ended') throw conflict('offer_ended', 'This offer has ended.');
      await t.query('update member_offers set status = $2 where id = $1', [o.id, req.body.status]);
      await audit(t, { actor: a.userId, action: 'offer.' + req.body.status, targetType: 'member_offer', targetId: o.id, businessId: o.business_id });
      return { ok: true };
    });
  });

  // A member business claims an offer and gets a single-use code.
  app.post('/:id/claim', { schema: { tags: ['offers'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.body.businessId, ['owner', 'manager']);
      if (!(await t.query('select app.biz_listed($1) l', [req.body.businessId])).rows[0].l) throw forbidden('members_only', 'Member offers are for businesses in good standing.');
      await t.query('select pg_advisory_xact_lock(hashtext($1))', ['offer:' + req.params.id]);
      const o = (await t.query('select * from member_offers where id = $1', [req.params.id])).rows[0];
      if (!o) throw notFound('offer');
      if (o.business_id === req.body.businessId) throw bad('own_offer', 'A business cannot claim its own offer.');
      const today = new Date().toISOString().slice(0, 10);
      if (o.status !== 'active' || String(o.starts_on.toISOString?.() ?? o.starts_on).slice(0, 10) > today || (o.ends_on && String(o.ends_on.toISOString?.() ?? o.ends_on).slice(0, 10) < today)) throw conflict('offer_closed', 'This offer is not open.');
      if (o.total_limit != null && (await t.query('select app.offer_claims_used($1) n', [o.id])).rows[0].n >= o.total_limit) throw conflict('offer_used_up', 'Every pass for this offer has been claimed.');
      const mine = (await t.query(`select count(*)::int n from offer_claims where offer_id = $1 and claimant_business_id = $2 and status <> 'void'`, [o.id, req.body.businessId])).rows[0].n;
      if (mine >= o.per_member_limit) throw conflict('claim_limit', o.per_member_limit === 1 ? 'Your business already has a pass for this offer.' : `Your business already has ${mine} passes for this offer, the limit.`);
      const c = (await t.query(`insert into offer_claims(offer_id, claimant_business_id, claimant_user_id, code) values ($1,$2,$3,$4) returning id, code`, [o.id, req.body.businessId, a.userId, newCode()])).rows[0];
      const who = (await t.query('select display_name from businesses where id = $1', [req.body.businessId])).rows[0].display_name;
      for (const u of await leadsOf(t, o.business_id)) await notify(t, { userId: u, event: 'offer.claimed', title: `${who} claimed your offer: ${o.title}`, link: '/portal/offers?tab=mine', dedupeKey: `ofc:${c.id}:${u}` });
      await audit(t, { actor: a.userId, action: 'offer.claim', targetType: 'offer_claim', targetId: c.id, businessId: req.body.businessId });
      return { claimId: c.id, code: c.code };
    });
    return reply.code(201).send(out);
  });

  app.get('/claims', { schema: { tags: ['offers'], querystring: z.object({ businessId: uuid, side: z.enum(['claimed', 'offered']) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      const r = (await t.query(`${CLAIM_SQL} where ${req.query.side === 'claimed' ? 'c.claimant_business_id' : 'o.business_id'} = $1 order by c.claimed_at desc limit 300`, [req.query.businessId])).rows;
      const confirmed = r.filter(c => c.savings_confirmed_at).reduce((s, c) => s + (c.savings_cents ?? 0), 0);
      return { claims: r.map(claimView), confirmedSavingsCents: confirmed };
    });
  });

  // The QR pass: the code and a link the offering business opens to redeem it.
  app.get('/claims/:id/qr.png', { schema: { tags: ['offers'], params: z.object({ id: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const c = await app.db.tx(req.ctx(), async t => {
      const row = (await t.query('select * from offer_claims where id = $1', [req.params.id])).rows[0];
      if (!row) throw notFound('pass');
      await requireBizRole(t, row.claimant_business_id, ['owner', 'manager', 'sales_rep', 'assistant']);
      return row;
    });
    const png = await QRCode.toBuffer(`${app.cfg.PUBLIC_WEB_URL}/portal/offers?tab=mine&redeem=${c.code}`, { type: 'png', width: 640, margin: 2, errorCorrectionLevel: 'M' });
    return reply.header('content-type', 'image/png').header('cache-control', 'private, no-store').send(png);
  });

  // The offering business redeems a code once and may record the saving given.
  app.post('/redeem', { schema: { tags: ['offers'], body: z.object({ businessId: uuid, code: z.string().trim().toUpperCase().regex(/^[A-Z2-9]{10}$/, 'Codes are 10 letters and numbers.'), savingsCents: z.number().int().min(0).max(100_000_000).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b.businessId, ['owner', 'manager']);
      const c = (await t.query(`${CLAIM_SQL} where c.code = $1 and o.business_id = $2 for update of c`, [b.code, b.businessId])).rows[0];
      if (!c) throw notFound('pass for one of your offers');
      if (c.status === 'redeemed') throw conflict('already_redeemed', `This pass was already redeemed on ${new Date(c.redeemed_at).toISOString().slice(0, 10)}.`);
      if (c.status === 'void') throw conflict('pass_void', 'This pass is void.');
      await t.query(`update offer_claims set status = 'redeemed', redeemed_at = now(), redeemed_by = $2, savings_cents = $3 where id = $1`, [c.id, a.userId, b.savingsCents ?? null]);
      for (const u of await leadsOf(t, c.claimant_business_id)) await notify(t, { userId: u, event: 'offer.redeemed', title: `Your pass for ${c.title} was redeemed`,
        body: b.savingsCents != null ? 'Please confirm the saving you received.' : undefined, link: '/portal/offers?tab=passes', dedupeKey: `ofr:${c.id}:${u}` });
      await audit(t, { actor: a.userId, action: 'offer.redeem', targetType: 'offer_claim', targetId: c.id, businessId: b.businessId, detail: { savingsCents: b.savingsCents ?? null } });
      return { ok: true, offer: c.title, claimant: c.claimant_name };
    });
  });

  // The buyer confirms or disputes the saving the seller recorded. Only confirmed savings count.
  app.post('/claims/:id/savings', { schema: { tags: ['offers'], params: z.object({ id: uuid }), body: z.object({ answer: z.enum(['confirm', 'dispute']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const c = (await t.query('select * from offer_claims where id = $1 for update', [req.params.id])).rows[0];
      if (!c) throw notFound('pass');
      await requireBizRole(t, c.claimant_business_id, ['owner', 'manager']);
      if (c.status !== 'redeemed' || c.savings_cents == null) throw conflict('no_saving_recorded', 'There is no recorded saving to confirm.');
      if (c.savings_confirmed_at || c.savings_disputed_at) throw conflict('already_answered', 'This saving was already answered.');
      await t.query(`update offer_claims set ${req.body.answer === 'confirm' ? 'savings_confirmed_at' : 'savings_disputed_at'} = now() where id = $1`, [c.id]);
      await audit(t, { actor: a.userId, action: 'offer.savings_' + req.body.answer, targetType: 'offer_claim', targetId: c.id, businessId: c.claimant_business_id });
      return { ok: true };
    });
  });
};
