// Card payments in Stripe test mode (Steven, 15 December 2026: wire payments and dues to Stripe in test mode only). This environment has no Stripe
// test keys, so card payments are off: the Payments page says so, shows no pay buttons, and the API refuses to open a checkout. The checkout and
// webhook steps are covered by apps/api/test/payments.test.ts. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('with no Stripe test keys the Payments page says card payments are off and offers no checkout', async () => {
  const { h, cookie } = await adminSession();
  assert.deepEqual(await (await fetch(API + '/v1/payments/status', { headers: h })).json(), { mode: 'off', webhook: false });
  const page = await fetch(WEB + '/portal/payments', { headers: { cookie } });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes('Card payments are not turned on yet'), 'off notice');
  assert.ok(html.includes('Payment history'));
  assert.ok(!html.includes('name="purpose"'), 'no pay buttons');
  assert.ok(html.includes('href="/portal/payments"'), 'Payments link in the sidebar');
  const settings = await (await fetch(WEB + '/portal/settings', { headers: { cookie } })).text();
  assert.ok(!settings.includes('Pay dues by card'), 'no dues button while off');
  assert.ok(settings.includes('Payment history'));
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const r = await fetch(API + '/v1/payments/checkout', { method: 'POST', headers: h, body: JSON.stringify({ purpose: 'dues', businessId: me.businesses[0].id }) });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, 'payments_not_enabled');
  const w = await fetch(API + '/v1/payments/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=00' }, body: '{}' });
  assert.equal(w.status, 503, 'webhook refuses while payments are off');
});
