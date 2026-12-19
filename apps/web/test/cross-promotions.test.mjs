// RR-139 (C21-0156, C21-0154; matching member app R-139) in the browser: a member business sends a campaign to two partner businesses
// from the CRM Social tab; one partner accepts and gets the tagged link and Copy a post, the other declines; the sender sees each answer.
// Needs ADMIN_CRED (to approve the test businesses).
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
  const email = `xpromo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: `${name} Owner`, business: name, city: 'Dallas', industry: String(ind), services: 'Cross-promotion test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Cross-promotion website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}
const page = async (b, m) => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: m.token, url: WEB }]); return c.newPage(); };

test('cross-promotion: send a campaign to partners, one accepts with the tagged link, one declines, the sender sees both answers', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const own = await memberBusiness(h, `Xpromo Sender ${stamp}`); const yes = await memberBusiness(h, `Xpromo Yes ${stamp}`); const no = await memberBusiness(h, `Xpromo No ${stamp}`);
  const camp = `Holiday Lights ${stamp}`;
  const c = await fetch(API + `/v1/crm/${own.businessId}/campaigns`, { method: 'POST', headers: { ...base, authorization: `Bearer ${own.token}` },
    body: JSON.stringify({ name: camp, channel: 'facebook', destinationUrl: 'https://sender.example.com/lights', startsOn: '2026-12-20', endsOn: '2027-01-05' }) });
  assert.equal(c.status, 201, await c.clone().text());
  const b = await chromium.launch();
  try {
    const o = await page(b, own);
    await o.goto(WEB + '/portal/crm?tab=social');
    const send = o.getByTestId('crosspromo-send');
    await send.locator('select[name=campaignId]').selectOption({ label: camp });
    await send.locator('textarea[name=goal]').fill('Bring neighbors to the light walk.');
    await send.locator('label').filter({ hasText: yes.name }).locator('input').check();
    await send.locator('label').filter({ hasText: no.name }).locator('input').check();
    await send.getByRole('button', { name: 'Send to partners' }).click();
    await o.waitForURL(/ok=1/);
    await o.goto(WEB + '/portal/crm?tab=social');
    const list = o.getByTestId('crosspromo-campaign').filter({ hasText: camp });
    assert.deepEqual((await list.locator('li').allTextContents()).sort(), [`${no.name}: Requested`, `${yes.name}: Requested`]);

    const y = await page(b, yes);
    await y.goto(WEB + '/portal/crm?tab=social');
    const req = y.getByTestId('crosspromo-request').filter({ hasText: camp });
    assert.match(await req.textContent(), new RegExp(`${own.name}: ${camp}.*Requested.*Bring neighbors to the light walk\\..*Runs December 20, 2026 to January 5, 2027`));
    await req.getByRole('button', { name: 'Accept' }).click();
    await y.waitForURL(/ok=1/);
    await y.goto(WEB + '/portal/crm?tab=social');
    const done = y.getByTestId('crosspromo-request').filter({ hasText: camp });
    assert.match(await done.textContent(), /Accepted/);
    assert.match(await done.locator('code').textContent(), /^https:\/\/sender\.example\.com\/lights\?utm_source=partner_[a-z0-9-]+&utm_medium=facebook&utm_campaign=holiday-lights-\d+$/);
    assert.equal(await done.getByRole('button', { name: 'Copy a post' }).count(), 1);
    assert.equal(await done.getByRole('button', { name: 'Accept' }).count(), 0, 'answered once');

    const n = await page(b, no);
    await n.goto(WEB + '/portal/crm?tab=social');
    await n.getByTestId('crosspromo-request').filter({ hasText: camp }).getByRole('button', { name: 'Decline' }).click();
    await n.waitForURL(/ok=1/);

    await o.goto(WEB + '/portal/crm?tab=social');
    assert.deepEqual((await o.getByTestId('crosspromo-campaign').filter({ hasText: camp }).locator('li').allTextContents()).sort(), [`${no.name}: Declined`, `${yes.name}: Accepted`]);
  } finally {
    await b.close();
    for (const m of [own, yes, no]) await fetch(API + `/v1/admin/membership/complimentary/${m.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Cross-promotion website test finished' }) }).catch(() => {});
  }
});
