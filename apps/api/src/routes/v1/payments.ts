import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import Stripe from 'stripe';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { ApiError, bad, conflict, notFound } from '../../lib/errors.js';
import { requireBizRole } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';

// Card payments through Stripe Checkout in TEST MODE ONLY (Steven, 15 December 2026: wire payments and dues to Stripe in test mode only, account
// TruTech Services Inc; test keys come from the server settings he sets himself). The payer types card details on Stripe's own page; THE NET never sees
// or stores them. Nothing here runs in live mode: PAYMENTS_LIVE must be "test" and the key must be a test key, or checkout answers 503.
// A payment becomes paid only from a signature-checked Stripe webhook, and each webhook event is applied once.
const uuid = z.string().uuid();

/** The part of the Stripe client this route uses, so the tests can stand in for Stripe's servers. */
export type CheckoutClient = {
  checkout: { sessions: { create(p: Stripe.Checkout.SessionCreateParams, o?: Stripe.RequestOptions): Promise<{ id: string; url: string | null }> } };
  subscriptions?: {
    update(id: string, p: Stripe.SubscriptionUpdateParams, o?: Stripe.RequestOptions): Promise<{ id: string; cancel_at_period_end: boolean }>;
    cancel(id: string, p?: Stripe.SubscriptionCancelParams, o?: Stripe.RequestOptions): Promise<{ id: string }>;
  };
};
export const paymentHooks: { client: CheckoutClient | null } = { client: null };

type Quote = { businessId: string | null; description: string; amountCents: number; currency: string; periodStart: string | null; periodEnd: string | null; interval?: string };
// RR-224 (Steven, 19 December 2026 12:26 UTC): dues are "a monthly reoccurring charge". Dues on a monthly, quarterly or yearly plan open a Stripe
// subscription that renews by itself; a one-time membership drive price stays a single payment.
const RECURRING: Record<string, { interval: 'month' | 'year'; interval_count: number }> = { month: { interval: 'month', interval_count: 1 }, quarter: { interval: 'month', interval_count: 3 }, year: { interval: 'year', interval_count: 1 } };

