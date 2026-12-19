// Card payments in Stripe test mode only (Steven, 15 December 2026: wire payments and dues to Stripe in test mode only; TruTech Services Inc account;
// test keys come from server settings he sets). The amount comes from THE NET's records; the payer types card details on Stripe's page; only a
// signature-checked webhook marks a payment paid, once. Stripe's servers are stood in for here because no test keys are set in this environment;
// the signature check uses Stripe's own library with a local secret.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import Stripe from 'stripe';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, register, type TestApp, type User } from './helpers.js';
import { paymentHooks } from '../src/routes/v1/payments.js';

type M = { user: User; business: { id: string } };
const SECRET = 'whsec_' + randomBytes(16).toString('hex');
let t: TestApp; let off: TestApp; let admin: User; let m: M; let stranger: User; let paused: string[] = [];
const created: any[] = [];
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const call = (app: TestApp, u: User | null, method: string, url: string, payload?: unknown) => app.app.inject({ method: method as any, url: '/v1/payments' + url, headers: u ? u.auth : {}, payload: payload as any });
let n = 0;
function webhook(type: string, session: Record<string, unknown>, opts: { secret?: string; livemode?: boolean; id?: string } = {}) {
  const payload = JSON.stringify({ id: opts.id ?? `evt_test_${Date.now()}_${n++}`, object: 'event', type, livemode: opts.livemode ?? false, data: { object: { object: 'checkout.session', ...session } } });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: opts.secret ?? SECRET });
  return t.app.inject({ method: 'POST', url: '/v1/payments/webhook', headers: { 'content-type': 'application/json', 'stripe-signature': header }, payload });
}

beforeAll(async () => {
  t = await makeApp({ PAYMENTS_LIVE: 'test', STRIPE_SECRET_KEY: 'sk_test_' + randomBytes(12).toString('hex'), STRIPE_WEBHOOK_SECRET: SECRET });
  off = await makeApp();
  paymentHooks.client = { checkout: { sessions: { create: async (p: any, o: any) => { created.push({ p, o }); const id = 'cs_test_' + randomBytes(8).toString('hex'); return { id, url: 'https://checkout.stripe.com/c/pay/' + id }; } } } };
  admin = await makeAdmin(t);
  m = await makeActiveMember(t, admin, 'Payer Roofing');
  stranger = await register(t, 'Stranger');
  paused = (await q(`update membership_drives set status = 'draft' where status = 'active' returning id`)).map(r => r.id);
});
afterAll(async () => {
  paymentHooks.client = null;
  if (paused.length) await q(`update membership_drives set status = 'active' where id = any($1::uuid[])`, [paused]);
  await t.app.close(); await t.db.close(); await off.app.close(); await off.db.close();
});

