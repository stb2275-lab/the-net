// Steven, 19 December 2026 (03:07 and 03:12 UTC): membership is paid, the card is taken at sign-up, no one joins without paying, and the
// office can still let a business in for free for a reason. Needs ADMIN_CRED (see admin-login.mjs). Card payments are off on this site
// (no Stripe test keys), so the payment step says so plainly; the API test covers the paid path with a stand-in for Stripe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('joining takes the visitor to the card payment step, and the office approves unpaid applicants only for a reason', async () => {
  const { h, cookie } = await adminSession();
  const home = await (await fetch(WEB + '/')).text();
  assert.match(home, /Step 1 of 2\. Membership is paid: your card is taken in step 2\./);
  assert.doesNotMatch(home, /No card is taken/);
  const join = await (await fetch(WEB + '/join')).text();
  assert.doesNotMatch(join, /No card is taken/);
  assert.match(join, /pay your first dues by card/);

  const ind = (await (await fetch(API + '/v1/industries', { headers: { 'x-thenet-association': 'the-net' } })).json()).industries[0].id;
  const name = `Paid Join Co ${Date.now()}`;
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + '/join');
    await p.locator('#name').fill('Paid Join Owner');
    await p.locator('#business').fill(name);
    await p.locator('#email').fill(`paidjoin-${Date.now()}@example.org`);
    await p.locator('#city').fill('Dallas');
    await p.locator('#industry').selectOption(String(ind));
    await p.locator('#services').fill('Commercial cleaning');
    await p.locator('#password').fill('Correct-Horse-Battery-71');
    await p.locator('input[name=attest]').check();
    await p.getByRole('button', { name: 'Continue to payment' }).click();
    await p.waitForURL(/\/join\/pay$/);
    const step = await p.getByTestId('pay-step').innerText();
    assert.match(step, /Step 2 of 2\. Your application for .+ is saved\. Membership in THE NET is paid, so your card is taken now\./);
    assert.match(await p.getByTestId('pay-off').innerText(), /Card payments are not switched on for this site yet/);
  } finally { await b.close(); }

  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.deepEqual(ap.payment, { paid: false, payOutside: null });
  const plain = await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve' }) });
  assert.equal(plain.status, 409);
  const page = await (await fetch(WEB + '/portal/admin?tab=applications', { headers: { cookie } })).text();
  assert.match(page, /Approve, pays the office/);
  assert.match(page, /Approve as a free membership/);
  for (const r of ['Small business owner', 'Young business owner', 'Paid by a grant', 'Cannot afford the dues right now', 'In the incubator and mentorship program']) assert.match(page, new RegExp(r));
  const ok = await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', freeCategory: 'grant_funded', freeReason: 'Dues covered by a city small business grant' }) });
  assert.equal(ok.status, 200, await ok.clone().text());
  const roster = await (await fetch(WEB + '/portal/admin?tab=membership&q=' + encodeURIComponent(name), { headers: { cookie } })).text();
  assert.match(roster, /Paid by a grant: Dues covered by a city small business grant/);
});
