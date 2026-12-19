// RR-224 (Steven, 19 December 2026 12:26 UTC: dues "will be a monthly reoccurring charge"; 12:28 UTC: "build our tiers like the chambers... in
// monthly payments"). Dues open a Stripe subscription in test mode. Renewals, failed payments and the end of a subscription arrive as signed
// webhooks. Canceling or resuming tells Stripe. A turned-down applicant's subscription is stopped. Stripe's servers are stood in for.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import Stripe from 'stripe';
import { makeApp, makeAdmin, makeActiveMember, makeBusiness, register, ensurePlan, type TestApp, type User } from './helpers.js';
import { paymentHooks } from '../src/routes/v1/payments.js';

const SECRET = 'whsec_' + randomBytes(16).toString('hex');
let t: TestApp; let admin: User; let plan: string; let paused: string[] = [];
const sessions: any[] = []; const subCalls: any[] = [];
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
let n = 0;
function hook(type: string, object: Record<string, unknown>) {
  const payload = JSON.stringify({ id: `evt_md_${Date.now()}_${n++}`, object: 'event', type, livemode: false, data: { object } });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return t.app.inject({ method: 'POST', url: '/v1/payments/webhook', headers: { 'content-type': 'application/json', 'stripe-signature': header }, payload });
}
const sec = (day: string) => Math.floor(Date.parse(day + 'T12:00:00Z') / 1000);
const addDays = (day: string, d: number) => new Date(Date.parse(day + 'T00:00:00Z') + d * 864e5).toISOString().slice(0, 10);

beforeAll(async () => {
  t = await makeApp({ PAYMENTS_LIVE: 'test', STRIPE_SECRET_KEY: 'sk_test_' + randomBytes(12).toString('hex'), STRIPE_WEBHOOK_SECRET: SECRET });
  paymentHooks.client = {
    checkout: { sessions: { create: async (p: any) => { const id = 'cs_test_' + randomBytes(8).toString('hex'); sessions.push({ id, p }); return { id, url: 'https://checkout.stripe.com/c/pay/' + id }; } } },
    subscriptions: {
      update: async (id: string, p: any) => { subCalls.push({ op: 'update', id, p }); return { id, cancel_at_period_end: !!p.cancel_at_period_end }; },
      cancel: async (id: string) => { subCalls.push({ op: 'cancel', id }); return { id }; },
    },
  };
  admin = await makeAdmin(t);
  plan = await ensurePlan(t, admin);
  paused = (await q(`update membership_drives set status = 'draft' where status = 'active' returning id`)).map(r => r.id);
});
afterAll(async () => {
  paymentHooks.client = null;
  if (paused.length) await q(`update membership_drives set status = 'active' where id = any($1::uuid[])`, [paused]);
  await t.app.close(); await t.db.close();
});

