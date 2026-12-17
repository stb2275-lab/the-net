// EI-17 Network revenue in the Admin console: filters by period, city, state, country, chapter, category, industry, verification and tenure,
// the summary, geography, the businesses behind the figures and the CSV download. Read only, so it never moves the network tally. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const money = c => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

test('administrators filter network revenue and see the businesses behind it', async () => {
  const { h, cookie } = await adminSession();
  const life = await (await fetch(API + '/v1/network-revenue?period=lifetime', { headers: h })).json();
  const ver = await (await fetch(API + '/v1/network-revenue?period=lifetime&verification=verified&tenure=under_6m', { headers: h })).json();
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=network');
    await p.getByTestId('network-revenue').waitFor();
    assert.equal(await p.getByTestId('network-period').innerText(), 'This year');
    const form = p.getByTestId('network-filters');
    for (const name of ['period', 'from', 'to', 'city', 'state', 'country', 'chapter', 'category', 'industry', 'verification', 'tenure'])
      assert.equal(await form.locator(`[name="${name}"]`).count(), 1, name);
    assert.match(await form.innerText(), /Business category[\s\S]*Member tenure/);
    await form.locator('select[name="period"]').selectOption('lifetime');
    await form.getByRole('button', { name: 'Apply filters' }).click();
    await p.waitForURL(/period=lifetime/);
    assert.equal(await p.getByTestId('network-period').innerText(), 'Lifetime');
    assert.match(await p.getByTestId('network-summary').innerText(), new RegExp(money(life.summary.revenueCents).replace(/\.00$/, '').replace(/[$.]/g, '\\$&')));
    assert.equal(await p.getByTestId('network-business').count(), life.businesses.length);
    await p.getByTestId('network-filters').locator('select[name="verification"]').selectOption('verified');
    await p.getByTestId('network-filters').locator('select[name="tenure"]').selectOption('under_6m');
    await p.getByTestId('network-filters').getByRole('button', { name: 'Apply filters' }).click();
    await p.waitForURL(/verification=verified/);
    assert.equal(await p.getByTestId('network-business').count(), ver.businesses.length);
    assert.match(await p.getByTestId('network-summary').innerText(), new RegExp(`${ver.summary.active} active`, "i"));
    assert.match(await p.getByTestId('network-revenue').innerText(), /transaction source/);
    const csv = await p.request.get(WEB + await p.getByTestId('network-csv').getAttribute('href'));
    assert.equal(csv.status(), 200);
    assert.equal((await csv.text()).split('\r\n')[0], 'Business,City,State,Industry,Reports,Revenue reported');
    assert.equal((await fetch(WEB + '/api/network-revenue?period=year', { redirect: 'manual' })).status, 401);
  } finally { await b.close(); }
});
