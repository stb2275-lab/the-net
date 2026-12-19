// RR-156 (S25-0305): a visitor opens a published event page and the host sees the visit under Event results on the portal Events page.
// Hand counts of every figure are in apps/api/test/event-analytics.test.ts. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

test('event page visits show for the host under Event results', async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Event Results Host ${stamp}`; const email = `event-results-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Event Results', business: name, city: 'Dallas', industry: String(ind), services: 'Event hosting', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Event results website test' }) })).status < 300);
  const login = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(login.status, 200, await login.clone().text());
  const tok = (await login.json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const biz = ap.business.id;
  const e = await fetch(API + '/v1/events', { method: 'POST', headers: u, body: JSON.stringify({ organizerBusinessId: biz, kind: 'networking', title: `Results Mixer ${stamp}`,
    description: 'An event used by the event results test.', startsAt: inDays(6), endsAt: inDays(6, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' }) });
  assert.equal(e.status, 201, await e.clone().text());
  const id = (await e.json()).id;
  // RR-184: sign-up, tickets and results belong to THE NET's events; THE NET's events office takes this one on.
  assert.ok((await fetch(API + `/v1/events/${id}/network`, { method: 'POST', headers: h, body: JSON.stringify({ networkEvent: true }) })).status < 300);
  assert.ok((await fetch(API + `/v1/events/${id}/publish`, { method: 'POST', headers: u, body: '{}' })).status < 300);
  const b = await chromium.launch();
  try {
    // The event is for members, so the visitor is another member (the administrator's own business), signed in.
    const vc = await b.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130 Event-Visitor' });
    await vc.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const v = await vc.newPage();
    await v.goto(WEB + `/events/${id}`); await v.goto(WEB + `/events/${id}`);
    let a = {};
    for (let i = 0; i < 40; i++) { a = await (await fetch(API + `/v1/events/${id}/analytics`, { headers: u })).json(); if (a.visits >= 1) break; await new Promise(r => setTimeout(r, 250)); }
    assert.equal(a.visits, 1);
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/events?id=${id}`);
    const panel = p.getByTestId('event-results');
    await panel.waitFor();
    assert.match(await panel.locator('[data-fig="visits"]').innerText(), /1/);
    assert.match(await panel.locator('[data-fig="registered"]').innerText(), /0/);
    await panel.locator('summary', { hasText: 'More detail' }).click();
    assert.match(await p.getByTestId('event-results-detail').innerText(), /1 visits in the last 7 days/);
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${biz}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
