// RR-88 (S25-0259): a referral sent to a member business shows on that business's CRM Deals tab in the Referrals pipeline,
// marked as following its referral with no stage form, and moves when the referral is accepted. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('a referral is a deal in the receiving business CRM that follows the referral', async () => {
  const { h } = await adminSession();
  const from = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Referral Deal Roofing ${stamp}`; const email = `refdeal-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Referral Deal', business: name, city: 'Dallas', industry: String(ind), services: 'Roofing', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Referral deal website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const label = `Prairie Cafe ${stamp}`;
  const sent = await fetch(API + '/v1/referrals', { method: 'POST', headers: h, body: JSON.stringify({ fromBusinessId: from, toBusinessId: ap.business.id, prospectLabel: label, summary: 'Needs a roof inspection', estimatedValueCents: 800000 }) });
  assert.equal(sent.status, 201, await sent.clone().text());
  const ref = await sent.json();
  assert.equal((await fetch(API + `/v1/referrals/${ref.id}/stage`, { method: 'POST', headers: u, body: JSON.stringify({ stage: 'accepted' }) })).status, 200);
  const pipe = (await (await fetch(API + `/v1/crm/${ap.business.id}/pipelines`, { headers: u })).json()).pipelines.find(p => p.name === 'Referrals');
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/crm?tab=deals&pipelineId=${pipe.id}&v=${stamp}`);
    const card = p.locator('[data-stage="accepted"]').getByTestId('deal').filter({ hasText: label });
    await card.waitFor();
    assert.match(await card.innerText(), /\$8,000/);
    assert.match(await card.getByTestId('deal-linked').innerText(), /Follows its referral; update it on Referrals/);
    assert.equal(await card.locator('select[name="stage"]').count(), 0);
    await card.getByRole('link', { name: 'Referrals' }).click();
    await p.waitForURL(/\/portal\/referrals/);
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