describe('card payments in Stripe test mode', () => {
  it('stays off with no test keys and never opens a checkout', async () => {
    expect((await call(off, null, 'GET', '/status')).json()).toMatchObject({ mode: 'off' });
    const r = await call(off, m.user, 'POST', '/checkout', { purpose: 'dues', businessId: m.business.id });
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toBe('payments_not_enabled');
  });

  it('refuses a live secret key in test mode at start up', async () => {
    await expect(makeApp({ PAYMENTS_LIVE: 'test', STRIPE_SECRET_KEY: 'sk_live_abc' })).rejects.toThrow(/test key/);
  });

  it('opens a dues checkout for the amount on THE NET plan, for owners and managers only', async () => {
    expect((await call(t, stranger, 'POST', '/checkout', { purpose: 'dues', businessId: m.business.id })).statusCode).toBe(403);
    const r = await call(t, m.user, 'POST', '/checkout', { purpose: 'dues', businessId: m.business.id, amountCents: 1 } as any);
    expect(r.statusCode).toBe(201);
    expect(r.json().url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    const sent = created.at(-1);
    expect(sent.p.line_items[0].price_data.unit_amount).toBe(5000);
    // RR-224 (Steven, 19 December 2026 12:26 UTC): dues are a monthly recurring charge, so a monthly plan opens a Stripe subscription.
    expect(sent.p.mode).toBe('subscription');
    expect(sent.p.line_items[0].price_data.recurring).toEqual({ interval: 'month', interval_count: 1 });
    expect(sent.p.metadata.paymentId).toBe(r.json().paymentId);
    expect(sent.o.idempotencyKey).toBe('thenet-checkout-' + r.json().paymentId);
    const row = (await q('select * from payments where id = $1', [r.json().paymentId]))[0];
    expect(row).toMatchObject({ status: 'open', amount_cents: 5000, livemode: false, purpose: 'dues' });
  });

  it('says plainly when the dues amount is not set', async () => {
    const other = await makeActiveMember(t, admin, 'Unpriced Co');
    await q(`update memberships set plan_id = null where business_id = $1`, [other.business.id]);
    const r = await call(t, other.user, 'POST', '/checkout', { purpose: 'dues', businessId: other.business.id });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe('dues_amount_not_set');
  });

  it('refuses webhooks with a bad signature or from live mode, and ignores unknown sessions', async () => {
    expect((await webhook('checkout.session.completed', { id: 'cs_test_x', payment_status: 'paid', amount_total: 5000 }, { secret: 'whsec_wrong' })).statusCode).toBe(400);
    expect((await webhook('checkout.session.completed', { id: 'cs_test_x', payment_status: 'paid', amount_total: 5000 }, { livemode: true })).json().error).toBe('live_event_refused');
    expect((await webhook('checkout.session.completed', { id: 'cs_test_unknown', payment_status: 'paid', amount_total: 5000 })).json().outcome).toBe('unknown_session');
  });

  it('a paid webhook extends paid-through once, notifies the payer, and a repeat changes nothing', async () => {
    const r = await call(t, m.user, 'POST', '/checkout', { purpose: 'dues', businessId: m.business.id });
    const pay = (await q('select * from payments where id = $1', [r.json().paymentId]))[0];
    const before = (await q('select paid_through from memberships where business_id = $1', [m.business.id]))[0].paid_through;
    expect((await webhook('checkout.session.completed', { id: pay.stripe_session_id, payment_status: 'paid', amount_total: 4000 })).json().outcome).toBe('amount_mismatch');
    const id = 'evt_test_once_' + Date.now();
    const w = await webhook('checkout.session.completed', { id: pay.stripe_session_id, payment_status: 'paid', amount_total: 5000, payment_intent: 'pi_test_1' }, { id });
    expect(w.json().outcome).toBe('paid');
    const after = (await q('select paid_through, status from memberships where business_id = $1', [m.business.id]))[0];
    expect(after.status).toBe('active');
    expect(new Date(after.paid_through).getTime()).toBeGreaterThan(new Date(before).getTime());
    expect(String(pay.period_end)).toBe(String((await q('select period_end from payments where id = $1', [pay.id]))[0].period_end));
    expect((await webhook('checkout.session.completed', { id: pay.stripe_session_id, payment_status: 'paid', amount_total: 5000 }, { id })).json().outcome).toBe('duplicate');
    expect((await q('select paid_through from memberships where business_id = $1', [m.business.id]))[0].paid_through).toEqual(after.paid_through);
    const notes = await q(`select title from notifications where user_id = $1 and event_key = 'payment.received'`, [m.user.id]);
    expect(notes.length).toBe(1);
    const list = (await call(t, m.user, 'GET', `/?businessId=${m.business.id}`)).json();
    expect(list.payments.find((p: any) => p.id === pay.id)).toMatchObject({ status: 'paid', testMode: true, amountCents: 5000 });
    expect((await call(t, stranger, 'GET', `/?businessId=${m.business.id}`)).statusCode).toBe(403);
    expect((await call(t, stranger, 'GET', '/')).json().payments).toEqual([]);
  });

  it('an expired checkout is closed and a new one can start', async () => {
    const r = await call(t, m.user, 'POST', '/checkout', { purpose: 'dues', businessId: m.business.id });
    const pay = (await q('select * from payments where id = $1', [r.json().paymentId]))[0];
    expect((await webhook('checkout.session.expired', { id: pay.stripe_session_id, payment_status: 'unpaid', amount_total: 5000 })).json().outcome).toBe('expired');
    expect((await q('select status from payments where id = $1', [pay.id]))[0].status).toBe('expired');
    expect((await call(t, m.user, 'POST', '/checkout', { purpose: 'dues', businessId: m.business.id })).statusCode).toBe(201);
  });

  it('sponsorship payment opens only after approval and when the tier has a price', async () => {
    const tier = (await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/tiers', headers: admin.auth, payload: { key: 'paytier' + Date.now().toString(36).slice(-6), name: 'Paid tier', rank: 3, priceCents: 120000, interval: 'year' } })).json().id;
    const ap = (await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/applications', headers: m.user.auth, payload: { businessId: m.business.id, tierId: tier } })).json().id;
    expect((await call(t, m.user, 'POST', '/checkout', { purpose: 'sponsorship', applicationId: ap })).json().error).toBe('sponsorship_not_approved');
    await q(`update sponsor_applications set status = 'approved' where id = $1`, [ap]);
    const r = await call(t, m.user, 'POST', '/checkout', { purpose: 'sponsorship', applicationId: ap });
    expect(r.statusCode).toBe(201);
    expect(created.at(-1).p.line_items[0].price_data.unit_amount).toBe(120000);
    expect((await call(t, stranger, 'POST', '/checkout', { purpose: 'sponsorship', applicationId: ap })).statusCode).toBe(404); // RR-53: approved applications are no longer readable by other members, so a stranger cannot learn the application exists.
    await q(`update sponsor_applications set status = 'ended' where id = $1`, [ap]);
  });

  it('a paid event ticket stays pending until the webhook confirms the payment', async () => {
    const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
    const host = await makeNetworkHost(t, admin, 'Ticket Host');
    const ev = await t.app.inject({ method: 'POST', url: '/v1/events', headers: host.user.auth, payload: { organizerBusinessId: host.business.id, kind: 'networking', title: 'Paid Mixer',
      description: 'Paid ticket test', startsAt: inDays(8), endsAt: inDays(8, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', refundPolicy: 'Full refund up to 48 hours before', tickets: [{ name: 'Seat', priceCents: 2500 }] } });
    expect(ev.statusCode, ev.body).toBe(201);
    await t.app.inject({ method: 'POST', url: `/v1/events/${ev.json().id}/publish`, headers: host.user.auth });
    const reg = await t.app.inject({ method: 'POST', url: `/v1/events/${ev.json().id}/register`, headers: m.user.auth, payload: { policyAccepted: true } });
    const regId = reg.json().registrationId;
    expect((await q('select status from event_registrations where id = $1', [regId]))[0].status).toBe('pending_payment');
    expect((await call(t, host.user, 'POST', '/checkout', { purpose: 'event', registrationId: regId })).statusCode).toBe(404);
    const r = await call(t, m.user, 'POST', '/checkout', { purpose: 'event', registrationId: regId });
    expect(r.statusCode).toBe(201);
    expect(created.at(-1).p.line_items[0].price_data.unit_amount).toBe(2500);
    const pay = (await q('select * from payments where id = $1', [r.json().paymentId]))[0];
    expect((await webhook('checkout.session.completed', { id: pay.stripe_session_id, payment_status: 'paid', amount_total: 2500 })).json().outcome).toBe('paid');
    expect((await q('select status from event_registrations where id = $1', [regId]))[0].status).toBe('confirmed');
  });
});
