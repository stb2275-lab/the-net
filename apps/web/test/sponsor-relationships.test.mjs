// RR-192 (Steven, 19 December 2026, 03:30 UTC; sponsor program plan Section 6 and build list items 3 and 4), in the browser:
// a member says yes to sponsor introductions; the office opens the sponsor's record, assigns the sponsor manager, logs a touchpoint and
// proposes an introduction to that member; the member accepts; the sponsor sees its manager and the accepted introduction and sends its
// feedback for this half of the year; the office sees the feedback, the accepted introduction and this quarter's count. Needs ADMIN_CRED and
// the development database (DEV_OWNER_DB) to mark the member's dues paid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const pdf = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64');

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `${label} ${stamp}`; const email = `rel-${stamp}-${Math.random().toString(36).slice(2, 6)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Rel Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Sponsor relationship test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  const me = await (await fetch(API + '/v1/auth/me', { headers: { ...base, authorization: `Bearer ${login.token}` } })).json();
  return { name, token: login.token, h: { ...base, authorization: `Bearer ${login.token}` }, bizId: me.businesses[0].id };
}
const post = (url, h, body, method = 'POST') => fetch(API + url, { method, headers: h, body: JSON.stringify(body) });
const click = (p, btn) => Promise.all([p.waitForURL(/[?&](ok|err)=/), btn.click()]);

test('introductions only with members who said yes, a named sponsor manager, touchpoints and feedback', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const adminMe = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const tier = await (await post('/v1/spotlight/sponsors/tiers', h, { key: `r${stamp}`.slice(0, 20), name: `Relationship Partner ${stamp}`, rank: 60, introsPerQuarter: 3 })).json();
  assert.ok(tier.id, JSON.stringify(tier));
  const sp = await memberBusiness(h, 'Rel Sponsor Co');
  const mem = await memberBusiness(h, 'Rel Member Co');
  // Introductions and sponsor applications are for members in good standing (RR-195): stand in for the dues payment (Stripe test mode is not wired into this test).
  { const db = new Client({ connectionString: DB }); await db.connect(); try { await db.query(`update memberships set status = 'active' where business_id = any($1)`, [[mem.bizId, sp.bizId]]); } finally { await db.end(); } }
  const appId = (await (await post('/v1/spotlight/sponsors/applications', sp.h, { businessId: sp.bizId, tierId: tier.id })).json()).id;
  const up = await (await post(`/v1/sponsorship/applications/${appId}/agreement`, h, { title: 'Rel agreement', fileName: 'rel.pdf', contentBase64: pdf('rel ' + stamp) })).json();
  assert.ok((await post(`/v1/sponsorship/applications/${appId}/sign`, sp.h, { fullName: 'Rel Owner', title: 'Owner', agreementSha256: up.sha256, agree: true })).status < 300);
  assert.ok((await post(`/v1/sponsorship/applications/${appId}/decision`, h, { decision: 'approved', note: 'Approved' })).status < 300);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const end = new Date(Date.parse(today + 'T00:00:00Z') + 90 * 864e5).toISOString().slice(0, 10);
  const g = await (await post('/v1/spotlight/sponsors/agreements', h, { applicationId: appId, startsOn: today, endsOn: end, amountCents: 0, slot: 'directory_footer', terms: 'Relationship test terms for this term.', deliverables: ['Quarterly review'] })).json();
  assert.ok((await post(`/v1/spotlight/sponsors/agreements/${g.id}/respond`, sp.h, { decision: 'accept', attest: true })).status < 300);
  assert.ok((await post(`/v1/spotlight/sponsors/agreements/${g.id}/activate`, h, { confirmed: true })).status < 300);

  const b = await chromium.launch();
  try {
    const ctx = async (token) => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: token, url: WEB }]); return c.newPage(); };
    const o = await ctx(cookie.replace(/^thenet_session=/, '').split(';')[0]); const s = await ctx(sp.token); const m = await ctx(mem.token);

    // The member says yes to sponsor introductions.
    await m.goto(WEB + '/portal/sponsors');
    assert.match(await m.getByTestId('sp-intros-status').innerText(), /not taking sponsor introductions/);
    await click(m, m.getByRole('button', { name: 'Yes, introduce me to sponsors' }));
    await m.goto(WEB + '/portal/sponsors');
    assert.match(await m.getByTestId('sp-intros-status').innerText(), /open to sponsor introductions/);

    // The office opens the sponsor's record from the pipeline.
    const rel = WEB + `/portal/sponsors?view=office&rel=${sp.bizId}`;
    await o.goto(WEB + '/portal/sponsors?view=office');
    assert.ok(await o.locator('[data-stage="inquiry"]').count() === 1, 'the pipeline starts with Inquiry');
    const link = await o.locator('[data-stage="active"] div', { hasText: sp.name }).getByTestId('sponsor-rel-link').getAttribute('href');
    assert.ok(link.includes(`rel=${sp.bizId}`));
    await o.goto(rel);
    const r = o.getByTestId('sp-rel');
    await r.waitFor();
    await r.locator('select[name=managerId]').selectOption(adminMe.user.id);
    await click(o, r.getByRole('button', { name: 'Save' }));
    await o.goto(rel);
    assert.equal(await o.getByTestId('sp-rel-manager').innerText(), adminMe.user.displayName);
    await o.getByTestId('sp-rel').locator('select[name=kind]').selectOption('meeting');
    await o.getByTestId('sp-rel').locator('input[name=note]').fill(`Kickoff on goals ${stamp}`);
    await click(o, o.getByRole('button', { name: 'Log touchpoint' }));
    await o.goto(rel);
    assert.match(await o.getByTestId('sp-touchpoints').innerText(), new RegExp(`Meeting · Kickoff on goals ${stamp}`));
    await o.getByTestId('sp-rel').locator('select[name=memberBusinessId]').selectOption(mem.bizId);
    await o.getByTestId('sp-rel').locator('input[name=purpose]').fill('Both work with roofing contractors in Dallas');
    await click(o, o.getByRole('button', { name: 'Propose introduction' }));
    await o.goto(rel);
    assert.match(await o.getByTestId('sp-intro-row').filter({ hasText: mem.name }).innerText(), /Waiting on the member/i);
    assert.match(await o.getByTestId('sp-intro-quota').innerText(), /1 of 3 made this quarter/);

    // The sponsor does not see the introduction until the member accepts.
    await s.goto(WEB + `/portal/sponsors?app=${appId}`);
    assert.ok(!(await s.getByTestId('sp-mine').innerText()).includes(mem.name));
    await m.goto(WEB + '/portal/sponsors');
    const row = m.getByTestId('sp-intro-for-you').filter({ hasText: sp.name });
    assert.match(await row.innerText(), /Both work with roofing contractors/);
    await click(m, row.getByRole('button', { name: 'Accept' }));

    // The sponsor sees its manager and the accepted introduction, and sends feedback.
    await s.goto(WEB + `/portal/sponsors?app=${appId}`);
    assert.match(await s.getByTestId('sp-mine-manager').innerText(), new RegExp(`Your sponsor manager is ${adminMe.user.displayName}`));
    assert.match(await s.getByTestId('sp-mine-intro').innerText(), new RegExp(mem.name));
    const fb = s.locator('form', { has: s.getByRole('button', { name: 'Send feedback' }) });
    await fb.locator('select[name=goalsMet]').selectOption('partly');
    await fb.locator('textarea[name=mostValue]').fill('The introductions');
    await fb.locator('textarea[name=change]').fill('More event seats');
    await click(s, fb.getByRole('button', { name: 'Send feedback' }));
    assert.match(await s.locator('.flash.ok').innerText(), /Your feedback went to your sponsor manager/);
    await s.goto(WEB + `/portal/sponsors?app=${appId}`);
    assert.ok(await s.getByTestId('sp-feedback-done').isVisible());
    assert.equal(await s.getByRole('button', { name: 'Send feedback' }).count(), 0);

    // The office sees all of it on the record.
    await o.goto(rel);
    assert.match(await o.getByTestId('sp-feedback-list').innerText(), /Partly meeting our goals[\s\S]*Most value: The introductions[\s\S]*What to change: More event seats/i);
    assert.match(await o.getByTestId('sp-intro-row').filter({ hasText: mem.name }).innerText(), /Accepted/i);
  } finally { await b.close(); }
});
