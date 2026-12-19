// RR-124 (S25-0789, S25-0340, S25-0342, S25-0343): the public Products and Services page lists published items with a products or
// services choice, and an approved sponsored placement shows on the page it was bought for, labeled Sponsored, with a counted click.
// Needs ADMIN_CRED (ads.manage).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
// Ad windows are Central days (RR-128), so the test dates are Central dates too.
const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

test('products page and sponsored placements on public pages', async () => {
  const { h } = await adminSession();
  const json = { ...h, 'content-type': 'application/json' };
  const tag = 'RR124 ' + Date.now().toString(36);
  const ids = {};
  for (const slot of ['products', 'spotlight', 'communities']) {
    const r = await fetch(API + '/v1/governance/ads', { method: 'POST', headers: json, body: JSON.stringify({ sponsorName: 'Slot Test Sponsor', slot, headline: `${tag} ${slot}`, targetUrl: 'https://example.org/rr124', startsOn: day(0), endsOn: day(3) }) });
    const rt = await r.text();
    assert.equal(r.status, 201, rt);
    ids[slot] = JSON.parse(rt).id;
    const v = await fetch(API + `/v1/governance/ads/${ids[slot]}/review`, { method: 'POST', headers: json, body: JSON.stringify({ decision: 'approved' }) });
    assert.equal(v.status, 200, await v.text());
  }
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext()).newPage();
    for (const [slot, path] of [['products', '/products'], ['spotlight', '/spotlight'], ['communities', '/communities']]) {
      await p.goto(WEB + path);
      const box = p.locator(`[data-testid="sponsored-slot"][data-slot="${slot}"]`);
      await box.waitFor();
      const ad = box.getByTestId('sponsored-ad').filter({ hasText: `${tag} ${slot}` });
      assert.equal(await ad.count(), 1, `${slot} placement on ${path}`);
      assert.match(await ad.innerText(), /Sponsored/i);
      assert.equal(await ad.getAttribute('href'), `/api/ad/${ids[slot]}`);
      assert.match(await ad.getAttribute('rel'), /sponsored/);
      // a placement bought for another page does not show here
      for (const o of Object.keys(ids).filter(k => k !== slot)) assert.equal(await p.getByText(`${tag} ${o}`).count(), 0, `${o} not on ${path}`);
    }
    // following the link counts the click and goes to the sponsor's link
    const before = (await (await fetch(API + '/v1/governance/ads', { headers: h })).json()).ads.find(a => a.id === ids.products).clicks;
    const go = await fetch(WEB + `/api/ad/${ids.products}`, { redirect: 'manual', headers: { 'user-agent': 'rr124-test ' + tag } });
    assert.equal(go.status, 302);
    assert.equal(go.headers.get('location'), 'https://example.org/rr124');
    const after = (await (await fetch(API + '/v1/governance/ads', { headers: h })).json()).ads.find(a => a.id === ids.products).clicks;
    assert.equal(after, before + 1);
    const bad = await fetch(WEB + '/api/ad/00000000-0000-0000-0000-000000000000', { redirect: 'manual' });
    assert.equal(bad.status, 302);
    assert.match(bad.headers.get('location'), /\/sponsors$/);

    // products or services choice
    await p.goto(WEB + '/products');
    assert.match(await p.getByTestId('product-groups').innerText(), /All[\s\S]*Products[\s\S]*Services/i);
    await p.goto(WEB + '/products?show=services');
    for (const k of await p.getByTestId('product').evaluateAll(els => els.map(e => e.getAttribute('data-kind')))) assert.ok(['service', 'consultation', 'custom_quote'].includes(k), k);
    await p.goto(WEB + '/products?show=products');
    for (const k of await p.getByTestId('product').evaluateAll(els => els.map(e => e.getAttribute('data-kind')))) assert.ok(['physical', 'digital', 'subscription'].includes(k), k);
    const all = await (await fetch(API + '/v1/listings?limit=60', { headers: { 'x-thenet-association': 'the-net' } })).json();
    await p.goto(WEB + '/products');
    assert.equal(await p.getByTestId('product').count(), all.listings.length);
    const foot = await p.locator('footer').innerText();
    assert.match(foot, /Products and Services/);
  } finally {
    await b.close();
    for (const id of Object.values(ids)) await fetch(API + `/v1/governance/ads/${id}/review`, { method: 'POST', headers: json, body: JSON.stringify({ decision: 'ended' }) });
  }
});
