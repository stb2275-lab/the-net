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
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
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

// EI-14 metrics on the same page. Kept in this file so it runs after the network tally test above and never changes the tally while that test reads it.
test('members read their numbers by period and open the records behind each metric', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const sess = cookie.replace(/^thenet_session=/, '').split(';')[0];
  // Clear any report this test left in an earlier run that stopped part way.
  for (const r of (await (await fetch(API + `/v1/revenue-reports?businessId=${biz}`, { headers: h })).json()).reports.filter(r => String(r.earnedOn).startsWith('2001-03-05')))
    assert.equal((await fetch(API + `/v1/revenue-reports/${r.id}/delete`, { method: 'POST', headers: h, body: '{}' })).status, 200);
  const b = await chromium.launch();
  let id;
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: sess, url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/numbers');
    const sec = p.getByTestId('revenue-metrics');
    await sec.waitFor();
    assert.equal(await p.getByTestId('period-label').innerText(), 'This month');
    for (const label of ['Today', 'This week', 'This month', 'This quarter', 'This year', 'Lifetime'])
      assert.equal(await p.getByTestId('periods').getByRole('link', { name: label }).count(), 1, label);
    assert.equal(await sec.getByTestId('metric').count(), 33); // RR-89 added ten Activity figures; RR-121 added four.
    assert.equal(await sec.locator('[data-key="outstanding"] [data-testid="metric-value"]').innerText(), 'Not available');
    await p.getByTestId('periods').getByRole('link', { name: 'This quarter' }).click();
    await p.waitForURL(/period=quarter/);
    assert.equal(await p.getByTestId('period-label').innerText(), 'This quarter');

    // Add a report dated in a past month through the page's own form, then read it in a custom date range.
    const form = p.locator('form', { has: p.getByRole('heading', { name: 'Report revenue' }) });
    await form.locator('select[name="fromBusinessId"]').selectOption({ index: 1 });
    await form.locator('input[name="amountCents:c"]').fill('432.10');
    await form.locator('input[name="earnedOn"]').fill('2001-03-05');
    await form.getByRole('button', { name: 'Add revenue' }).click();
    await p.waitForURL(/ok=/);
    const mine = await (await fetch(API + `/v1/revenue-reports?businessId=${biz}`, { headers: h })).json();
    id = mine.reports.find(r => String(r.earnedOn).startsWith('2001-03-05') && r.amountCents === 43210)?.id;
    assert.ok(id, 'report saved');

    const range = p.getByTestId('custom-range');
    await range.locator('input[name="from"]').fill('2001-03-01');
    await range.locator('input[name="to"]').fill('2001-03-31');
    await range.getByRole('button', { name: 'Show custom date range' }).click();
    await p.waitForURL(/period=custom/);
    assert.equal(await p.getByTestId('period-label').innerText(), '2001-03-01 to 2001-03-31');
    assert.equal(await sec.locator('[data-key="received"] [data-testid="metric-value"]').innerText(), '$432.10');
    assert.equal(await sec.locator('[data-key="completed"] [data-testid="metric-value"]').innerText(), '1');
    assert.equal(await sec.locator('[data-key="average"] [data-testid="metric-value"]').innerText(), '$432.10');
    assert.match(await p.getByTestId('metrics-chart').innerText(), /2001-03\s+\$432\.10 received/);

    await sec.locator('[data-key="received"]').getByRole('link', { name: 'See the records' }).click();
    await p.waitForURL(/metric=received/);
    const rec = p.getByTestId('metric-records');
    await rec.waitFor();
    assert.equal(await rec.getByTestId('record-row').count(), 1);
    assert.match(await rec.innerText(), /2001-03-05.*\$432\.10/s);

    const csvUrl = await p.getByTestId('metrics-csv').getAttribute('href');
    const csv = await p.request.get(WEB + csvUrl);
    assert.equal(csv.status(), 200);
    assert.match(csv.headers()['content-type'], /text\/csv/);
    assert.match(await csv.text(), /Total business received,432\.10/);
    const rcsv = await p.request.get(WEB + await p.getByTestId('records-csv').getAttribute('href'));
    assert.match((await rcsv.text()).split('\r\n')[1], /^2001-03-05,.*,43210,$/);
    const anon = await fetch(WEB + csvUrl, { redirect: 'manual' });
    assert.equal(anon.status, 401);
  } finally {
    await b.close();
    if (id) await fetch(API + `/v1/revenue-reports/${id}/delete`, { method: 'POST', headers: h, body: '{}' });
  }
});
