// RR-194: website fixes from the click test of 19 December 2026 (the-net-click-test/pass-1-findings.md).
// W-03 member events say Contact the host in the portal list, W-04/W-05 place shown without blanks, W-06 /impact and /join match the
// information-only revenue rule, community pages drop one-tap RSVP, W-08 month labels, W-09 plurals, W-10 members-only courses listed on the
// public Academy, W-11 checkout triggers not offered, W-12 visitors told about members-only events, W-13 item kinds as words,
// W-14 the sponsor says whether it is live. Needs ADMIN_CRED (the administrator approves the test business).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const text = async (p) => (await (await fetch(WEB + p)).text()).replace(/<!-- -->/g, '').replace(/&#x27;/g, "'");

async function member(h, ind, name, stamp) {
  const email = `click-fix-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Catering', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Click test fixes website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  return { biz: ap.business.id, tok, u: { ...base, authorization: `Bearer ${tok}` } };
}

test('public pages match the owner rules and a visitor learns about members-only events and courses', async () => {
  const impact = await text('/impact');
  assert.match(impact, /Information only/);
  for (const old of [/both sides confirm/i, /Two-party confirmation/, /Integrity checks/]) assert.doesNotMatch(impact, old);
  const join = await text('/join');
  assert.doesNotMatch(join, /one-tap RSVP|confirmed by both sides/);
  assert.match(join, /added up for information/);
  assert.doesNotMatch(await text('/community'), /one-tap RSVP/);
  assert.doesNotMatch(await text('/events'), /one-tap RSVP/);

  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Click Fix Catering ${stamp}`;
  const m = await member(h, ind, name, stamp);
  const e = await fetch(API + '/v1/events', { method: 'POST', headers: m.u, body: JSON.stringify({ organizerBusinessId: m.biz, kind: 'workshop', title: `Click Fix Tasting ${stamp}`,
    description: 'A members event for the click test fixes.', startsAt: inDays(6), endsAt: inDays(6, 20), timeZone: 'America/Chicago', address: '400 W Davis St, Dallas, TX', visibility: 'members' }) });
  assert.equal(e.status, 201, await e.clone().text()); const id = (await e.json()).id;
  assert.ok((await fetch(API + `/v1/events/${id}/publish`, { method: 'POST', headers: m.u, body: '{}' })).status < 300);

  // W-12: the visitor sees a count line, never the members event itself.
  const ev = await text('/events');
  assert.match(ev, /data-testid="members-only-events"/);
  assert.match(ev, /open to members only/);
  assert.doesNotMatch(ev, new RegExp(`Click Fix Tasting ${stamp}`));
  assert.doesNotMatch(ev, /No events are scheduled yet/);

  // W-10: the public Academy lists members-only courses with a For members tag when any is published.
  const cat = (await (await fetch(API + '/v1/classroom/catalog', { headers: base })).json()).courses;
  const academy = await text('/academy');
  if (cat.some(c => c.access !== 'free')) assert.match(academy, /data-testid="course-members"/);
  assert.doesNotMatch(academy, /\b1 lessons\b/);

  // W-13: storefront kinds as words.
  for (const p of ['/', '/exchange']) assert.doesNotMatch(await text(p), /<span class="tag">(service|product|physical|digital)<\/span>/);

  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: m.tok, url: WEB }]);
    const p = await ctx.newPage();
    // W-03, W-04: the member event row names the address, never Online, and offers Contact the host instead of Register.
    await p.goto(WEB + '/portal/events');
    const row = p.locator('.row', { hasText: `Click Fix Tasting ${stamp}` }).first();
    await row.waitFor();
    const rt = await row.innerText();
    assert.match(rt, /400 W Davis St/); assert.doesNotMatch(rt, /Online/); assert.doesNotMatch(rt, / · {2}· /);
    assert.equal(await row.getByRole('link', { name: 'Register' }).count(), 0);
    assert.equal(await row.getByTestId('contact-host-link').count(), 1);
    // W-05: the event page has no empty spot between dots.
    await p.goto(WEB + `/events/${id}`);
    assert.doesNotMatch(await p.locator('.lede').first().innerText(), /·\s*·/);
    // W-11: checkout triggers say not offered.
    await p.goto(WEB + '/portal/workflows');
    const wf = await p.locator('body').innerText();
    assert.doesNotMatch(wf, /Waits on storefront checkout/);
    assert.match(wf, /Not offered on THE NET/);
    // W-08: an end before the start reads as a sentence.
    const bad = await fetch(API + '/v1/events', { method: 'POST', headers: m.u, body: JSON.stringify({ organizerBusinessId: m.biz, kind: 'workshop', title: `Backwards ${stamp}`,
      description: 'End before start.', startsAt: inDays(7, 20), endsAt: inDays(7, 18), timeZone: 'America/Chicago', visibility: 'members' }) });
    assert.equal((await bad.json()).message, 'The end must be after the start.');
  } finally { await b.close(); }
  assert.ok(cookie);
});
