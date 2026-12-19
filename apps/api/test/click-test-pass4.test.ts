// Click test pass 4 (website at f62ba5a): P4-W02 membership dates go out as plain calendar dates; P4-W04 payment periods go out as plain
// calendar dates so the Payments page can show them; P4-W05 a yearly renewal notice says yearly; P4-W06 a membership that comes with a
// sponsorship says so (checked in sponsor-membership.test.ts). Stripe's servers are stood in for.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import Stripe from 'stripe';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { paymentHooks } from '../src/routes/v1/payments.js';

const SECRET = 'whsec_' + randomBytes(16).toString('hex');
let t: TestApp; let admin: User;
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
let n = 0;
function hook(type: string, object: Record<string, unknown>) {
  const payload = JSON.stringify({ id: `evt_p4_${Date.now()}_${n++}`, object: 'event', type, livemode: false, data: { object } });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return t.app.inject({ method: 'POST', url: '/v1/payments/webhook', headers: { 'content-type': 'application/json', 'stripe-signature': header }, payload });
}
beforeAll(async () => {
  t = await makeApp({ PAYMENTS_LIVE: 'test', STRIPE_SECRET_KEY: 'sk_test_' + randomBytes(12).toString('hex'), STRIPE_WEBHOOK_SECRET: SECRET });
  paymentHooks.client = { checkout: { sessions: { create: async () => ({ id: 'cs_test_x', url: 'https://checkout.stripe.com/c/pay/x' }) } } };
  admin = await makeAdmin(t);
});
afterAll(async () => { paymentHooks.client = null; await t.app.close(); await t.db.close(); });

describe('click test pass 4', () => {
  it('membership and payment dates are plain calendar dates; a yearly renewal says yearly', async () => {
    const m = await makeActiveMember(t, admin, 'Pass Four Corporate');
    const sub = 'sub_test_p4_' + randomBytes(4).toString('hex');
    await q(`update memberships set paid_through = date '2027-01-18', stripe_subscription_id = $2 where business_id = $1`, [m.business.id, sub]);
    await q(`insert into payments(association_id, business_id, user_id, purpose, reference_id, description, amount_cents, status, period_start, period_end, recurring, stripe_subscription_id, paid_at)
      select association_id, $1, $2, 'dues', $1, 'Corporate membership dues', 480000, 'paid', date '2026-01-19', date '2027-01-18', true, $3, now() from businesses where id = $1`, [m.business.id, m.user.id, sub]);
    const st = (await t.app.inject({ method: 'GET', url: `/v1/membership/status?businessId=${m.business.id}`, headers: m.user.auth })).json().membership;
    expect(st.paidThrough).toBe('2027-01-18');
    const pays = (await t.app.inject({ method: 'GET', url: `/v1/payments?businessId=${m.business.id}`, headers: m.user.auth })).json().payments;
    expect(pays.find((p: any) => p.amountCents === 480000)).toMatchObject({ periodStart: '2026-01-19', periodEnd: '2027-01-18' });
    const yr = (d: string) => Math.floor(Date.parse(d + 'T12:00:00Z') / 1000);
    const inv = { object: 'invoice', id: 'in_p4_' + n, subscription: sub, billing_reason: 'subscription_cycle', amount_paid: 480000, currency: 'usd', lines: { data: [{ period: { start: yr('2027-01-19'), end: yr('2028-01-19') } }] } };
    expect((await hook('invoice.paid', inv)).json().outcome).toBe('renewed');
    const titles = (await q(`select title from notifications where user_id = $1 and title like '%dues paid:%'`, [m.user.id])).map(r => r.title);
    expect(titles).toEqual(['Yearly dues paid: Corporate membership dues']);
  });
});
