// Click test pass 4 (website at f62ba5a). P4-W04: the Payments page opens for a member whose card dues have a period. P4-W02: Membership
// and Settings shows the paid-through date as recorded, with the year. P4-W03: a card-subscription member is told the office changes levels
// instead of being offered a save that fails. P4-W01: the sponsor page's first step matches "every package includes membership".
// P4-W06 is checked in sponsor-membership.test.mjs. Needs ADMIN_CRED and the development database (DEV_OWNER_DB).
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

test('payments page, membership dates, level changes on a card subscription and the sponsor first step', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const db = new Client({ connectionString: DB }); await db.connect();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const name = `Pass Four Dental ${stamp}`; const email = `p4-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  assert.equal((await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Pass Four Owner', business: name, city: 'Irving', industry: String(ind), services: 'Dental care', attest: 'yes' }) })).status, 201);
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  const bizId = ap.business.id; const sub = 'sub_test_p4web_' + stamp;
  const uid = (await db.query('select applicant_user_id u from membership_applications where id = $1', [ap.id])).rows[0].u;
  await db.query(`update memberships set status = 'active', paid_through = date '2027-01-18', current_period_end = '2027-01-19', stripe_subscription_id = $2 where business_id = $1`, [bizId, sub]);
  await db.query(`insert into payments(association_id, business_id, user_id, purpose, reference_id, description, amount_cents, status, period_start, period_end, recurring, stripe_subscription_id, paid_at)
    select association_id, $1, $2, 'dues', $1, 'Starter membership dues', 4900, 'paid', date '2026-12-19', date '2027-01-18', true, $3, now() from businesses where id = $1`, [bizId, uid, sub]);
  const token = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: token, url: WEB }]); const p = await c.newPage();
    const r = await p.goto(WEB + `/portal/payments?v=${stamp}`);
    assert.equal(r.status(), 200);
    assert.match(await p.locator('table').innerText(), /December 19, 2026 to January 18, 2027/);
    // Phone note on P4-M02: application payments get a plain label.
    await db.query(`update payments set purpose = 'application', reference_id = $2 where stripe_subscription_id = $1`, [sub, ap.id]);
    await p.goto(WEB + `/portal/payments?v=${stamp}b`);
    assert.match(await p.locator('table').innerText(), /First dues with your application: Starter membership dues/);

    await p.goto(WEB + `/portal/settings?v=${stamp}`);
    assert.match(await p.locator('.row', { hasText: 'Paid through' }).innerText(), /January 18, 2027/);
    assert.match(await p.getByTestId('level-change-office').innerText(), /To move to another level, contact the membership office/);
    assert.equal(await p.getByRole('button', { name: 'Save membership type' }).count(), 0);

    const s = await (await b.newContext()).newPage();
    await s.goto(WEB + '/sponsors');
    assert.match(await s.locator('body').innerText(), /Sign up your business, skip the dues step \(every sponsor package includes membership\)/);
    assert.doesNotMatch(await s.locator('body').innerText(), /A member business chooses a sponsor package/);
  } finally {
    await b.close();
    await db.query('update memberships set stripe_subscription_id = null where business_id = $1', [bizId]);
    await db.end();
  }
});
