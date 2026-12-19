// Steven, 19 December 2026 (03:07 and 03:12 UTC): membership is paid, the card is taken at sign-up, and no one gets in without paying.
// Administrators can still let a business in for free with a reason. Stripe's servers are stood in for; the webhook signature is checked
// with Stripe's own library and a local secret. Test mode only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import Stripe from 'stripe';
import { makeApp, makeAdmin, makeBusiness, register, ensurePlan, type TestApp, type User } from './helpers.js';
import { paymentHooks } from '../src/routes/v1/payments.js';

const SECRET = 'whsec_' + randomBytes(16).toString('hex');
let t: TestApp; let admin: User; let plan: string; let paused: string[] = [];
const sessions: string[] = [];
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
let n = 0;
function paidHook(session: string, amount: number) {
  const payload = JSON.stringify({ id: `evt_signup_${Date.now()}_${n++}`, object: 'event', type: 'checkout.session.completed', livemode: false,
    data: { object: { object: 'checkout.session', id: session, payment_status: 'paid', amount_total: amount, payment_intent: 'pi_test_' + n } } });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return t.app.inject({ method: 'POST', url: '/v1/payments/webhook', headers: { 'content-type': 'application/json', 'stripe-signature': header }, payload });
}
async function apply(name: string) {
  const u = await register(t, name + ' Owner');
  const b = await makeBusiness(t, u, name);
  const ap = await go(u, 'POST', '/v1/membership/applications', { businessId: b.id, attest: true });
  expect(ap.statusCode).toBe(201);
  return { u, b, app: ap.json().applicationId as string };
}
async function payFor(x: { u: User; app: string }) {
  const r = await go(x.u, 'POST', '/v1/payments/checkout', { purpose: 'application', applicationId: x.app, planId: plan });
  expect(r.statusCode).toBe(201);
  const s = sessions.at(-1)!;
  expect((await paidHook(s, 5000)).json().outcome).toBe('paid');
  return r.json().paymentId as string;
}

beforeAll(async () => {
  t = await makeApp({ PAYMENTS_LIVE: 'test', STRIPE_SECRET_KEY: 'sk_test_' + randomBytes(12).toString('hex'), STRIPE_WEBHOOK_SECRET: SECRET });
  paymentHooks.client = { checkout: { sessions: { create: async () => { const id = 'cs_test_' + randomBytes(8).toString('hex'); sessions.push(id); return { id, url: 'https://checkout.stripe.com/c/pay/' + id }; } } } };
  admin = await makeAdmin(t);
  plan = await ensurePlan(t, admin);
  paused = (await q(`update membership_drives set status = 'draft' where status = 'active' returning id`)).map(r => r.id);
});
afterAll(async () => {
  paymentHooks.client = null;
  if (paused.length) await q(`update membership_drives set status = 'active' where id = any($1::uuid[])`, [paused]);
  await t.app.close(); await t.db.close();
});

