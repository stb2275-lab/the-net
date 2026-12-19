// W-02 (verifier, 16 December 2026): a member whose only business is approved but unpaid saw a link to /m/<slug>, which answers 404.
// The profile shows the public page link only when the membership is in standing, and says why otherwise. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('an approved unpaid member gets no link to a public page that is not live, and a member in standing does', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Pending Page Co ${stamp}`; const email = `pending-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Pending Page Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Pending page test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok(ap, 'application listed');
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);

  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  assert.ok(login.token, 'member signed in');
  const cookie = `thenet_session=${login.token}`;
  const me = await (await fetch(API + '/v1/auth/me', { headers: { ...base, authorization: `Bearer ${login.token}` } })).json();
  const biz = me.businesses[0];
  assert.equal(biz.membershipStatus, 'approved_unpaid');
  assert.equal((await fetch(WEB + `/m/${biz.slug}`)).status, 404, 'public page not live yet');
  const before = await (await fetch(WEB + '/portal/profile', { headers: { cookie } })).text();
  assert.ok(!before.includes(`href="/m/${biz.slug}"`), 'no link to the 404 page');
  assert.match(before, /Your public page goes live once your membership is in good standing/);

  assert.equal((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Profile link test' }) })).status, 200);
  const after = await (await fetch(WEB + '/portal/profile', { headers: { cookie } })).text();
  assert.ok(after.includes(`href="/m/${biz.slug}"`), 'link shown once in standing');
  assert.doesNotMatch(after, /Your public page goes live once/);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Profile link test finished' }) })).status < 300);
});
