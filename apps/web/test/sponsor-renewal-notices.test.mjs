// RR-132 (S25-0631; matching member app R-134): the sponsorship office sets renewal notices (on or off, first notice days, optional second
// notice, tell the sponsor or not) on the office page; the pipeline's renewal column follows the first window; a sponsor business with an
// active sponsorship inside the window sees "Your sponsorship <tier> ends on <date>. Contact the office to renew." on Home with the days
// left. Needs ADMIN_CRED and the development database (DEV_OWNER_DB) to place the test sponsorship.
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
const long = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d + 'T00:00:00Z'));

test('sponsor renewal notice settings, pipeline window and the sponsor Home notice', async () => {
  const { h, cookie } = await adminSession();
  const db = new Client({ connectionString: DB }); await db.connect();
  const before = await (await fetch(API + '/v1/spotlight/sponsors/renewal-settings', { headers: h })).json();
  const b = await chromium.launch(); let agreement = null;
  try {
    const ac = await b.newContext(); await ac.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ac.newPage();
    await p.goto(WEB + '/portal/sponsors?view=office');
    const f = () => p.getByTestId('sponsor-renewal-settings');
    await f().getByLabel('First notice, days before the end date (1 to 180)').fill('20');
    await f().getByLabel('Second notice, days before the end date (0 for none)').fill('20');
    await f().getByRole('button', { name: /Save renewal notices/i }).click(); await p.waitForURL(/err=/);
    await p.goto(WEB + '/portal/sponsors?view=office');
    await f().getByLabel('First notice, days before the end date (1 to 180)').fill('45');
    await f().getByLabel('Second notice, days before the end date (0 for none)').fill('15');
    await f().getByLabel("Also tell the sponsor's business").uncheck();
    await f().getByRole('button', { name: /Save renewal notices/i }).click(); await p.waitForURL(/ok=/);
    await p.goto(WEB + '/portal/sponsors?view=office');
    assert.match(await p.getByTestId('sponsor-renewal-summary').innerText(), /On\. First notice 45 days before the end date, second notice 15 days before\. Only the office is told\./);
    assert.match(await p.locator('[data-stage="renewal"]').innerText(), /Renewal due in 45 days/);

    // a sponsor business with an active sponsorship ending in 30 days
    const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
    const stamp = Date.now(); const name = `Renewal Notice Co ${stamp}`; const email = `renew-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
    const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Renewal Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Renewal test', attest: true }) });
    assert.equal(j.status, 201, await j.clone().text());
    const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
    assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
    await db.query(`update memberships set status = 'active', paid_through = (now() + interval '60 days')::date where business_id = $1`, [ap.business.id]);
    const { assoc, uid, today } = (await db.query(`select b.association_id assoc, m.user_id uid, to_char((now() at time zone 'America/Chicago')::date, 'YYYY-MM-DD') today from businesses b join business_members m on m.business_id = b.id and m.role = 'owner' where b.id = $1`, [ap.business.id])).rows[0];
    const ends = new Date(Date.parse(today + 'T00:00:00Z') + 30 * 864e5).toISOString().slice(0, 10);
    const tier = (await db.query(`insert into sponsor_tiers(association_id, key, name, rank) values ($1, $2, $3, 90) returning id`, [assoc, `rnw_${stamp}`, `Renewal Gold ${stamp}`])).rows[0].id;
    const sa = (await db.query(`insert into sponsor_applications(association_id, business_id, user_id, tier_id, status) values ($1,$2,$3,$4,'approved') returning id`, [assoc, ap.business.id, uid, tier])).rows[0].id;
    agreement = (await db.query(`insert into sponsor_agreements(association_id, application_id, business_id, tier_name, tier_key, starts_on, ends_on, amount_cents, slot, terms, deliverables, status, created_by, activated_at, accepted_by, accepted_at, paid_reference, paid_at, paid_by)
      values ($1,$2,$3,$4,$5,$6::date - 30,$7,10000,'newsletter','Fixed terms for the renewal notice test.','{Recognition}','active',$8, now(), $9, now(), $10, now(), $8) returning id`,
      [assoc, sa, ap.business.id, `Renewal Gold ${stamp}`, `rnw_${stamp}`, today, ends, uid, uid, `rnw-${stamp}`])).rows[0].id;
    const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const mp = await mc.newPage();
    await mp.goto(WEB + '/portal');
    assert.equal(await mp.getByTestId('sponsor-renewal-notice').count(), 0, 'sponsor not told while the office has that off');

    await p.goto(WEB + '/portal/sponsors?view=office');
    await f().getByLabel("Also tell the sponsor's business").check();
    await f().getByRole('button', { name: /Save renewal notices/i }).click(); await p.waitForURL(/ok=/);
    await p.goto(WEB + '/portal/sponsors?view=office');
    assert.match(await p.locator('[data-stage="renewal"]').innerText(), new RegExp(name));
    await mp.goto(WEB + '/portal');
    assert.equal((await mp.getByTestId('sponsor-renewal-notice').innerText()).trim(), `Your sponsorship Renewal Gold ${stamp} ends on ${long(ends)}. Contact the office to renew. 30 days left. Sponsorship`);

    await p.goto(WEB + '/portal/sponsors?view=office');
    await f().getByLabel('Send renewal notices').uncheck();
    await f().getByRole('button', { name: /Save renewal notices/i }).click(); await p.waitForURL(/ok=/);
    await p.goto(WEB + '/portal/sponsors?view=office');
    assert.match(await p.getByTestId('sponsor-renewal-summary').innerText(), /Off\. No renewal notices are sent\./);
    await mp.goto(WEB + '/portal');
    assert.equal(await mp.getByTestId('sponsor-renewal-notice').count(), 0);
  } finally {
    await b.close();
    await fetch(API + '/v1/spotlight/sponsors/renewal-settings', { method: 'PUT', headers: h, body: JSON.stringify({ enabled: before.enabled, firstDays: before.firstDays, secondDays: before.secondDays, notifySponsor: before.notifySponsor }) });
    if (agreement) await db.query(`update sponsor_agreements set status = 'ended', ended_at = now(), end_reason = 'Test finished' where id = $1`, [agreement]);
    await db.end();
  }
});