describe('monthly recurring dues', () => {
  const sub = 'sub_test_' + randomBytes(6).toString('hex');
  let m: { user: User; business: { id: string } };

  it('dues open a monthly subscription; the first payment ties the membership to it', async () => {
    m = await makeActiveMember(t, admin, 'Monthly Dues Roofing');
    const r = await go(m.user, 'POST', '/v1/payments/checkout', { purpose: 'dues', businessId: m.business.id });
    expect(r.statusCode, r.body).toBe(201);
    const s = sessions.at(-1);
    expect(s.p).toMatchObject({ mode: 'subscription', subscription_data: { metadata: { paymentId: r.json().paymentId } } });
    expect(s.p.line_items[0].price_data).toMatchObject({ unit_amount: 5000, recurring: { interval: 'month', interval_count: 1 } });
    expect((await hook('checkout.session.completed', { object: 'checkout.session', id: s.id, payment_status: 'paid', amount_total: 5000, subscription: sub })).json().outcome).toBe('paid');
    expect((await q('select stripe_subscription_id s, recurring from payments where id = $1', [r.json().paymentId]))[0]).toEqual({ s: sub, recurring: true });
    expect((await q('select stripe_subscription_id s, status from memberships where business_id = $1', [m.business.id]))[0]).toEqual({ s: sub, status: 'active' });
    const st = (await go(m.user, 'GET', `/v1/membership/status?businessId=${m.business.id}`)).json().membership;
    expect(st).toMatchObject({ autoRenew: true, onCardSubscription: true });
    const again = await go(m.user, 'POST', '/v1/payments/checkout', { purpose: 'dues', businessId: m.business.id });
    expect(again.json().error).toBe('dues_renew_automatically');
  });

  it('each renewal Stripe charges is recorded once and moves the paid-through date', async () => {
    const before = (await q(`select to_char(paid_through, 'YYYY-MM-DD') d from memberships where business_id = $1`, [m.business.id]))[0].d as string;
    const start = addDays(before, 1); const endExcl = addDays(before, 31);
    const inv = { object: 'invoice', id: 'in_test_' + randomBytes(5).toString('hex'), subscription: sub, billing_reason: 'subscription_cycle', amount_paid: 5000, currency: 'usd',
      lines: { data: [{ period: { start: sec(start), end: sec(endExcl) } }] } };
    expect((await hook('invoice.paid', { object: 'invoice', id: 'in_first', subscription: sub, billing_reason: 'subscription_create', amount_paid: 5000 })).json().outcome).toBe('first_invoice');
    expect((await hook('invoice.paid', inv)).json().outcome).toBe('renewed');
    expect((await hook('invoice.paid', inv)).json().outcome).toBe('already_recorded');
    const rows = await q(`select status, amount_cents, to_char(period_end, 'YYYY-MM-DD') pe from payments where stripe_invoice_id = $1`, [inv.id]);
    expect(rows).toEqual([{ status: 'paid', amount_cents: 5000, pe: addDays(endExcl, -1) }]);
    expect((await q(`select to_char(paid_through, 'YYYY-MM-DD') d from memberships where business_id = $1`, [m.business.id]))[0].d).toBe(addDays(endExcl, -1));
    expect((await q(`select count(*)::int c from notifications where user_id = $1 and title like 'Monthly dues paid:%'`, [m.user.id]))[0].c).toBe(1);
  });

  it('a failed renewal marks the membership past due and tells the owner', async () => {
    expect((await hook('invoice.payment_failed', { object: 'invoice', id: 'in_fail_' + n, subscription: sub })).json().outcome).toBe('past_due');
    expect((await q('select status from memberships where business_id = $1', [m.business.id]))[0].status).toBe('past_due');
    expect((await q(`select count(*)::int c from notifications where user_id = $1 and title = 'Your dues payment did not go through'`, [m.user.id]))[0].c).toBe(1);
  });

  it('canceling and resuming tell Stripe; when the subscription ends the membership runs out on its paid-through date', async () => {
    const c = await go(m.user, 'POST', '/v1/membership/cancel', { businessId: m.business.id });
    expect(c.statusCode, c.body).toBe(200); expect(c.json().stripeSubscription).toBe('renewal_stopped');
    expect(subCalls.at(-1)).toEqual({ op: 'update', id: sub, p: { cancel_at_period_end: true } });
    expect((await go(m.user, 'POST', '/v1/membership/resume', { businessId: m.business.id })).statusCode).toBe(200);
    expect(subCalls.at(-1)).toEqual({ op: 'update', id: sub, p: { cancel_at_period_end: false } });
    expect((await hook('customer.subscription.deleted', { object: 'subscription', id: sub, cancel_at_period_end: false })).json().outcome).toBe('subscription_ended');
    expect((await q('select stripe_subscription_id s from memberships where business_id = $1', [m.business.id]))[0].s).toBeNull();
    expect((await q(`select count(*)::int c from notifications where user_id = $1 and title = 'Your dues no longer renew automatically'`, [m.user.id]))[0].c).toBe(1);
  });

  it('the first dues paid at sign-up start the subscription; approval ties it to the membership, a turn-down stops it in Stripe', async () => {
    async function signUp(name: string, s: string) {
      const u = await register(t, name + ' Owner'); const b = await makeBusiness(t, u, name);
      const app = (await go(u, 'POST', '/v1/membership/applications', { businessId: b.id, attest: true })).json().applicationId as string;
      expect((await go(u, 'POST', '/v1/payments/checkout', { purpose: 'application', applicationId: app, planId: plan })).statusCode).toBe(201);
      expect(sessions.at(-1).p.mode).toBe('subscription');
      expect((await hook('checkout.session.completed', { object: 'checkout.session', id: sessions.at(-1).id, payment_status: 'paid', amount_total: 5000, subscription: s })).json().outcome).toBe('paid');
      return { b, app };
    }
    const s1 = 'sub_test_ok_' + n; const s2 = 'sub_test_no_' + n;
    const ok = await signUp('Monthly Signup Bakery', s1);
    expect((await go(admin, 'POST', `/v1/admin/applications/${ok.app}/decision`, { decision: 'approve' })).statusCode).toBe(200);
    expect((await q('select status, stripe_subscription_id s from memberships where business_id = $1', [ok.b.id]))[0]).toEqual({ status: 'active', s: s1 });
    const no = await signUp('Monthly Signup Tailor', s2);
    const d = await go(admin, 'POST', `/v1/admin/applications/${no.app}/decision`, { decision: 'reject', note: 'Outside the service area' });
    expect(d.statusCode, d.body).toBe(200);
    expect(subCalls.at(-1)).toEqual({ op: 'cancel', id: s2 });
  });
});

describe('chamber-style membership levels', () => {
  it('up to eight levels, each with who it is for, billed monthly unless the office picks yearly', async () => {
    const r = await go(admin, 'POST', '/v1/admin/membership/types', { tierRank: 6, nameEn: 'Corporate ' + n, whoFor: 'Businesses with 50 or more employees', priceCents: 21000 });
    expect(r.statusCode, r.body).toBe(201);
    expect((await go(admin, 'POST', '/v1/admin/membership/types', { tierRank: 9, nameEn: 'Too many' })).statusCode).toBe(400);
    const row = (await q('select billing_interval, who_for from membership_plans where id = $1', [r.json().id]))[0];
    expect(row).toEqual({ billing_interval: 'month', who_for: 'Businesses with 50 or more employees' });
    const taken = (await q(`select id from membership_plans where tier_rank = 6 and active and id <> $1`, [r.json().id]))[0];
    if (taken) await q('update membership_plans set active = false where id = $1', [taken.id]);
    expect((await go(admin, 'POST', `/v1/admin/membership/types/${r.json().id}/offer`, { active: true })).statusCode).toBe(200);
    const pub = (await t.app.inject({ method: 'GET', url: '/v1/membership/plans', headers: { 'x-thenet-association': 'the-net' } })).json();
    expect((pub.plans ?? pub).find((p: any) => p.id === r.json().id)).toMatchObject({ tierRank: 6, whoFor: 'Businesses with 50 or more employees', priceCents: 21000, interval: 'month' });
    await go(admin, 'POST', `/v1/admin/membership/types/${r.json().id}/offer`, { active: false });
  });
});
