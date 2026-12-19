// RR-225 (S25-0847, test the complete member journey: membership cancellation). The owner cancels in Membership and Settings, sees when the
// membership ends, resumes, cancels again, and the day after the paid-through date the membership is canceled (not past due), the member tools
// close and the records stay available to download. Needs ADMIN_CRED and the development database (DEV_OWNER_DB) to move the dates.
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

test('an owner cancels, resumes and cancels again; the membership ends as canceled after the paid period', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const db = new Client({ connectionString: DB }); await db.connect();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const name = `Cancel Journey ${stamp}`; const email = `cancel-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  assert.equal((await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Cancel Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Window cleaning', attest: 'yes' }) })).status, 201);
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  const bizId = ap.business.id;
  await db.query(`update memberships set status = 'active', paid_through = current_date + 10, current_period_end = now() + interval '11 days' where business_id = $1`, [bizId]);
  const token = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: token, url: WEB }]); const p = await c.newPage();
    const cancel = async () => {
      await p.goto(WEB + `/portal/settings?v=${Date.now()}`);
      const form = p.locator('form', { has: p.getByRole('button', { name: 'Cancel at period end' }) });
      await form.locator('textarea[name="reason"]').fill('Closing the business for the season');
      await form.locator('input[type="checkbox"]').check();
      await form.getByRole('button', { name: 'Cancel at period end' }).click();
      await p.waitForURL(/okm=membershipCanceled/);
    };
    await p.goto(WEB + '/portal/crm');
    assert.equal(await p.getByTestId('member-tool-closed').count(), 0);
    await cancel();
    assert.match(await p.locator('body').innerText(), /Canceled\. Your membership stays active until the end of the period you paid for, then ends\. You can resume before then\./);
    assert.match(await p.getByTestId('membership-ending').innerText(), /This membership is set to end after /);
    await p.goto(WEB + '/portal/crm');
    assert.equal(await p.getByTestId('member-tool-closed').count(), 0, 'tools stay open until the paid period ends');

    await p.goto(WEB + `/portal/settings?v=${Date.now()}`);
    await p.getByRole('button', { name: 'Resume membership' }).click();
    await p.waitForURL(/okm=membershipResumed/);
    assert.match(await p.locator('body').innerText(), /Resumed\. Your membership continues\./);
    assert.equal(await p.getByTestId('membership-ending').count(), 0);
    await cancel();

    // The paid period runs out.
    await db.query(`update memberships set paid_through = current_date - 1, current_period_end = now() - interval '1 hour' where business_id = $1`, [bizId]);
    await p.goto(WEB + `/portal/settings?v=${Date.now()}`);
    assert.match(await p.getByTestId('membership-ended').innerText(), /Your membership has ended\. Your records stay available to download\./);
    assert.equal(await p.getByTestId('dues-grace').count(), 0, 'no grace period or past-due wording after a cancellation');
    assert.equal(await p.getByRole('button', { name: 'Resume membership' }).count(), 0);
    assert.equal((await db.query('select status from memberships where business_id = $1', [bizId])).rows[0].status, 'canceled');
    await p.goto(WEB + '/portal/crm');
    assert.equal(await p.getByTestId('member-tool-closed').count(), 1);
    await p.goto(WEB + '/portal');
    assert.match(await p.getByTestId('ended-export-row').innerText(), /Membership canceled/);
  } finally { await b.close(); await db.end(); }
});
