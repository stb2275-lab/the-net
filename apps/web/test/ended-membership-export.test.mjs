// RR-131 (S25-0581; matching member app R-133): after a membership ends, the owner sees "Download my data" on Home and in Settings,
// Account, and downloads the business records at once. An applicant who was not approved has it too. Active members see nothing.
// Needs ADMIN_CRED and the development database (DEV_OWNER_DB) to suspend the test membership.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('download my data after a membership ends', async () => {
  const { h, cookie } = await adminSession();
  const db = new Client({ connectionString: DB }); await db.connect();
  const b = await chromium.launch();
  try {
    const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
    const join = async (tag, decision) => {
      const stamp = Date.now() + tag; const name = `Ended Data ${tag} ${stamp}`; const email = `ended-${tag}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
      const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Ended Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Export test', attest: true }) });
      assert.equal(j.status, 201, await j.clone().text());
      const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
      assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision, note: decision === 'reject' ? 'Outside the service area' : undefined, payOutside: decision === 'approve' ? 'Pays the office by check' : undefined }) })).status < 300);
      const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
      const c = await b.newContext({ acceptDownloads: true }); await c.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]);
      return { name, biz: ap.business.id, page: await c.newPage() };
    };

    const m = await join('member', 'approve');
    await db.query(`update memberships set status = 'active', paid_through = (now() + interval '30 days')::date where business_id = $1`, [m.biz]);
    await m.page.goto(WEB + '/portal');
    assert.equal(await m.page.getByTestId('ended-export').count(), 0);

    await db.query(`update memberships set status = 'suspended', suspended_reason = 'Dues review', updated_at = now() where business_id = $1`, [m.biz]);
    await m.page.goto(WEB + '/portal');
    const row = m.page.getByTestId('ended-export-row');
    assert.match(await row.innerText(), new RegExp(`${m.name}[\\s\\S]*Membership suspended`));
    const [dl] = await Promise.all([m.page.waitForEvent('download'), row.getByTestId('ended-export-download').click()]);
    assert.match(dl.suggestedFilename(), /^thenet-business-data-.+\.json$/);
    const data = JSON.parse(await readFile(await dl.path(), 'utf8'));
    assert.equal(data.membershipState, 'suspended');
    assert.equal(data.business.display_name, m.name);
    assert.deepEqual(Object.keys(data.crm).sort(), ['activity', 'appointments', 'campaigns', 'companies', 'contacts', 'deals', 'documents', 'segments', 'tasks', 'tickets']);
    await m.page.goto(WEB + '/portal/settings?tab=account');
    assert.match(await m.page.getByTestId('ended-export').innerText(), /Membership suspended/);
    assert.equal((await db.query('select status from memberships where business_id = $1', [m.biz])).rows[0].status, 'suspended');

    const r = await join('declined', 'reject');
    await r.page.goto(WEB + '/portal/settings?tab=account');
    assert.match(await r.page.getByTestId('ended-export-row').innerText(), /Application not approved/);
  } finally {
    await b.close(); await db.end();
  }
});
