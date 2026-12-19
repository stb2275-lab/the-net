// RR-161 (LP-0028): a member page shows Featured by: the people of other member businesses who posted about it, as first-name pills
// linking to their business pages. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function member(h, ind, name, stamp) {
  const email = `featured-by-${name.toLowerCase().replace(/\W+/g, '-')}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Featuring', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Featured by website test' }) })).status < 300);
  const login = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(login.status, 200, await login.clone().text());
  return { biz: ap.business.id, u: { ...base, authorization: `Bearer ${(await login.json()).token}` } };
}

test('a member page shows who featured it', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now();
  const host = await member(h, ind, `Featured Host ${stamp}`, stamp); const giver = await member(h, ind, `Quinella Giver ${stamp}`, stamp);
  const slug = async x => (await (await fetch(API + '/v1/auth/me', { headers: x.u })).json()).businesses[0].slug;
  const hostSlug = await slug(host); const giverSlug = await slug(giver);
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + `/m/${hostSlug}`);
    assert.equal(await p.getByTestId('featured-by').count(), 0);
    const s = await fetch(API + '/v1/spotlight/shares', { method: 'POST', headers: giver.u, body: JSON.stringify({ businessId: giver.biz, featuredBusinessId: host.biz, platform: 'linkedin', url: `https://www.linkedin.com/posts/featured-by-${stamp}` }) });
    assert.ok(s.status < 300, await s.text());
    await p.reload();
    const panel = p.getByTestId('featured-by');
    await panel.waitFor();
    const pill = panel.getByTestId('featured-by-pill');
    assert.equal(await pill.count(), 1);
    assert.match(await pill.innerText(), /Quinella/);
    assert.equal(await pill.getAttribute('href'), `/m/${giverSlug}`);
    assert.equal(await panel.getByTestId('featured-by-more').count(), 0);
    assert.doesNotMatch(await panel.innerText(), /linkedin/i);
  } finally {
    await b.close();
    for (const x of [host, giver]) await fetch(API + `/v1/admin/membership/complimentary/${x.biz}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
