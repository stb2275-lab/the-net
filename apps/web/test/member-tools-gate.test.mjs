// RR-195, click test W-01 (Steven, 19 December 2026 03:07 UTC): until the first dues are paid, the portal opens only the pages needed to
// finish joining, and every member tool says how to finish. W-02 (menu part): Admin Console and Moderation show only to office staff.
// Needs ADMIN_CRED (the administrator approves the applicant and lets the second business in for free).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function applicant(h, ind, name, stamp, free) {
  const email = `gate-${free ? 'free' : 'unpaid'}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Plumbing', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  if (free) assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Member tools gate website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  return tok;
}

test('an unpaid applicant sees only the finish-joining pages; a member sees the tools but not the office menu', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now();
  const unpaid = await applicant(h, ind, `Gate Unpaid ${stamp}`, stamp, false);
  const member = await applicant(h, ind, `Gate Member ${stamp}`, stamp, true);
  const b = await chromium.launch();
  try {
    const as = async (tok) => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); return c.newPage(); };
    const p = await as(unpaid);
    await p.goto(WEB + '/portal');
    assert.match(await p.getByTestId('finish-joining').innerText(), /first dues are paid/);
    assert.equal(await p.getByTestId('finish-joining').getByRole('link', { name: 'Go to the payment step' }).getAttribute('href'), '/join/pay');
    const nav = p.locator('#portal-nav');
    for (const label of ['CRM', 'Storefront', 'Business Card', 'Grant Agent', 'Admin Console', 'Moderation', 'Automations']) assert.equal(await nav.getByRole('link', { name: new RegExp(`^${label}`) }).count(), 0, label);
    for (const label of ['My Profile', 'Membership and Settings', 'Payments']) assert.equal(await nav.getByRole('link', { name: new RegExp(`^${label}`) }).count(), 1, label);
    for (const path of ['/portal/crm', '/portal/card', '/portal/storefront', '/portal/grants', '/portal/workflows', '/portal/promotion', '/portal/library', '/portal/admin?tab=agents']) {
      await p.goto(WEB + path);
      assert.equal(await p.getByTestId('member-tool-closed').count(), 1, path);
      assert.equal(await p.locator('form button[type="submit"], form button:not([type])').count(), 0, `${path} shows no form buttons`);
    }
    await p.goto(WEB + '/portal/profile');
    assert.equal(await p.getByTestId('member-tool-closed').count(), 0);

    const m = await as(member);
    await m.goto(WEB + '/portal');
    assert.equal(await m.getByTestId('finish-joining').count(), 0);
    const mnav = m.locator('#portal-nav');
    assert.equal(await mnav.getByRole('link', { name: /^CRM/ }).count(), 1);
    for (const label of ['Admin Console', 'Moderation']) assert.equal(await mnav.getByRole('link', { name: new RegExp(`^${label}`) }).count(), 0, label);
  } finally { await b.close(); }
});
