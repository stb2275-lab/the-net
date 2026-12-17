// Member-to-Member Revenue (Steven 2026-12-17: members just report revenue from relationships made in the network; add up what they say;
// information only; the tally can be on the front page). A member reports revenue in the portal, the totals add it up as entered, and the
// running network tally on the home page moves by the same amount. Needs ADMIN_CRED (the preview member reports; three test businesses also report).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const today = new Date().toISOString().slice(0, 10);

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now() + Math.floor(Math.random() * 1000); const name = `${label} ${stamp}`; const email = `rev-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Revenue test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Revenue website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}
const usd = c => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

test('members report revenue, it adds up as reported, and the home page shows the running network tally', async () => {
  const { h, cookie } = await adminSession();
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const mine = me.businesses[0].id;
  const others = [await memberBusiness(h, 'Rev Partner One'), await memberBusiness(h, 'Rev Partner Two'), await memberBusiness(h, 'Rev Partner Three')];
  const added = [];
  try {
    // Three other businesses report, so the network total is shown; two of them name the preview member's business, with figures that differ.
    for (const [i, o] of others.entries()) {
      const r = await fetch(API + '/v1/revenue-reports', { method: 'POST', headers: { ...base, authorization: `Bearer ${o.token}` }, body: JSON.stringify({ businessId: o.businessId, fromBusinessId: i < 2 ? mine : others[0].businessId, amountCents: (i + 1) * 10000, earnedOn: today }) });
      assert.equal(r.status, 201); added.push([o, (await r.json()).id]);
    }
    const before = (await (await fetch(API + '/v1/revenue-reports/network', { headers: base })).json()).network;
    assert.ok(before.amountCents != null);
    const b = await chromium.launch();
    try {
      const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
      await p.goto(WEB + '/');
      assert.equal((await p.getByTestId('revenue-tally').locator('.tally-figure').innerText()).trim(), usd(before.amountCents));
      await p.goto(WEB + '/portal');
      await p.getByRole('link', { name: 'Member-to-Member Revenue' }).first().click();
      await p.waitForURL(/\/portal\/numbers/);
      assert.match(await p.locator('h1').innerText(), /Member-to-Member Revenue/);
      assert.equal(await p.getByText('Payment status').count(), 0);
      assert.equal(await p.getByRole('button', { name: /confirm/i }).count() + await p.getByText(/Confirmation request|Of that, confirmed|confirmed by the other member/).count(), 0, 'nothing on the page asks for or counts confirmation');
      await p.getByText(/information only/).first().waitFor();
      const form = p.locator('form:has(h2:text("Report revenue"))');
      await form.locator('select[name="fromBusinessId"]').selectOption(others[1].businessId).catch(async () => { await form.locator('select[name="fromBusinessId"]').selectOption({ index: 1 }); });
      await form.locator('input[name="amountCents:c"]').fill('1234.50');
      await form.locator('input[name="note"]').fill('Website build referral');
      await form.getByRole('button', { name: 'Add revenue' }).click();
      await p.waitForURL(/ok=1/);
      const row = p.getByTestId('revenue-row').filter({ hasText: 'Website build referral' });
      await row.waitFor(); assert.match(await row.innerText(), /\$1,234\.50/);
      const after = (await (await fetch(API + '/v1/revenue-reports/network', { headers: base })).json()).network;
      assert.equal(after.amountCents, before.amountCents + 123450);
      await p.goto(WEB + '/?t=' + Date.now());
      assert.equal((await p.getByTestId('revenue-tally').locator('.tally-figure').innerText()).trim(), usd(after.amountCents));
      // Removing the report takes it back out of the tally.
      await p.goto(WEB + '/portal/numbers?check=remove');
      await p.getByTestId('revenue-row').filter({ hasText: 'Website build referral' }).getByRole('button', { name: 'Remove' }).click();
      await p.waitForURL(/ok=1/);
      assert.equal((await (await fetch(API + '/v1/revenue-reports/network', { headers: base })).json()).network.amountCents, before.amountCents);
      // The old Business Impact address opens the same page.
      await p.goto(WEB + '/portal/impact'); await p.waitForURL(/\/portal\/numbers/);
    } finally { await b.close(); }
  } finally {
    for (const [o, id] of added) await fetch(API + `/v1/revenue-reports/${id}/delete`, { method: 'POST', headers: { ...base, authorization: `Bearer ${o.token}` } });
    for (const o of others) await fetch(API + `/v1/admin/membership/complimentary/${o.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
