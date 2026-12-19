// RR-160 (LP-0022): inside an industry, the member directory lists the members who gave the most shares this month first, with a note
// saying so and each member's count. Needs ADMIN_CRED and the development database (DEV_OWNER_DB) to place two new businesses in their own
// sub-industry, so other members' shares do not change the order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function member(h, ind, name, stamp) {
  const email = `share-sort-${name.toLowerCase().replace(/\W+/g, '-')}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Sorting', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Share sort website test' }) })).status < 300);
  const login = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(login.status, 200, await login.clone().text());
  return { biz: ap.business.id, u: { ...base, authorization: `Bearer ${(await login.json()).token}` } };
}

test('members who gave the most shares come first in their industry, with a note', async () => {
  const { h } = await adminSession();
  const top = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries.find(i => !i.parentId).id;
  const stamp = Date.now();
  const quiet = await member(h, top, `Aa Quiet Sorter ${stamp}`, stamp); const giver = await member(h, top, `Zz Giving Sorter ${stamp}`, stamp);
  const db = new Client({ connectionString: DB }); await db.connect();
  let sub;
  try {
    sub = (await db.query(`insert into industries(slug, name_en, name_es, parent_id) values ($1, $2, $2, $3) returning id`, [`share-sort-${stamp}`, `Share sort ${stamp}`, top])).rows[0].id;
    for (const x of [quiet, giver]) await db.query(`insert into business_industries(business_id, industry_id) values ($1, $2)`, [x.biz, sub]);
  } finally { await db.end(); }
  const s = await fetch(API + '/v1/spotlight/shares', { method: 'POST', headers: giver.u, body: JSON.stringify({ businessId: giver.biz, featuredBusinessId: quiet.biz, platform: 'linkedin', url: `https://www.linkedin.com/posts/share-sort-${stamp}` }) });
  assert.ok(s.status < 300, await s.text());
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + `/members?industry=${sub}`);
    assert.match(await p.getByTestId('share-sort-note').innerText(), /gave the most shares this month come first/);
    const cards = p.locator('a.card.member');
    assert.equal(await cards.count(), 2);
    assert.match(await cards.nth(0).innerText(), new RegExp(`Zz Giving Sorter ${stamp}`));
    assert.equal(await cards.nth(0).getByTestId('shares-given').innerText().then(x => x.toLowerCase()), '1 share given this month');
    assert.match(await cards.nth(1).innerText(), new RegExp(`Aa Quiet Sorter ${stamp}`));
    assert.equal(await cards.nth(1).getByTestId('shares-given').count(), 0);
    await p.goto(WEB + '/members');
    assert.equal(await p.getByTestId('share-sort-note').count(), 0);
  } finally {
    await b.close();
    for (const x of [quiet, giver]) await fetch(API + `/v1/admin/membership/complimentary/${x.biz}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
