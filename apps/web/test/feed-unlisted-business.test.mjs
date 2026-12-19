// RR-113 (verifier finding W-05): the public feed linked /m/null when a post's business has no public page (its membership is suspended,
// for example). The business name now shows without a link, as on the portal feed. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('a public post by a business with no public page shows the business name without a link', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Unlisted Feed Paving ${stamp}`; const email = `unlistedfeed-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Unlisted Feed', business: name, city: 'Dallas', industry: String(ind), services: 'Paving', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Unlisted feed website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const word = `asphaltnews${stamp}`;
  const post = await fetch(API + '/v1/social/posts', { method: 'POST', headers: u, body: JSON.stringify({ kind: 'text', body: `Fresh paving season ${word}`, visibility: 'public', businessId: ap.business.id, action: 'publish' }) });
  assert.ok(post.status < 300, await post.clone().text());
  const before = await (await fetch(WEB + `/feed?q=${word}`)).text();
  assert.match(before, /href="\/m\/[a-z0-9-]+"[^>]*>Unlisted Feed Paving/);
  assert.equal((await fetch(API + `/v1/admin/memberships/${ap.business.id}/suspend`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Unlisted feed website test' }) })).status, 200);
  const r = await fetch(WEB + `/feed?q=${word}`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, new RegExp(word));
  assert.match(html, new RegExp(name));
  assert.doesNotMatch(html, /href="\/m\/null"/);
  assert.doesNotMatch(html, /href="\/m\/"/);
});
