// W-40 (Steven, 16 December 2026: "in the CRM make sure we can market all buisness in the texas area"; card answer "Texas public list plus regions").
// A member business loads a CSV in the CRM Texas businesses tab, filters by county, saves a region, adds businesses to Prospecting
// and downloads the list without the do-not-contact business. Uses a new member business so nothing lands in another business CRM. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('the CRM Texas businesses tab loads a list, filters, saves a region, adds to Prospecting and downloads', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Texas List Co ${stamp}`; const email = `txlist-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Texas List Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Texas list test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  // Click test W-01 (RR-195): member tools need a paid membership; the office lets this test business in for free.
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Website test business' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  assert.ok(login.token);

  const dir = mkdtempSync(join(tmpdir(), 'txlist-')); const file = join(dir, 'permit-holders.csv');
  writeFileSync(file, ['Taxpayer Number,Outlet Number,Outlet Name,Outlet Address,Outlet City,Outlet State,Outlet Zip Code,Outlet County Code,Outlet NAICS Code',
    '32099990001,00001,Echo Roofing,1 Pine St,Dallas,TX,75201,057,238160', '32099990002,00001,Foxtrot Florist,2 Pine St,Dallas,TX,75202,057,453110',
    '32099990003,00001,Golf Printing,3 Pine St,Fort Worth,TX,76102,220,323111'].join('\n'));

  const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ acceptDownloads: true });
    await ctx.addCookies([{ name: 'thenet_session', value: login.token, url: WEB }]);
    const p = await ctx.newPage();
    await p.goto(WEB + '/portal/crm?tab=texas');
    assert.ok(await p.getByText('No business list loaded yet').isVisible());
    await p.setInputFiles('input[name=file]', file);
    await p.fill('input[name=listSource]', 'Comptroller test file');
    await p.check('input[name=rightToUse]');
    await p.getByRole('button', { name: 'Load the list' }).click();
    await p.getByText('Loaded 3 new businesses').waitFor();
    assert.ok(await p.getByText('Echo Roofing').isVisible());

    await p.fill('form:has(input[name=tab]) input[name=county]', '057');
    await p.getByRole('button', { name: 'Show businesses' }).click();
    await p.waitForURL(/county=057/);
    assert.equal(await p.locator('table tbody tr').count(), 2);

    await p.fill('input[name=name]', 'Fort Worth area');
    await p.fill('input[name="zipPrefixes:a"]', '761');
    await p.getByRole('button', { name: 'Save region' }).click();
    await p.waitForURL(/ok=1/);
    assert.ok(await p.getByText('Fort Worth area').first().isVisible());

    await p.goto(WEB + '/portal/crm?tab=texas&county=057');
    const row = p.locator('tr', { hasText: 'Foxtrot Florist' });
    await row.locator('input[name=reason]').fill('Asked not to be contacted');
    await row.getByRole('button', { name: 'Do not contact' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(WEB + '/portal/crm?tab=texas&county=057');
    await p.getByRole('button', { name: /Add all 1 to Prospecting/ }).click();
    await p.getByText('Added 1 businesses to Prospecting').waitFor();
    assert.ok(await p.locator('tr', { hasText: 'Echo Roofing' }).getByText('In Prospecting').isVisible());
    assert.ok(await p.getByText('Asked not to be contacted').isVisible(), 'do-not-contact list shows the reason');

    await p.goto(WEB + '/portal/crm?tab=texas');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('link', { name: 'Download CSV for mail or ads' }).click()]);
    const csv = await (await import('node:fs')).promises.readFile(await dl.path(), 'utf8');
    assert.match(csv, /^Business name,Street,City,County,State,ZIP,NAICS,Phone,Website,List/);
    assert.match(csv, /Echo Roofing/); assert.match(csv, /Golf Printing/);
    assert.ok(!csv.includes('Foxtrot Florist'), 'do-not-contact business is not downloaded');
  } finally { await b.close(); }
});
