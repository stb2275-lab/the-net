// RR-111 (S25-0600): the admin console tab Referral activity lists referrals between member businesses across the network for a month in
// Central time, with totals, and never shows the prospect. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('an administrator sees a new referral on the network referral activity tab without the prospect', async () => {
  const { h, cookie } = await adminSession();
  const from = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Referral Console Glass ${stamp}`; const email = `refconsole-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Referral Console', business: name, city: 'Dallas', industry: String(ind), services: 'Glass repair', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Referral console website test' }) })).status < 300);
  const label = `Lakeside Dental ${stamp}`;
  const sent = await fetch(API + '/v1/referrals', { method: 'POST', headers: h, body: JSON.stringify({ fromBusinessId: from, toBusinessId: ap.business.id, prospectLabel: label, summary: 'Needs storefront glass replaced', source: 'event', estimatedValueCents: 420000 }) });
  assert.equal(sent.status, 201, await sent.clone().text());
  const ref = await sent.json();
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=referrals');
    const month = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'America/Chicago' }).format(new Date());
    assert.equal(await p.getByTestId('referral-month').innerText(), month);
    const row = p.getByTestId('referral-list-row').filter({ hasText: ref.number });
    assert.equal(await row.count(), 1);
    const text = await row.innerText();
    assert.match(text, new RegExp(name));
    assert.match(text, /Event/);
    assert.match(text, /Submitted/);
    assert.match(text, /\$4,200/);
    assert.match(await row.getByRole('link', { name }).getAttribute('href'), /^\/m\/[a-z0-9-]+$/);
    assert.doesNotMatch(await p.getByTestId('referral-activity').innerText(), new RegExp(label));
    assert.match(await p.getByTestId('referral-totals').innerText(), /Referrals made/i);
    await p.getByRole('link', { name: 'Previous month' }).click();
    await p.waitForURL(/tab=referrals&month=/);
    assert.equal(await p.getByTestId('referral-list-row').filter({ hasText: ref.number }).count(), 0);
  } finally {
    await b.close();
  }
});
