// RR-211 (V30 0065 port): a member adds a credential with where it applies and what it covers, opts in to show it, a reviewer outside the
// business marks it checked and names how, and the member page then lists it under Checked credentials. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('a checked credential shows on the member page', async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Verify Co ${stamp}`; const email = `verify-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Roofing', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Verification center website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const slug = (await (await fetch(API + '/v1/auth/me', { headers: { ...base, authorization: `Bearer ${tok}` } })).json()).businesses[0].slug;
  const issuer = `Texas Department of Licensing ${stamp}`;
  const b = await chromium.launch();
  try {
    const mc = await b.newContext({ viewport: { width: 1440, height: 900 } }); await mc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await mc.newPage();
    await p.goto(WEB + '/portal/governance?tab=credentials');
    assert.match(await p.getByTestId('verification-center').innerText(), /your own statement until someone outside your business checks it/);
    const form = p.locator('form').filter({ hasText: 'Add a credential' });
    await form.getByLabel('Type').selectOption('Contractor license');
    await form.getByLabel('Issuer', { exact: true }).fill(issuer);
    await form.getByLabel('Where it applies (city, county or state)').fill('Texas');
    await form.getByLabel('What it covers').fill('Residential roofing');
    await form.getByLabel('License or policy number (kept private)').fill('RF-77-4321');
    await form.getByLabel('Show it on my public page once it is checked').check();
    await form.getByRole('button', { name: 'Send for review' }).click(); await p.waitForLoadState('networkidle');
    const mine = p.getByTestId('credential-card').filter({ hasText: issuer });
    await mine.waitFor();
    assert.match(await mine.innerText(), /Waiting for review/i); assert.match(await mine.innerText(), /Number ending 4321/);
    // Not checked yet, so the public page does not list it.
    await p.goto(WEB + `/m/${slug}`);
    assert.equal(await p.getByTestId('verified-credentials').count(), 0);

    const ac = await b.newContext({ viewport: { width: 1440, height: 900 } }); await ac.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const q = await ac.newPage();
    await q.goto(WEB + '/portal/governance?tab=credentials');
    const card = q.getByTestId('credential-queue').getByTestId('credential-card').filter({ hasText: issuer });
    await card.getByLabel('How you checked it').selectOption('issuer_lookup');
    await card.getByLabel('What you found (no ID or account numbers)').fill('License is active on the state lookup page.');
    await card.getByRole('button', { name: 'Mark as checked' }).click(); await q.waitForLoadState('networkidle');

    await p.goto(WEB + '/portal/governance?tab=credentials');
    const done = p.getByTestId('credential-card').filter({ hasText: issuer });
    assert.match(await done.innerText(), /Checked/i); assert.match(await done.innerText(), /How it was checked: Issuer lookup/);
    await p.goto(WEB + `/m/${slug}`);
    const pub = await p.getByTestId('verified-credentials').innerText();
    assert.match(pub, /Contractor license/); assert.match(pub, new RegExp(issuer)); assert.match(pub, /Residential roofing/);
    assert.doesNotMatch(pub, /4321/);
  } finally { await b.close(); }
});
