import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { enqueue } from '../../lib/outbox.js';
import { bad, notFound, conflict } from '../../lib/errors.js';
import { requireBizRole } from '../../lib/guard.js';
import { applyDuesGrace } from './membership-program.js';
import { subscriptionClient } from './payments.js';
import { ApiError } from '../../lib/errors.js';

// RR-224: dues on a card renew each month through Stripe (test mode). Canceling or resuming here tells Stripe too, so the card stops or keeps being charged.
async function tellStripe(app: any, sub: string | null, cancel: boolean) {
  if (!sub) return;
  const subs = subscriptionClient(app);
  if (!subs) throw new ApiError(503, 'payments_not_enabled', 'Card payments are not turned on here, so the renewal cannot be changed right now.');
  try { await subs.update(sub, { cancel_at_period_end: cancel }); }
  catch { throw new ApiError(502, 'stripe_unavailable', 'Stripe did not take the change. Nothing was changed. Try again in a few minutes.'); }
}

export const membershipRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/plans', { schema: { tags: ['membership'], querystring: z.object({ locale: z.enum(['en', 'es']).default('en') }) } }, async (req) => {
    const r = await app.db.tx(req.ctx(), t => t.query(`select p.*, coalesce(json_agg(json_build_object('feature', e.feature_key, 'limit', e.limit_value)) filter (where e.feature_key is not null), '[]') as entitlements
      from membership_plans p left join plan_entitlements e on e.plan_id = p.id where p.active group by p.id order by p.tier_rank nulls last, p.price_cents nulls last`));
    const es = req.query.locale === 'es';
    return { plans: r.rows.map(p => ({ id: p.id, key: p.key, name: es ? p.name_es : p.name_en, description: es ? p.description_es : p.description_en,
      tierRank: p.tier_rank, whoFor: p.who_for ?? null, priceCents: p.price_cents, amountOpen: p.price_cents == null, currency: p.currency, interval: p.billing_interval, graceDays: p.grace_days, entitlements: p.entitlements })) };
  });

  app.post('/applications', { schema: { tags: ['membership'], body: z.object({ businessId: z.string().uuid(),
    answers: z.object({ howHeard: z.string().max(300).optional(), goals: z.string().max(2000).optional(), invitationCode: z.string().max(64).optional() }).default({}),
    // The member who referred this applicant: from that member's referral link (slug) or chosen on the form.
    referredBy: z.object({ slug: z.string().max(80).optional(), businessId: z.string().uuid().optional(), source: z.enum(['link', 'chosen']) }).optional(),
    attest: z.literal(true) }) } }, async (req, reply) => {
    const a = req.requireUser();
    if ((await app.db.app.query(`select app.control('signups.paused') as p`)).rows[0]?.p) throw bad('signups_paused');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.body.businessId, ['owner']);
      const ms = (await t.query('select status from memberships where business_id = $1', [req.body.businessId])).rows[0];
      if (ms && ['active', 'past_due', 'grace', 'approved_unpaid'].includes(ms.status)) throw conflict('already_member');
      let referrer: string | null = null;
      const rb = req.body.referredBy;
      if (rb && (rb.slug || rb.businessId)) {
        referrer = (await t.query(`select app.referrer_in_standing($1, $2::uuid) id`, [rb.slug ?? null, rb.businessId ?? null])).rows[0]?.id ?? null;
        if (!referrer) throw bad('referrer_not_found', 'The member who referred you could not be found.');
        if (referrer === req.body.businessId) throw bad('self_referral', 'A business cannot refer itself.');
      }
      const r = await t.query(`insert into membership_applications(business_id, applicant_user_id, answers, referred_by_business_id, referral_source) values ($1,$2,$3,$4,$5) returning id`,
        [req.body.businessId, a.userId, JSON.stringify({ ...req.body.answers, attestedAccurate: true, attestedAt: new Date().toISOString() }), referrer, referrer ? rb!.source : null]);
      const u = (await t.query('select email, display_name, locale from users where id = $1', [a.userId])).rows[0];
      const b = (await t.query('select display_name from businesses where id = $1', [req.body.businessId])).rows[0];
      await enqueue(t, { userId: a.userId, channel: 'email', to: u.email, template: 'application_received', locale: u.locale,
        vars: { name: u.display_name, business: b.display_name }, dedupeKey: `app-received:${r.rows[0].id}` });
      await audit(t, { actor: a.userId, action: 'membership.apply', targetType: 'application', targetId: r.rows[0].id, businessId: req.body.businessId });
      return { applicationId: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  app.get('/status', { schema: { tags: ['membership'], querystring: z.object({ businessId: z.string().uuid() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      await applyDuesGrace(t);
      const m = (await t.query(`select m.*, to_char(m.paid_through, 'YYYY-MM-DD') paid_through_s, to_char(m.comp_until, 'YYYY-MM-DD') comp_until_s, to_char(m.paid_through + 1, 'YYYY-MM-DD') due_since,
        to_char((m.grace_until at time zone (select x.time_zone from associations x where x.id = m.association_id)) - interval '1 day', 'YYYY-MM-DD') last_grace, p.name_en, p.price_cents, p.billing_interval from memberships m left join membership_plans p on p.id = m.plan_id where m.business_id = $1`, [req.query.businessId])).rows[0];
      // Click test P4-W06: a membership that comes with a sponsorship says so.
      const spon = m?.sponsor_agreement_id ? (await t.query(`select tier_name, to_char(ends_on, 'YYYY-MM-DD') ends_on from sponsor_agreements where id = $1`, [m.sponsor_agreement_id])).rows[0] : null;
      const apps = (await t.query(`select id, status, submitted_at, reviewed_at, decision_note, paid_at, plan_id from membership_applications where business_id = $1 order by submitted_at desc`, [req.query.businessId])).rows;
      return { membership: m ? { id: m.id, status: m.status, plan: m.plan_id ? { id: m.plan_id, name: m.name_en, priceCents: m.price_cents, interval: m.billing_interval } : null,
        currentPeriodEnd: m.current_period_end, paidThrough: m.paid_through_s, graceUntil: m.grace_until,
        grace: m.status === 'grace' && m.last_grace ? { pastDueSince: m.due_since, lastDay: m.last_grace } : null, cancelAtPeriodEnd: m.cancel_at_period_end, canceledAt: m.canceled_at, autoRenew: !!m.stripe_subscription_id && !m.cancel_at_period_end, onCardSubscription: !!m.stripe_subscription_id, sponsorship: spon ? { tier: spon.tier_name, endsOn: spon.ends_on } : null,
        complimentary: m.complimentary ? { until: m.comp_until_s ?? null, access: m.comp_full_access ? 'complete' : 'type', duesCharged: false, renewalReminders: false } : null } : null,
        applications: apps.map(x => ({ id: x.id, status: x.status, submittedAt: x.submitted_at, reviewedAt: x.reviewed_at, decisionNote: x.decision_note, paidAt: x.paid_at, planId: x.plan_id })) };
    });
  });

  // Cancellation is one step for the business owner. It takes effect at the end of the paid period and keeps the business's data available for export.
  app.post('/cancel', { schema: { tags: ['membership'], body: z.object({ businessId: z.string().uuid(), reason: z.string().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.body.businessId, ['owner']);
      const m = (await t.query('select * from memberships where business_id = $1 for update', [req.body.businessId])).rows[0];
      if (!m) throw notFound('membership');
      if (['canceled', 'expired'].includes(m.status)) return { ok: true, status: m.status };
      await tellStripe(app, m.stripe_subscription_id, true);
      const immediate = !m.current_period_end || new Date(m.current_period_end) <= new Date() || m.status === 'approved_unpaid';
      await t.query(`update memberships set cancel_at_period_end = true, canceled_at = now(), status = case when $2 then 'canceled' else status end where id = $1`, [m.id, immediate]);
      await audit(t, { actor: a.userId, action: 'membership.cancel', targetType: 'membership', targetId: m.id, businessId: req.body.businessId, detail: { immediate, reason: req.body.reason ?? null } });
      return { ok: true, status: immediate ? 'canceled' : m.status, endsAt: immediate ? new Date().toISOString() : m.current_period_end, stripeSubscription: m.stripe_subscription_id ? 'renewal_stopped' : null };
    });
  });

  app.post('/resume', { schema: { tags: ['membership'], body: z.object({ businessId: z.string().uuid() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.body.businessId, ['owner']);
      const m = (await t.query('select * from memberships where business_id = $1 for update', [req.body.businessId])).rows[0];
      if (!m || m.status === 'canceled' || !m.cancel_at_period_end) throw bad('nothing_to_resume');
      await tellStripe(app, m.stripe_subscription_id, false);
      await t.query('update memberships set cancel_at_period_end = false, canceled_at = null where id = $1', [m.id]);
      await audit(t, { actor: a.userId, action: 'membership.resume', targetType: 'membership', targetId: m.id, businessId: req.body.businessId });
      return { ok: true };
    });
  });
};
