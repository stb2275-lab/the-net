// EI-19 industry intelligence in the Admin console: periods and a custom range, the table by industry, collaboration, recommendations,
// underrepresented industries and the CSV download. Needs ADMIN_CRED (an administrator holding finance.read).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('administrators read industry intelligence by period and download it', async () => {
  const { h, cookie } = await adminSession();
  const api = await (await fetch(API + '/v1/industry-intelligence?period=lifetime', { headers: h })).json();
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=industries');
    const sec = p.getByTestId('industry-intelligence');
    await sec.waitFor();
    assert.equal(await p.getByTestId('industry-period').innerText(), 'This month');
    await sec.getByRole('link', { name: 'Lifetime' }).click();
    await p.waitForURL(/period=lifetime/);
    assert.equal(await p.getByTestId('industry-period').innerText(), 'Lifetime');
    const shown = api.industries.filter(i => i.active || i.revenueReports || i.referralsIn || i.referralsOut || i.eventRegistrations || i.govAwards || i.grantAwards || i.pipelineOpen || i.ended);
    assert.ok(shown.length >= 1, 'dev data has at least one industry with members');
    assert.equal(await p.getByTestId('industry-row').count(), shown.length);
    const first = p.getByTestId('industry-row').first();
    // Other web test files add members while this one runs, so the page may count more active businesses than the API read a moment before.
    const m = (await first.innerText()).match(new RegExp(`^${shown[0].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(\\d+)\\b`));
    assert.ok(m, 'first row starts with the first industry and its active count');
    assert.ok(Number(m[1]) >= shown[0].active);
    assert.match(await p.getByTestId('industry-recommendations').innerText(), /Underrepresented industries/i);
    assert.match(await sec.innerText(), /Not tracked: Confirmed contracts by industry, Collected revenue by industry/);
    await sec.locator('input[name="from"]').fill('2001-01-01');
    await sec.locator('input[name="to"]').fill('2001-01-31');
    await sec.getByRole('button', { name: 'Show custom date range' }).click();
    await p.waitForURL(/period=custom/);
    assert.equal(await p.getByTestId('industry-period').innerText(), '2001-01-01 to 2001-01-31');
    assert.match(await p.getByTestId('industry-collaboration').innerText(), /No referrals or revenue reports between different industries/);
    const csv = await p.request.get(WEB + await p.getByTestId('industry-csv').getAttribute('href'));
    assert.equal(csv.status(), 200);
    assert.match((await csv.text()).split('\r\n')[0], /^Industry,Active businesses,Joined in period/);
    assert.equal((await fetch(WEB + '/api/industry-intelligence?period=month', { redirect: 'manual' })).status, 401);
  } finally { await b.close(); }
});