describe('paid membership at sign-up', () => {
  it('takes the first dues with the application, at the amount on THE NET plan', async () => {
    const x = await apply('Signup Paid Plumbing');
    const other = await register(t, 'Signup Stranger');
    expect((await go(other, 'POST', '/v1/payments/checkout', { purpose: 'application', applicationId: x.app, planId: plan })).statusCode).toBe(404);
    const pid = await payFor(x);
    const ap = (await q('select paid_payment_id, plan_id, pay_interval from membership_applications where id = $1', [x.app]))[0];
    expect(ap).toMatchObject({ paid_payment_id: pid, plan_id: plan, pay_interval: 'month' });
    expect((await go(x.u, 'POST', '/v1/payments/checkout', { purpose: 'application', applicationId: x.app, planId: plan })).json().error).toBe('already_paid');
    const list = (await go(admin, 'GET', '/v1/admin/applications?status=submitted')).json().applications.find((a: any) => a.id === x.app);
    expect(list.payment).toMatchObject({ paid: true, amountCents: 5000 });
  });

  it('the applicant cannot mark the application paid themselves', async () => {
    const x = await apply('Signup Forger Co');
    const pay = (await q(`select id from payments where status = 'paid' limit 1`))[0].id;
    const forged = await t.db.tx({ userId: x.u.id, mfa: false, associationId: (await q(`select id from associations where slug = 'the-net'`))[0].id },
      (c: any) => c.query('update membership_applications set paid_payment_id = $2, paid_at = now() where id = $1', [x.app, pay])).catch((e: Error) => e);
    expect(String(forged)).toMatch(/application_payment_system_only|permission|42501/);
  });

  it('approving a paid application makes the membership active for the period paid, starting that day', async () => {
    const x = await apply('Signup Active Painting');
    await payFor(x);
    const d = await go(admin, 'POST', `/v1/admin/applications/${x.app}/decision`, { decision: 'approve' });
    expect(d.statusCode).toBe(200);
    const m = (await q(`select status, plan_id, paid_through::text pt, complimentary from memberships where business_id = $1`, [x.b.id]))[0];
    expect(m).toMatchObject({ status: 'active', plan_id: plan, complimentary: false });
    const today = (await q(`select current_date::text d, (current_date + interval '1 month' - interval '1 day')::date::text e`))[0];
    expect(m.pt).toBe(today.e);
  });

  it('refuses to approve an unpaid application unless it is free for a reason or paid at the office', async () => {
    const x = await apply('Signup Unpaid Bakery');
    const r = await go(admin, 'POST', `/v1/admin/applications/${x.app}/decision`, { decision: 'approve' });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe('application_not_paid');
    expect((await q('select count(*)::int c from memberships where business_id = $1', [x.b.id]))[0].c).toBe(0);
    expect((await go(admin, 'POST', `/v1/admin/applications/${x.app}/decision`, { decision: 'approve', freeCategory: 'incubator' })).statusCode).toBe(400);
  });

  it('lets the office approve a free membership with one of the named reasons', async () => {
    const x = await apply('Signup Youth Design');
    const r = await go(admin, 'POST', `/v1/admin/applications/${x.app}/decision`, { decision: 'approve', freeCategory: 'young_owner', freeReason: 'Nineteen year old owner in the incubator cohort' });
    expect(r.statusCode).toBe(200);
    const m = (await q(`select status, complimentary, comp_category, comp_reason from memberships where business_id = $1`, [x.b.id]))[0];
    expect(m).toMatchObject({ status: 'active', complimentary: true, comp_category: 'young_owner', comp_reason: 'Nineteen year old owner in the incubator cohort' });
    expect((await q(`select category from membership_comp_history where business_id = $1`, [x.b.id]))[0].category).toBe('young_owner');
  });

  it('a member paying the office keeps the approved, not yet paid standing until the office records the payment', async () => {
    const x = await apply('Signup Check Payer');
    expect((await go(admin, 'POST', `/v1/admin/applications/${x.app}/decision`, { decision: 'approve', payOutside: 'Pays by check at the office' })).statusCode).toBe(200);
    expect((await q(`select status from memberships where business_id = $1`, [x.b.id]))[0].status).toBe('approved_unpaid');
    expect((await q(`select pay_outside_note from membership_applications where id = $1`, [x.app]))[0].pay_outside_note).toBe('Pays by check at the office');
  });

  it('a turned down paid application is owed a refund, which the office records once refunded', async () => {
    const x = await apply('Signup Declined Movers');
    const pid = await payFor(x);
    const r = await go(admin, 'POST', `/v1/admin/applications/${x.app}/decision`, { decision: 'reject', note: 'Outside the service area' });
    expect(r.json()).toMatchObject({ status: 'rejected', refundDue: pid });
    expect((await q(`select status, refund_reason from payments where id = $1`, [pid]))[0]).toMatchObject({ status: 'refund_due', refund_reason: 'Application not approved' });
    expect((await q(`select count(*)::int c from notifications where user_id = $1 and event_key = 'payment.refund_due'`, [x.u.id]))[0].c).toBe(1);
    const due = (await go(admin, 'GET', '/v1/admin/refunds')).json().refunds;
    expect(due.find((d: any) => d.paymentId === pid)).toMatchObject({ amountCents: 5000, reason: 'Application not approved' });
    expect((await go(x.u, 'GET', '/v1/admin/refunds')).statusCode).toBe(403);
    expect((await go(admin, 'POST', `/v1/admin/refunds/${pid}/done`, { reference: 're_test_123' })).statusCode).toBe(200);
    expect((await q(`select status, refund_reference from payments where id = $1`, [pid]))[0]).toMatchObject({ status: 'refunded', refund_reference: 're_test_123' });
    expect((await go(admin, 'POST', `/v1/admin/refunds/${pid}/done`, { reference: 're_test_123' })).statusCode).toBe(404);
  });

  it('a payment that arrives after the application was decided is marked for refund, never applied', async () => {
    const x = await apply('Signup Late Card');
    const r = await go(x.u, 'POST', '/v1/payments/checkout', { purpose: 'application', applicationId: x.app, planId: plan });
    expect(r.statusCode).toBe(201);
    await go(admin, 'POST', `/v1/admin/applications/${x.app}/decision`, { decision: 'reject', note: 'Not a fit' });
    expect((await paidHook(sessions.at(-1)!, 5000)).json().outcome).toBe('paid');
    expect((await q(`select status from payments where id = $1`, [r.json().paymentId]))[0].status).toBe('refund_due');
    expect((await q(`select paid_payment_id from membership_applications where id = $1`, [x.app]))[0].paid_payment_id).toBe(null);
  });
});