/** Stripe's subscription calls, test mode only. Returns null when card payments are off here. */
export function subscriptionClient(app: { cfg: any }): NonNullable<CheckoutClient['subscriptions']> | null {
  if (app.cfg.PAYMENTS_LIVE !== 'test' || !app.cfg.STRIPE_SECRET_KEY?.startsWith('sk_test_')) return null;
  const c = paymentHooks.client ?? (new Stripe(app.cfg.STRIPE_SECRET_KEY) as unknown as CheckoutClient);
  return c.subscriptions ?? null;
}
const addInterval = (from: Date, interval: string) => {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  if (interval === 'year') d.setUTCFullYear(d.getUTCFullYear() + 1);
  else if (interval === 'quarter') d.setUTCMonth(d.getUTCMonth() + 3);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const today = () => new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');

// The amount always comes from THE NET's own records, never from the browser.
async function quoteDues(t: Tx, businessId: string, planId?: string): Promise<Quote> {
  const m = (await t.query('select * from memberships where business_id = $1', [businessId])).rows[0];
  if (!m) throw notFound('membership');
  if (m.status === 'suspended') throw conflict('membership_suspended', 'This membership is suspended. Contact the membership office.');
  if (m.complimentary) throw conflict('membership_complimentary', 'This membership is complimentary; no dues are owed.');
  const start = m.paid_through && new Date(m.paid_through) >= today() ? new Date(new Date(m.paid_through).getTime() + 864e5) : today();
  const drive = (await t.query(`select * from membership_drives where status = 'active' and starts_on <= current_date and ends_on > current_date limit 1`)).rows[0];
  if (drive && drive.price_cents != null && drive.price_cents > 0 && drive.billing_interval) {
    const end = drive.billing_interval === 'one_time' ? new Date(new Date(drive.ends_on).getTime() - 864e5).toISOString().slice(0, 10) : addInterval(start, drive.billing_interval);
    return { businessId, description: `${drive.name}: membership dues`, amountCents: drive.price_cents, currency: 'usd', periodStart: start.toISOString().slice(0, 10), periodEnd: end, interval: drive.billing_interval };
  }
  if (m.stripe_subscription_id) throw conflict('dues_renew_automatically', 'Your dues already renew automatically each period. There is nothing to pay now.');
  const pid = planId ?? m.plan_id;
  if (!pid) throw conflict('dues_amount_not_set', 'The membership office has not set the dues amount yet.');
  const p = (await t.query('select * from membership_plans where id = $1 and active', [pid])).rows[0];
  if (!p) throw notFound('plan');
  if (p.price_cents == null || p.price_cents <= 0) throw conflict('dues_amount_not_set', 'The membership office has not set the dues amount yet.');
  return { businessId, description: `${p.name_en} membership dues`, amountCents: p.price_cents, currency: p.currency, periodStart: start.toISOString().slice(0, 10), periodEnd: addInterval(start, p.billing_interval), interval: p.billing_interval };
}

// Steven, 19 December 2026: membership is paid and the card is taken at sign-up. The first dues are paid with the application, before the
// office reviews it. The membership starts on the day of approval and runs for the period paid; a turned-down application is refunded.
async function quoteApplication(t: Tx, applicationId: string, userId: string, planId?: string): Promise<Quote & { planId: string | null; interval: string }> {
  const a = (await t.query('select * from membership_applications where id = $1', [applicationId])).rows[0];
  if (!a || a.applicant_user_id !== userId) throw notFound('application');
  if (!['submitted', 'under_review'].includes(a.status)) throw conflict('application_decided', 'This application has already been decided.');
  if (a.paid_payment_id) throw conflict('already_paid', 'The first dues for this application are already paid.');
  const start = today().toISOString().slice(0, 10);
  const drive = (await t.query(`select * from membership_drives where status = 'active' and starts_on <= current_date and ends_on > current_date limit 1`)).rows[0];
  if (drive && drive.price_cents != null && drive.price_cents > 0 && drive.billing_interval) {
    const end = drive.billing_interval === 'one_time' ? new Date(new Date(drive.ends_on).getTime() - 864e5).toISOString().slice(0, 10) : addInterval(today(), drive.billing_interval);
    return { businessId: a.business_id, description: `${drive.name}: membership dues`, amountCents: drive.price_cents, currency: 'usd', periodStart: start, periodEnd: end, planId: planId ?? a.plan_id ?? null, interval: drive.billing_interval };
  }
  const pid = planId ?? a.plan_id;
  if (!pid) throw bad('choose_membership_type', 'Choose a membership type to pay for.');
  const p = (await t.query('select * from membership_plans where id = $1 and active', [pid])).rows[0];
  if (!p) throw notFound('plan');
  if (p.price_cents == null || p.price_cents <= 0) throw conflict('dues_amount_not_set', 'The membership office has not set the dues amount for this membership type yet.');
  return { businessId: a.business_id, description: `${p.name_en} membership dues`, amountCents: p.price_cents, currency: p.currency, periodStart: start, periodEnd: addInterval(today(), p.billing_interval), planId: p.id, interval: p.billing_interval };
}

async function quoteSponsorship(t: Tx, applicationId: string): Promise<Quote> {
  const a = (await t.query(`select a.*, st.name tier, st.price_cents, st.interval from sponsor_applications a join sponsor_tiers st on st.id = a.tier_id where a.id = $1`, [applicationId])).rows[0];
  if (!a) throw notFound('application');
  await requireBizRole(t, a.business_id, ['owner', 'manager']);
  if (a.status !== 'approved') throw conflict('sponsorship_not_approved', 'Payment opens once the sponsorship is approved.');
  if (a.price_cents == null || a.price_cents <= 0) throw conflict('sponsor_amount_not_set', 'The network office has not set the price for this tier yet.');
  const last = (await t.query(`select max(period_end) e from payments where purpose = 'sponsorship' and reference_id = $1 and status = 'paid'`, [applicationId])).rows[0].e;
  const start = last && new Date(last) >= today() ? new Date(new Date(last).getTime() + 864e5) : today();
  const end = a.interval === 'event' || !a.interval ? null : addInterval(start, a.interval);
  return { businessId: a.business_id, description: `${a.tier} sponsorship`, amountCents: a.price_cents, currency: 'usd', periodStart: start.toISOString().slice(0, 10), periodEnd: end };
}

async function quoteEvent(t: Tx, registrationId: string, userId: string): Promise<Quote> {
  const r = (await t.query(`select r.*, e.title, tt.price_cents, tt.currency, tt.name ticket from event_registrations r join events e on e.id = r.event_id join ticket_types tt on tt.id = r.ticket_type_id where r.id = $1`, [registrationId])).rows[0];
  if (!r || r.user_id !== userId) throw notFound('registration');
  if (r.status !== 'pending_payment') throw conflict('nothing_to_pay', 'This registration has nothing to pay.');
  if (!r.price_cents) throw conflict('nothing_to_pay', 'This ticket is free.');
  return { businessId: null, description: `${r.title}: ${r.ticket} ticket${r.quantity > 1 ? ` x ${r.quantity}` : ''}`, amountCents: r.price_cents * r.quantity, currency: r.currency, periodStart: null, periodEnd: null };
}

// Click test P4-W04: period dates go out as plain calendar dates ("2027-01-18"). node-postgres reads a date column as local midnight.
const ymd = (d: Date | string | null) => d == null ? null : typeof d === 'string' ? d.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const view = (p: any) => ({ id: p.id, purpose: p.purpose, referenceId: p.reference_id, businessId: p.business_id, description: p.description, amountCents: p.amount_cents, currency: p.currency,
  status: p.status, testMode: !p.livemode, periodStart: ymd(p.period_start), periodEnd: ymd(p.period_end), createdAt: p.created_at, paidAt: p.paid_at });

export const paymentRoutes: FastifyPluginAsyncZod = async (app) => {
  const testReady = () => app.cfg.PAYMENTS_LIVE === 'test' && !!app.cfg.STRIPE_SECRET_KEY?.startsWith('sk_test_');
  const client = (): CheckoutClient => paymentHooks.client ?? (new Stripe(app.cfg.STRIPE_SECRET_KEY!) as unknown as CheckoutClient);

  // Whether card checkout can run here, so pages show the button only when it works.
  app.get('/status', { schema: { tags: ['payments'] } }, async () => ({ mode: testReady() ? 'test' : 'off', webhook: !!app.cfg.STRIPE_WEBHOOK_SECRET }));

  app.get('/', { schema: { tags: ['payments'], querystring: z.object({ businessId: uuid.optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (req.query.businessId) await requireBizRole(t, req.query.businessId, ['owner', 'manager']);
      const r = (await t.query(`select * from payments where ($1::uuid is null and user_id = $2) or business_id = $1 order by created_at desc limit 100`, [req.query.businessId ?? null, a.userId])).rows;
      // Paid event tickets the member still owes, so the Payments page can offer them.
      const owed = req.query.businessId ? [] : (await t.query(`select r.id, r.quantity, e.title, e.starts_at, tt.name ticket, tt.price_cents, tt.currency from event_registrations r join events e on e.id = r.event_id
        join ticket_types tt on tt.id = r.ticket_type_id where r.user_id = $1 and r.status = 'pending_payment' and e.ends_at > now() order by e.starts_at limit 20`, [a.userId])).rows;
      return { mode: testReady() ? 'test' : 'off', payments: r.map(view),
        eventsOwed: owed.map(x => ({ registrationId: x.id, title: x.title, startsAt: x.starts_at, ticket: x.ticket, quantity: x.quantity, amountCents: x.price_cents * x.quantity, currency: x.currency })) };
    });
  });

  app.post('/checkout', { schema: { tags: ['payments'], body: z.discriminatedUnion('purpose', [
    z.object({ purpose: z.literal('dues'), businessId: uuid, planId: uuid.optional() }),
    z.object({ purpose: z.literal('sponsorship'), applicationId: uuid }),
    z.object({ purpose: z.literal('event'), registrationId: uuid }),
    z.object({ purpose: z.literal('application'), applicationId: uuid, planId: uuid.optional() }),
  ]) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!testReady()) throw new ApiError(503, 'payments_not_enabled', 'Card payments are not turned on yet. They run in Stripe test mode once the test keys are set on the server.');
    let interval: string | undefined;
    const row = await app.db.tx(req.ctx(), async t => {
      if ((await t.query(`select app.control('payments.paused') as p`)).rows[0].p) throw bad('payments_paused', 'Payments are paused by the network office.');
      let q: Quote; let ref: string;
      if (b.purpose === 'dues') { await requireBizRole(t, b.businessId, ['owner', 'manager']); q = await quoteDues(t, b.businessId, b.planId); ref = b.businessId; }
      else if (b.purpose === 'sponsorship') { q = await quoteSponsorship(t, b.applicationId); ref = b.applicationId; }
      else if (b.purpose === 'application') {
        const qa = await quoteApplication(t, b.applicationId, a.userId, b.planId); q = qa; ref = b.applicationId;
        await t.query('update membership_applications set plan_id = $2, pay_interval = $3 where id = $1', [b.applicationId, qa.planId, qa.interval]);
      }
      else { q = await quoteEvent(t, b.registrationId, a.userId); ref = b.registrationId; }
      // Someone else at the same business may be paying right now; wait for their checkout. The payer's own earlier checkout is closed in THE NET
      // when a new one starts. If Stripe still completes the earlier one, the webhook records it as paid all the same.
      if ((await t.query(`select 1 from payments where purpose = $1 and reference_id = $2 and status in ('created','open') and user_id <> $3 and created_at > now() - interval '30 minutes'`, [b.purpose, ref, a.userId])).rowCount)
        throw conflict('checkout_open', 'Someone at your business has a checkout open for this. Try again in 30 minutes.');
      await t.query(`select app.close_checkouts($1, $2)`, [b.purpose, ref]);
      interval = q.interval;
      const recurring = (b.purpose === 'dues' || b.purpose === 'application') && !!q.interval && q.interval in RECURRING;
      return (await t.query(`insert into payments(business_id, user_id, purpose, reference_id, description, amount_cents, currency, period_start, period_end, recurring) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
        [q.businessId, a.userId, b.purpose, ref, q.description, q.amountCents, q.currency, q.periodStart, q.periodEnd, recurring])).rows[0];
    });
    const back = b.purpose === 'application' ? '/join/pay' : b.purpose === 'dues' ? '/portal/settings' : b.purpose === 'sponsorship' ? `/portal/sponsors?app=${row.reference_id}` : '/portal/events';
    const web = app.cfg.PUBLIC_WEB_URL.replace(/\/$/, '');
    let session: { id: string; url: string | null };
    try {
      const meta = { paymentId: row.id, purpose: row.purpose, association: req.association?.slug ?? '' };
      const r = row.recurring && interval ? RECURRING[interval] : undefined;
      session = await client().checkout.sessions.create({
        mode: r ? 'subscription' : 'payment', client_reference_id: row.id, metadata: meta,
        ...(r ? { subscription_data: { metadata: meta } } : {}),
        line_items: [{ quantity: 1, price_data: { currency: row.currency, unit_amount: row.amount_cents, product_data: { name: row.description }, ...(r ? { recurring: r } : {}) } }],
        success_url: row.purpose === 'application' ? `${web}/join/pay?paid=${row.id}` : `${web}/portal/payments?paid=${row.id}`, cancel_url: `${web}${back}${back.includes('?') ? '&' : '?'}err=${encodeURIComponent('Checkout was canceled. No payment was taken.')}`,
      }, { idempotencyKey: 'thenet-checkout-' + row.id });
    } catch (e) {
      await app.db.system(t => t.query(`update payments set status = 'failed', closed_at = now() where id = $1`, [row.id]));
      req.log?.warn({ err: (e as Error).message }, 'stripe checkout failed');
      throw new ApiError(502, 'checkout_unavailable', 'Stripe did not open a checkout. No payment was taken.');
    }
    if (!session.url || !/^https:\/\/checkout\.stripe\.com\//.test(session.url)) {
      await app.db.system(t => t.query(`update payments set status = 'failed', closed_at = now() where id = $1`, [row.id]));
      throw new ApiError(502, 'checkout_unavailable', 'Stripe did not open a checkout. No payment was taken.');
    }
    await app.db.tx(req.ctx(), async t => {
      await t.query(`update payments set status = 'open', stripe_session_id = $2, checkout_url = $3 where id = $1`, [row.id, session.id, session.url]);
      await audit(t, { actor: a.userId, action: 'payment.checkout_opened', targetType: 'payment', targetId: row.id, businessId: row.business_id, detail: { purpose: row.purpose, amountCents: row.amount_cents, testMode: true } });
    });
    return reply.code(201).send({ paymentId: row.id, url: session.url, testMode: true });
  });

  // Stripe webhook. The raw body is needed for the signature check.
  await app.register(async (hook) => {
    hook.removeContentTypeParser('application/json');
    hook.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    hook.post('/webhook', { config: { rawBody: true } as any, schema: { tags: ['payments'], hide: true } as any }, async (req, reply) => {
      const secret = app.cfg.STRIPE_WEBHOOK_SECRET;
      if (!secret || app.cfg.PAYMENTS_LIVE !== 'test') throw new ApiError(503, 'payments_not_enabled', 'Card payments are not turned on.');
      const sig = req.headers['stripe-signature'];
      let ev: Stripe.Event;
      try { ev = Stripe.webhooks.constructEvent(req.body as Buffer, String(sig ?? ''), secret); }
      catch { return reply.code(400).send({ error: 'bad_signature', message: 'The Stripe signature did not match.' }); }
      if (ev.livemode) return reply.code(400).send({ error: 'live_event_refused', message: 'Live mode events are not accepted.' });
      const outcome = await app.db.system(async t => {
        if ((await t.query('select 1 from stripe_events where id = $1', [ev.id])).rowCount) return 'duplicate';
        let result = 'ignored'; let paymentId: string | null = null;
        if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded' || ev.type === 'checkout.session.expired' || ev.type === 'checkout.session.async_payment_failed') {
          const s = ev.data.object as Stripe.Checkout.Session;
          const p = (await t.query('select * from payments where stripe_session_id = $1 for update', [s.id])).rows[0];
          if (!p) result = 'unknown_session';
          else {
            paymentId = p.id;
            const paid = (ev.type === 'checkout.session.completed' && s.payment_status === 'paid') || ev.type === 'checkout.session.async_payment_succeeded';
            if (paid && s.amount_total !== p.amount_cents) result = 'amount_mismatch';
            else if (paid && p.status !== 'paid') {
              const sub = typeof s.subscription === 'string' ? s.subscription : s.subscription?.id ?? null;
              if (sub) { await t.query('update payments set stripe_subscription_id = $2 where id = $1', [p.id, sub]); p.stripe_subscription_id = sub; }
              await applyPaid(t, p, typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null); result = 'paid';
            }
            else if (paid) result = 'already_paid';
            else if (ev.type === 'checkout.session.expired' && p.status === 'open') { await t.query(`update payments set status = 'expired', closed_at = now() where id = $1`, [p.id]); result = 'expired'; }
            else if (ev.type === 'checkout.session.async_payment_failed' && p.status === 'open') { await t.query(`update payments set status = 'failed', closed_at = now() where id = $1`, [p.id]); result = 'failed'; }
            else if (ev.type === 'checkout.session.completed') result = 'awaiting_payment';
          }
        }
        else if (ev.type === 'invoice.paid' || ev.type === 'invoice.payment_failed' || ev.type === 'customer.subscription.deleted' || ev.type === 'customer.subscription.updated') {
          const o: any = ev.data.object;
          const sub: string | null = ev.type.startsWith('customer.subscription') ? o.id : (typeof o.subscription === 'string' ? o.subscription : o.subscription?.id ?? o.parent?.subscription_details?.subscription ?? null);
          const first = sub ? (await t.query(`select * from payments where stripe_subscription_id = $1 and stripe_invoice_id is null order by created_at limit 1`, [sub])).rows[0] : null;
          if (!first) result = 'unknown_subscription';
          else { paymentId = first.id; result = await applySubscriptionEvent(t, ev.type, o, sub!, first); }
        }
        await t.query('insert into stripe_events(id, type, livemode, payment_id, outcome) values ($1,$2,$3,$4,$5)', [ev.id, ev.type, ev.livemode, paymentId, result]);
        return result;
      });
      return { received: true, outcome };
    });
  });

  // RR-224: what Stripe tells THE NET about a dues subscription after the first payment. Runs as the system inside the webhook transaction.
  // A renewal is recorded as its own paid payment and moves the paid-through date; a failed renewal marks the membership past due (the dues grace
  // job takes over once the subscription ends); a subscription that ends leaves the membership to run out on its paid-through date.
  async function applySubscriptionEvent(t: Tx, type: string, o: any, sub: string, first: any): Promise<string> {
    await t.query(`select set_config('app.association_id', $1, true)`, [first.association_id]);
    const m = (await t.query(`select *, to_char(paid_through, 'YYYY-MM-DD') pt from memberships where business_id = $1 for update`, [first.business_id])).rows[0];
    const linked = !!m && m.stripe_subscription_id === sub;
    const tell = (title: string, body: string, key: string) => notify(t, { userId: first.user_id, event: 'membership.billing', title, body, link: '/portal/settings', dedupeKey: key });
    if (type === 'invoice.paid') {
      if (o.billing_reason === 'subscription_create') return 'first_invoice';
      if ((await t.query('select 1 from payments where stripe_invoice_id = $1', [o.id])).rowCount) return 'already_recorded';
      const line = o.lines?.data?.[0]?.period ?? { start: o.period_start, end: o.period_end };
      const day = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
      const start = day(line.start); const end = day(line.end - 86400);
      const ok = linked && !['suspended', 'canceled', 'expired'].includes(m.status);
      const row = (await t.query(`insert into payments(association_id, business_id, user_id, purpose, reference_id, description, amount_cents, currency, status, period_start, period_end, paid_at, closed_at, recurring, stripe_subscription_id, stripe_invoice_id, refund_reason)
        values ($1,$2,$3,'dues',$2,$4,$5,$6,$7,$8,$9,now(),now(),true,$10,$11,$12) returning id`,
        [first.association_id, first.business_id, first.user_id, first.description, o.amount_paid, o.currency ?? 'usd', ok ? 'paid' : 'refund_due', start, end, sub, o.id,
          ok ? null : 'The membership was not active when this renewal was charged.'])).rows[0];
      if (!ok) return 'refund_due';
      await t.query(`update memberships set status = 'active', paid_through = greatest(coalesce(paid_through, $2::date), $2::date), current_period_end = (greatest(coalesce(paid_through, $2::date), $2::date) + 1)::timestamptz,
        grace_until = null where id = $1`, [m.id, end]);
      // Click test P4-W05: the notice names the period Stripe charged for.
      const months = Math.round((line.end - line.start) / (86400 * 30.4));
      const every = months >= 11 ? 'Yearly' : months >= 3 ? 'Quarterly' : 'Monthly';
      await tell(`${every} dues paid: ${first.description}`, 'Your membership renewed. Stripe test mode: no real money moved.', `renew:${o.id}`);
      await audit(t, { actor: null as any, kind: 'webhook', action: 'membership.dues_renewed', targetType: 'payment', targetId: row.id, businessId: first.business_id, associationId: first.association_id, detail: { amountCents: o.amount_paid, periodEnd: end, testMode: true } });
      return 'renewed';
    }
    if (!linked) return 'not_linked';
    if (type === 'invoice.payment_failed') {
      if (m.status === 'active') await t.query(`update memberships set status = 'past_due' where id = $1`, [m.id]);
      await tell('Your dues payment did not go through', 'Stripe will try your card again over the next few days. If it keeps failing, the membership ends after the grace period. Stripe test mode: no real money moved.', `renew-fail:${o.id}`);
      return 'past_due';
    }
    if (type === 'customer.subscription.updated') {
      await t.query('update memberships set cancel_at_period_end = $2, canceled_at = case when $2 then coalesce(canceled_at, now()) else null end where id = $1', [m.id, !!o.cancel_at_period_end]);
      return o.cancel_at_period_end ? 'cancel_scheduled' : 'renewing';
    }
    await t.query('update memberships set stripe_subscription_id = null, cancel_at_period_end = false where id = $1', [m.id]);
    await tell('Your dues no longer renew automatically', `Your membership stays active through ${m.pt ?? 'the end of the period you paid for'}. Pay dues again from Membership and Settings to keep it going.`, `sub-end:${sub}`);
    return 'subscription_ended';
  }

  // What a paid checkout does. Runs as the system inside the webhook transaction, scoped to the payment's own association.
  async function applyPaid(t: Tx, p: any, intent: string | null) {
    await t.query(`update payments set status = 'paid', paid_at = now(), closed_at = now(), stripe_payment_intent = $2 where id = $1`, [p.id, intent]);
    if (p.purpose === 'dues') {
      if (p.stripe_subscription_id) await t.query(`update memberships set stripe_subscription_id = $2 where business_id = $1 and status <> 'suspended'`, [p.business_id, p.stripe_subscription_id]);
      await t.query(`update memberships set status = 'active', paid_through = greatest(coalesce(paid_through, $2::date), $2::date), current_period_end = (greatest(coalesce(paid_through, $2::date), $2::date) + 1)::timestamptz,
        started_at = coalesce(started_at, now()), grace_until = null, cancel_at_period_end = false, canceled_at = null where business_id = $1 and status <> 'suspended'`, [p.business_id, p.period_end]);
    } else if (p.purpose === 'application') {
      const ap = (await t.query('select * from membership_applications where id = $1 for update', [p.reference_id])).rows[0];
      if (ap && ['submitted', 'under_review'].includes(ap.status) && !ap.paid_payment_id) {
        await t.query('update membership_applications set paid_payment_id = $2, paid_at = now() where id = $1', [ap.id, p.id]);
      } else {
        // The application was decided or already paid before this payment arrived. The money goes back to the payer.
        await t.query(`update payments set status = 'refund_due', refund_reason = $2 where id = $1`, [p.id, 'The application was already decided or paid when this payment arrived.']);
      }
    } else if (p.purpose === 'event') {
      await t.query(`update event_registrations set status = 'confirmed' where id = $1 and status = 'pending_payment'`, [p.reference_id]);
    }
    await t.query(`select set_config('app.association_id', $1, true)`, [p.association_id]);
    await notify(t, { userId: p.user_id, event: 'payment.received', title: `Payment received: ${p.description}`, body: 'Stripe test mode. No real money moved.', link: '/portal/payments', dedupeKey: `pay:${p.id}` });
    await audit(t, { actor: null as any, kind: 'webhook', action: 'payment.paid', targetType: 'payment', targetId: p.id, businessId: p.business_id, associationId: p.association_id, detail: { purpose: p.purpose, amountCents: p.amount_cents, testMode: true } });
  }
};
