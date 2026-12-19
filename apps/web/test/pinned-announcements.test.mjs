// RR-143 (C21-0033) in the browser: the office pins a member's announcement from the feed with a last day, every member sees it at the top
// tagged Pinned announcement (listed once, with no pin buttons for members), and Unpin returns it to its place.
// Needs ADMIN_CRED (to approve the test business and pin).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function memberBusiness(h, name) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const email = `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: `${name} Owner`, business: name, city: 'Dallas', industry: String(ind), services: 'Pin test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Pin website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}
const page = async (b, m) => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: m.token, url: WEB }]); return c.newPage(); };




const day = (k) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + k * 864e5));

test('pinned announcements: the office pins a post with a last day, it leads every member\'s feed tagged Pinned announcement, then is unpinned', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const m = await memberBusiness(h, `Pin Member ${stamp}`);
  const text = `Chamber mixer moved to Thursday ${stamp}`;
  const r = await fetch(API + '/v1/social/posts', { method: 'POST', headers: { ...base, authorization: `Bearer ${m.token}` }, body: JSON.stringify({ kind: 'announcement', body: text, businessId: m.businessId }) });
  assert.equal(r.status, 201, await r.clone().text()); const id = (await r.json()).id;
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const o = await c.newPage();
    await o.goto(WEB + '/portal/feed');
    const art = o.locator('article', { hasText: text });
    await art.getByLabel('Last day (optional)').fill(day(2));
    await art.getByRole('button', { name: 'Pin to the top' }).click(); await o.waitForURL(/ok=1/);
    assert.match(await o.locator('.flash.ok').innerText(), /Pinned posts show at the top/);
    const q = await page(b, m); await q.goto(WEB + '/portal/feed');
    const pinned = q.getByTestId('pinned-posts').locator('article', { hasText: text });
    assert.equal(await pinned.count(), 1);
    assert.match(await pinned.getByTestId('pinned-label').innerText(), /Pinned announcement until /i);
    assert.equal(await q.locator('article', { hasText: text }).count(), 1);
    assert.equal(await q.getByTestId('pin-actions').count(), 0);
    await o.goto(WEB + '/portal/feed');
    await o.getByTestId('pinned-posts').locator('article', { hasText: text }).getByRole('button', { name: 'Unpin' }).click(); await o.waitForURL(/ok=1/);
    await q.goto(WEB + '/portal/feed');
    assert.equal(await q.locator('[data-testid="pinned-posts"] article', { hasText: text }).count(), 0);
    assert.equal(await q.locator('article', { hasText: text }).count(), 1);
  } finally {
    await b.close();
    await fetch(API + `/v1/social/posts/${id}/pin`, { method: 'POST', headers: h, body: JSON.stringify({ pinned: false }) }).catch(() => {});
    await fetch(API + `/v1/admin/membership/complimentary/${m.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Pin website test finished' }) }).catch(() => {});
  }
});
