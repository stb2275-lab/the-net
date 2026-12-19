// RR-89 (S25-0480, 0481, 0486): two visitors open a member's public page and one opens its showcase item; the owner's own visit is not
// counted. My Numbers shows the Activity figures with their definitions and records. Hand counts of the other activity figures are in
// apps/api/test/page-views-activity.test.ts. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('page and showcase views are counted once per visitor and shown under Activity in My Numbers', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `View Count Glass ${stamp}`; const email = `view-count-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'View Count', business: name, city: 'Dallas', industry: String(ind), services: 'Glass repair', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Page views website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const biz = ap.business.id;
  const slug = (await (await fetch(API + '/v1/auth/me', { headers: u })).json()).businesses[0].slug;
  const l = await (await fetch(API + '/v1/listings', { method: 'POST', headers: u, body: JSON.stringify({ kind: 'service', name: `Window repair ${stamp}`, category: 'Glass',
    description: 'A service used by the page views test.', pricingMode: 'request', primaryAction: 'request_quote', businessId: biz }) })).json();
  assert.ok(l.id, JSON.stringify(l));
  assert.equal((await (await fetch(API + `/v1/listings/${l.id}/publish`, { method: 'POST', headers: u, body: JSON.stringify({ publish: true }) })).json()).status, 'published');
  const figures = async () => Object.fromEntries((await (await fetch(API + `/v1/revenue-reports/metrics?businessId=${biz}&period=today`, { headers: u })).json()).metrics.map(m => [m.key, m.value]));
  const b = await chromium.launch();
  try {
    const one = await (await b.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130 Visitor-One' })).newPage();
    await one.goto(WEB + `/m/${slug}`); await one.goto(WEB + `/m/${slug}`);
    await one.goto(WEB + `/exchange/ask/${l.id}`);
    const two = await (await b.newContext({ userAgent: 'Mozilla/5.0 (Macintosh) Safari/17 Visitor-Two' })).newPage();
    await two.goto(WEB + `/m/${slug}`);
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/m/${slug}`);
    let f = {};
    for (let i = 0; i < 40; i++) { f = await figures(); if (f.profile_views >= 2 && f.product_views >= 1) break; await new Promise(r => setTimeout(r, 250)); }
    await new Promise(r => setTimeout(r, 500)); f = await figures();
    assert.equal(f.profile_views, 2); assert.equal(f.product_views, 1); assert.equal(f.unique_visitors, 2);

    await p.goto(WEB + '/portal/numbers?period=today#metrics');
    const act = p.getByTestId('activity-metrics');
    await act.waitFor();
    const row = k => act.locator(`[data-testid="metric"][data-key="${k}"]`);
    assert.match(await act.innerText(), /Activity/);
    assert.equal(await row('profile_views').getByTestId('metric-value').innerText(), '2');
    assert.equal(await row('product_views').getByTestId('metric-value').innerText(), '1');
    assert.equal(await row('unique_visitors').getByTestId('metric-value').innerText(), '2');
    assert.match(await row('profile_views').innerText(), /once a day/);
    for (const k of ['inquiries', 'website_clicks', 'event_registrations', 'event_attendance', 'crm_leads', 'qualified_opportunities', 'post_engagement']) assert.equal(await row(k).count(), 1, k);
    await row('product_views').getByRole('link', { name: 'See the records' }).click();
    await p.waitForURL(/metric=product_views/);
    await p.getByText(`Window repair ${stamp}`).first().waitFor();
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${biz}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
