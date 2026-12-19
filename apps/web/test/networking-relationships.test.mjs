// RR-176 (C21-0115, C21-0116, C21-0118, C21-0119, C21-0120, C21-0122) in the browser: a member opens Networking, picks Find business
// relationships, sees a member business that is looking for what it offers under Potential customers with the reason, then switches to
// Suppliers and sees a business that offers what it is looking for. A business with nothing to match on is told what to fill in.
// Needs ADMIN_CRED.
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

const patch = (m, body) => fetch(API + `/v1/businesses/${m.businessId}`, { method: 'PATCH', headers: { ...base, authorization: `Bearer ${m.token}` }, body: JSON.stringify(body) });

test('find business relationships by kind', async () => {
  const { h } = await adminSession();
  const stamp = Date.now(); const city = `Relcity ${stamp}`; const offer = `zq${stamp}gutters`; const seek = `zq${stamp}lumber`;
  const me = await memberBusiness(h, `Rel Me ${stamp}`, city), buyer = await memberBusiness(h, `Rel Buyer ${stamp}`, city), seller = await memberBusiness(h, `Rel Seller ${stamp}`, city);
  for (const [m, b] of [[me, { servicesText: `We clean ${offer}`, seeksFromMembers: `A source of ${seek}`, targetCustomers: '' }], [buyer, { seeksFromMembers: `Looking for ${offer}` }], [seller, { servicesText: `Wholesale ${seek}` }]]) {
    const r = await patch(m, b); assert.ok(r.status < 300, await r.clone().text());
  }
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: me.token, url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/networking');
    await p.getByRole('link', { name: 'Find business relationships' }).click();
    await p.waitForURL(/tab=find/);
    await p.getByTestId('net-find').waitFor();
    assert.equal(await p.getByTestId('rel-kinds').locator('[data-testid^=rel-kind-]').count(), 6);
    assert.match(await p.getByTestId('rel-rule').innerText(), /looking for what your business offers/);
    const cust = p.getByTestId('rel-match').filter({ hasText: buyer.name });
    assert.equal(await cust.count(), 1);
    assert.match(await cust.innerText(), new RegExp(`Says it is looking for: ${offer}`));
    assert.match(await cust.innerText(), new RegExp(`Same city: ${city}`));
    assert.equal(await cust.getByRole('link', { name: 'Ask for an introduction' }).getAttribute('href'), `/portal/introductions?tab=ask&to=${buyer.businessId}`);
    await p.getByTestId('rel-kind-suppliers').click();
    await p.waitForURL(/type=suppliers/);
    const sup = p.getByTestId('rel-match').filter({ hasText: seller.name });
    await sup.waitFor();
    assert.match(await sup.innerText(), new RegExp(`Offers what you are looking for: ${seek}`));
    assert.equal(await p.getByTestId('rel-match').filter({ hasText: buyer.name }).count(), 0);
    await p.getByTestId('rel-kind-joint_marketing').click();
    await p.waitForURL(/type=joint_marketing/);
    assert.match(await p.getByTestId('rel-missing').innerText(), /Add who your customers are in My Profile/);
  } finally { await b.close(); }
});
