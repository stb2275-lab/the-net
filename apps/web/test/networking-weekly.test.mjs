// RR-151 (C21-0127, C21-0128) in the browser: a member opens Networking from the side menu, sees a referral from another member on the
// networking dashboard (relationship, referral counts), then This week shows a member business in the same city and industry to meet,
// never the business it already deals with. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function memberBusiness(h, name, city) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const email = `netwk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: `${name} Owner`, business: name, city, industry: String(ind), services: 'Roof repair and inspections', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Networking website test' }) })).status < 300);
  const lr = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(lr.status, 200, `member login: ${lr.status} ${await lr.clone().text()}`);
  const login = await lr.json();
  return { name, token: login.token, businessId: ap.business.id };
}

test('networking dashboard and this week\'s recommendations', async () => {
  const { h } = await adminSession();
  const stamp = Date.now(); const city = `Netcity ${stamp}`;
  const one = await memberBusiness(h, `Net One ${stamp}`, city), two = await memberBusiness(h, `Net Two ${stamp}`, city), three = await memberBusiness(h, `Net Three ${stamp}`, city);
  const r = await fetch(API + '/v1/referrals', { method: 'POST', headers: { ...base, authorization: `Bearer ${two.token}` }, body: JSON.stringify({
    fromBusinessId: two.businessId, toBusinessId: one.businessId, prospectLabel: 'Homeowner on Elm', summary: 'Needs a roof inspection after the storm' }) });
  assert.ok(r.status < 300, await r.clone().text());
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: one.token, url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal');
    await p.getByRole('link', { name: 'Networking', exact: true }).first().click();
    await p.waitForURL(/\/portal\/networking/);
    await p.getByTestId('net-dashboard').waitFor();
    const rel = p.getByTestId('net-relationship').filter({ hasText: two.name });
    assert.equal(await rel.count(), 1);
    assert.match(await rel.innerText(), /1 referral received/i);
    assert.equal(await p.getByTestId('net-referrals').locator('[data-fig=receivedTotal]').innerText(), '1');
    assert.equal(await p.getByTestId('net-referrals').locator('[data-fig=receivedOpen]').innerText(), '1');
    await p.getByRole('link', { name: 'This week' }).click();
    await p.waitForURL(/tab=weekly/);
    await p.getByTestId('net-weekly').waitFor();
    assert.match(await p.getByTestId('net-week').innerText(), /^Week of \w+ \d+, \d{4} to \w+ \d+, \d{4}$/);
    const names = await p.getByTestId('net-suggestion').locator('h3').allInnerTexts();
    assert.ok(names.includes(three.name), `suggestions ${names.join(', ')}`);
    assert.ok(!names.includes(two.name), 'a business already dealt with is not suggested');
    const card = p.getByTestId('net-suggestion').filter({ hasText: three.name });
    assert.match(await card.innerText(), new RegExp(`Same city: ${city}`, 'i'));
    assert.equal(await card.getByRole('link', { name: 'Ask for an introduction' }).getAttribute('href'), `/portal/introductions?tab=ask&to=${three.businessId}`);
  } finally {
    await b.close();
    for (const x of [one, two, three]) await fetch(API + `/v1/admin/membership/complimentary/${x.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Networking website test finished' }) }).catch(() => {});
  }
});
