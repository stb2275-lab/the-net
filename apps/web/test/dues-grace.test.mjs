// RR-126 (S25-0569; matching member app R-128): the office sets the dues grace period on the admin Membership tab. A member whose
// paid-through date has passed but who is inside the grace period stays in good standing: Home shows a notice with the date dues became
// past due and the last grace day, Settings shows the same, and the roster tags the member "Grace period until <date>". With no grace
// period the membership lapses. Needs ADMIN_CRED and the development database (DEV_OWNER_DB) to move the paid-through date into the past.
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
const full = (iso) => new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' }).format(new Date(iso + 'T12:00:00Z'));

test('grace period setting, member notice, roster tag and lapse', async () => {
  const { h, cookie } = await adminSession();
  const db = new Client({ connectionString: DB }); await db.connect();
  const start = (await (await fetch(API + '/v1/admin/membership?q=zz-none', { headers: h })).json()).graceDays ?? 0;
  const setGrace = (g) => fetch(API + '/v1/admin/membership/settings', { method: 'POST', headers: h, body: JSON.stringify({ graceDays: g }) });
  const b = await chromium.launch();
  try {
    const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
    const stamp = Date.now(); const name = `Grace Period Co ${stamp}`; const email = `grace-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
    const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Grace Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Grace period test', attest: true }) });
    assert.equal(j.status, 201, await j.clone().text());
    const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
    assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
    const today = (await db.query(`select to_char((now() at time zone 'America/Chicago')::date, 'YYYY-MM-DD') d`)).rows[0].d;
    const shift = (k) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
    await db.query(`update memberships set status = 'active', paid_through = $2::date, grace_until = null where business_id = $1`, [ap.business.id, shift(-3)]);

    // the office sets 10 days on the Membership tab
    const ac = await b.newContext(); await ac.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const ap1 = await ac.newPage();
    await ap1.goto(WEB + '/portal/admin?tab=membership&q=' + encodeURIComponent(name));
    const box = ap1.getByTestId('grace-days');
    await box.getByLabel('Grace period in days').fill('10');
    await box.getByRole('button', { name: /Save grace period/i }).click();
    await ap1.waitForURL(/tab=membership/);
    await ap1.getByTestId('grace-days').filter({ hasText: '10 days after the paid-through date' }).waitFor();
    await ap1.goto(WEB + '/portal/admin?tab=membership&q=' + encodeURIComponent(name));
    assert.equal(await ap1.getByTestId('roster-grace').innerText().then(s => s.trim().toLowerCase()), `grace period until ${full(shift(7))}`.toLowerCase());

    // the member sees it on Home and in Settings, and stays in good standing
    const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const mp = await mc.newPage();
    await mp.goto(WEB + '/portal');
    assert.equal(await mp.getByTestId('dues-grace-notice').innerText(), `Your dues have been past due since ${full(shift(-2))}. Your membership stays in good standing through the grace period, which ends ${full(shift(7))}. Membership`);
    await mp.goto(WEB + '/portal/settings?tab=membership');
    assert.match(await mp.getByTestId('dues-grace').innerText(), new RegExp(`Dues past due since ${full(shift(-2))}, grace period until ${full(shift(7))}`));
    assert.equal((await (await fetch(API + `/v1/businesses/by-slug/${ap.business.slug}`, { headers: base })).status), 200, 'page stays listed');

    // with no grace period the membership lapses
    assert.equal((await setGrace(0)).status, 200);
    const st = (await (await fetch(API + `/v1/membership/status?businessId=${ap.business.id}`, { headers: { ...base, authorization: `Bearer ${tok}` } })).json()).membership;
    assert.equal(st.status, 'expired'); assert.equal(st.grace, null);
    await mp.goto(WEB + '/portal');
    assert.equal(await mp.getByTestId('dues-grace-notice').count(), 0);
  } finally {
    await setGrace(start); await b.close(); await db.end();
  }
});
