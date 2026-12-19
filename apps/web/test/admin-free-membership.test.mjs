// Steven, 15 December 2026: "i need to be able to allow members in for free if needed". The admin Membership tab lets a member in for free and ends it.
// Needs ADMIN_CRED (see admin-login.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('an administrator lets an approved member in for free from the Membership tab', async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: { 'x-thenet-association': 'the-net' } })).json()).industries[0].id;
  const name = `Free Entry Co ${Date.now()}`;
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email: `free-${Date.now()}@example.org`, password: 'Correct-Horse-Battery-71', name: 'Free Entry Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Free entry test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const apps = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications;
  const ap = apps.find(a => a.business.name === name);
  assert.ok(ap, 'application listed');
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);

  const page = await (await fetch(WEB + '/portal/admin?tab=membership&q=' + encodeURIComponent(name), { headers: { cookie } })).text();
  assert.match(page, /Let in for free/);
  assert.match(page, /Complete access/);
  assert.match(page, /Access of a membership type/);
  assert.match(page, new RegExp(`/v1/admin/membership/complimentary/${ap.business.id}"`));

  const g = await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Website test free entry' }) });
  assert.equal(g.status, 200, await g.clone().text());
  const after = await (await fetch(WEB + '/portal/admin?tab=membership&q=' + encodeURIComponent(name), { headers: { cookie } })).text();
  assert.match(after, />Complimentary</);
  assert.match(after, /no dues(<!-- -->)? until ended(<!-- -->)? · (<!-- -->)?complete access(<!-- -->)? · no renewal reminders · (<!-- -->)?Website test free entry/);
  assert.match(after, /End free membership/);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Website test finished' }) })).status < 300);
});
