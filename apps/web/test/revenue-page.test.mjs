// Member-to-Member Revenue: the page title says what it shows, and business-to-business revenue comes before payment status.
// Needs ADMIN_CRED (see admin-login.mjs); the account must belong to a member business.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('the page is titled Member-to-Member Revenue and leads with revenue between members, payment status last', async () => {
  const { cookie } = await adminSession();
  const html = await (await fetch(WEB + '/portal/numbers', { headers: { cookie } })).text();
  assert.match(html, /<h1[^>]*>Member-to-Member Revenue/);
  assert.doesNotMatch(html, /My Numbers/);
  assert.match(html, /counted whether or not it has been paid/);
  const order = ['Revenue you generated with other members', 'Business you gave to other members', 'All of THE NET', 'How it is counted', 'Payment status'].map(h => html.indexOf(h));
  assert.ok(order.every(i => i > 0), `all sections present: ${order}`);
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'sections in order with payment status last');
  const nav = await (await fetch(WEB + '/portal', { headers: { cookie } })).text();
  assert.match(nav, /href="\/portal\/numbers"[^>]*>(<svg.*?<\/svg>)?Member-to-Member Revenue/);
});
