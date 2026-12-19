// RR-224 (Steven, 19 December 2026 12:26 UTC: dues "will be a monthly reoccurring charge"; 12:28 UTC: "build our tiers like the chambers... in
// monthly payments"). The office sets up to eight levels with who each is for; the join page shows them monthly; a member whose dues are on a
// card subscription sees that they renew automatically. Card payments are off on this site, so the subscription is set in the development
// database (DEV_OWNER_DB); the API test covers Stripe. Needs ADMIN_CRED.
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

test('chamber-style levels show who they are for, and card dues show that they renew each month', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const db = new Client({ connectionString: DB }); await db.connect();
  const b = await chromium.launch();
  let levelId = ''; let bizId = '';
  try {
    const used = (await db.query(`select distinct tier_rank r from membership_plans where active and tier_rank between 4 and 8`)).rows.map(r => r.r);
    const rank = [4, 5, 6, 7, 8].find(r => !used.includes(r));
    assert.ok(rank, 'a free level between 4 and 8');
    const who = `Businesses with ${stamp % 90 + 10} to 99 employees`;
    const c = await fetch(API + '/v1/admin/membership/types', { method: 'POST', headers: h, body: JSON.stringify({ tierRank: rank, nameEn: `Partner level ${stamp}`, whoFor: who, priceCents: 12500 }) });
    assert.equal(c.status, 201, await c.clone().text()); levelId = (await c.json()).id;
    assert.equal((await fetch(API + `/v1/admin/membership/types/${levelId}/offer`, { method: 'POST', headers: h, body: JSON.stringify({ active: true }) })).status, 200);

    const oc = await b.newContext(); await oc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const o = await oc.newPage();
    await o.goto(WEB + `/portal/admin?tab=membership&v=${stamp}`);
    assert.match(await o.getByTestId('levels-explain').innerText(), /up to eight levels at once/);
    const panel = o.getByTestId(`level-${rank}`);
    assert.match(await panel.innerText(), new RegExp(`For ${who}`));
    assert.match(await panel.innerText(), /\$125(\.00)? a month/i);
    assert.equal(await panel.locator('input[name="whoFor"]').inputValue(), who);

    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + `/join?v=${stamp}`);
    assert.match(await p.getByTestId('join-renews').innerText(), /Dues then renew automatically on your card until you stop them/);
    const card = p.locator('.panel', { hasText: `Partner level ${stamp}` });
    assert.match(await card.getByTestId('tier-who-for').innerText(), new RegExp(`For b${who.slice(1)}`));

    // A member whose dues are on a card subscription.
    const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
    const name = `Monthly Dues Web ${stamp}`; const email = `mdues-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
    assert.equal((await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Dues Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Landscaping', attest: 'yes' }) })).status, 201);
    const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
    assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
    bizId = ap.business.id;
    await db.query(`update memberships set status = 'active', plan_id = $2, paid_through = current_date + 20, current_period_end = now() + interval '21 days', stripe_subscription_id = $3 where business_id = $1`, [bizId, levelId, 'sub_test_web_' + stamp]);
    const token = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: token, url: WEB }]); const m = await mc.newPage();
    await m.goto(WEB + `/portal/settings?v=${stamp}`);
    assert.match(await m.getByTestId('dues-renewal').innerText(), /Renews automatically on your card each month/);
    assert.equal(await m.getByRole('button', { name: 'Pay dues by card' }).count(), 0);
    assert.match(await m.locator('body').innerText(), /Canceling stops the automatic renewal on your card\. Your membership runs to the end of the period you paid for/);
  } finally {
    await b.close();
    if (bizId) await db.query(`update memberships set stripe_subscription_id = null where business_id = $1`, [bizId]);
    if (levelId) await fetch(API + `/v1/admin/membership/types/${levelId}/offer`, { method: 'POST', headers: h, body: JSON.stringify({ active: false }) });
    await db.end();
  }
});
