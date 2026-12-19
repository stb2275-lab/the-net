// RR-175 (C21-0306): the network office sees four ready member campaigns with who is in each, edits a message and sends it; a newly
// approved member is in Onboarding, receives the notice, and drops out of the audience. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `${label} ${stamp}`; const email = `camp-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Profile Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Commercial roofing and repair', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  const sh = { ...base, authorization: `Bearer ${login.token}` };
  const me = await (await fetch(API + '/v1/auth/me', { headers: sh })).json();
  return { name, h: sh, biz: me.businesses[0], token: login.token };
}

test('member campaigns: audience, message and send', async () => {
  const { h, cookie } = await adminSession();
  const m = await memberBusiness(h, 'Campaign Newcomer');
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/admin?tab=campaigns');
    for (const k of ['onboarding', 'renewal', 'inactive', 'retention']) await p.getByTestId(`campaign-${k}`).waitFor();
    const on = p.getByTestId('campaign-onboarding');
    assert.match(await on.innerText(), /Members who joined in the last 30 days\./);
    await on.locator('summary').click();
    assert.equal(await on.getByTestId('campaign-member').filter({ hasText: m.name }).count(), 1, 'new member is in Onboarding');
    const title = `Welcome aboard ${Date.now()}`;
    await on.getByLabel('Notice title').fill(title);
    await on.getByRole('button', { name: 'Save message' }).click();
    await p.waitForURL(/okm=campaignSaved/);
    const on2 = p.getByTestId('campaign-onboarding');
    assert.equal(await on2.getByLabel('Notice title').inputValue(), title);
    await on2.getByRole('button', { name: /^Send to \d+ business/ }).click();
    await p.waitForURL(/okm=campaignSent/);
    assert.match(await p.locator('.flash.ok').innerText(), /Sent to \d+ businesses, \d+ people\. Still to send: \d+\./);
    const notes = await (await fetch(API + '/v1/notifications', { headers: m.h })).json();
    assert.ok(JSON.stringify(notes).includes(title), 'the new member got the notice');
    await p.getByTestId('campaign-onboarding').locator('summary').click().catch(() => {});
    assert.equal(await p.getByTestId('campaign-onboarding').getByTestId('campaign-member').filter({ hasText: m.name }).count(), 0, 'sent members leave the audience');
  } finally { await b.close(); }
  await fetch(API + '/v1/admin/member-campaigns/onboarding', { method: 'PUT', headers: h, body: JSON.stringify({ title: 'Welcome to THE NET', body: 'Welcome to THE NET. Finish the Getting started steps on your Home page so members can find you and send business your way.', link: '/portal' }) });
});
