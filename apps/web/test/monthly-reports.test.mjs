// EI-21 monthly reports. An administrator builds this month's reports from the portal; each person sees only the reports about them,
// reads one on the page and downloads the brand PDF. A member who is not an administrator sees no office tools and cannot open
// someone else's report. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const period = new Date().toISOString().slice(0, 7);

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now() + Math.floor(Math.random() * 1000); const name = `${label} ${stamp}`; const email = `mrep-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Monthly report test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Monthly report website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}

test('an administrator builds monthly reports; each person reads and downloads only their own', async () => {
  const { h, cookie } = await adminSession();
  const other = await memberBusiness(h, 'Report Member');
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ acceptDownloads: true }); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal');
    await p.getByRole('link', { name: 'Monthly Reports' }).first().click();
    await p.waitForURL(/\/portal\/monthly-reports/);
    assert.match(await p.locator('h1').innerText(), /Monthly Reports/);
    const office = p.getByTestId('reports-office');
    await office.waitFor();
    await office.locator('input[name="period"]').fill(period);
    await office.getByRole('button', { name: 'Build reports for this month' }).click();
    await p.waitForURL(/ok=1/);
    const rows = p.getByTestId('report-row');
    await rows.first().waitFor();
    const text = await p.locator('[data-testid="report-row"]').allInnerTexts();
    assert.ok(text.some(t => /Executive/.test(t)), 'the administrator receives the executive report');
    assert.ok(text.some(t => /Business owner/.test(t)), 'the administrator receives the report for their own business');
    assert.ok(!text.some(t => t.includes(other.name)), 'another business\'s report is not listed');
    await rows.filter({ hasText: 'Executive' }).first().locator('a').first().click();
    await p.waitForURL(/id=/);
    const view = p.getByTestId('report-view');
    await view.waitFor();
    for (const s of ['Network-wide economic activity', 'Membership growth and retention', 'Industry performance', 'Data quality issues', 'Definitions']) assert.ok((await view.innerText()).includes(s), `executive report shows ${s}`);
    const [dl] = await Promise.all([p.waitForEvent('download'), view.getByTestId('report-pdf').click()]);
    const buf = await (await import('node:fs/promises')).readFile(await dl.path());
    assert.equal(buf.subarray(0, 4).toString(), '%PDF');
    const execId = new URL(p.url()).searchParams.get('id');

    // The other member: own reports only, no office tools, and the administrator's report is closed to them.
    const mine = (await (await fetch(API + '/v1/monthly-reports', { headers: { ...base, authorization: `Bearer ${other.token}` } })).json()).reports.filter(r => r.period === period);
    assert.deepEqual(mine.map(r => r.kind).sort(), ['member', 'owner']);
    assert.ok(mine.every(r => r.subject === other.name || r.subject === 'Report Member'));
    const c2 = await b.newContext(); await c2.addCookies([{ name: 'thenet_session', value: other.token, url: WEB }]); const p2 = await c2.newPage();
    await p2.goto(WEB + '/portal/monthly-reports');
    await p2.getByTestId('report-row').first().waitFor();
    assert.equal(await p2.getByTestId('reports-office').count(), 0);
    assert.equal((await p2.request.get(WEB + `/api/monthly-report/${execId}`)).status(), 404);
    await p2.goto(WEB + `/portal/monthly-reports?id=${execId}`);
    assert.equal(await p2.getByTestId('report-view').count(), 0);
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${other.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
