// P-01 Spotlight of the Month. From the member's profile in the Member Database an administrator opens the scheduling panel, fills in every field,
// sends it for approval, the owner approves the wording (RR-217), the office approves it, and it stays off the website until its publication time. Automatic publication, archiving and
// Spotlight History are covered by apps/api/test/spotlight-schedule.test.ts. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const ym = n => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now() + Math.floor(Math.random() * 1000); const name = `${label} ${stamp}`; const email = `spot-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Spotlight test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Spotlight website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const iv = (await (await fetch(API + '/v1/spotlight/interviews', { method: 'POST', headers: u, body: JSON.stringify({ businessId: ap.business.id, preferredMonth: ym(2), topics: 'Our story in Dallas' }) })).json()).id;
  await fetch(API + `/v1/spotlight/interviews/${iv}`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' }) });
  await fetch(API + `/v1/spotlight/interviews/${iv}`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'recorded' }) });
  assert.equal((await fetch(API + `/v1/spotlight/interviews/${iv}`, { method: 'POST', headers: u, body: JSON.stringify({ action: 'consent' }) })).status, 200);
  const l = await (await fetch(API + '/v1/listings', { method: 'POST', headers: u, body: JSON.stringify({ businessId: ap.business.id, kind: 'service', name: 'Spotlight roof inspection', category: 'Roofing', description: 'Full roof inspection with a written report.', pricingMode: 'fixed', priceCents: 25000, primaryAction: 'request_quote' }) })).json();
  await fetch(API + `/v1/listings/${l.id}/publish`, { method: 'POST', headers: u, body: JSON.stringify({ publish: true }) });
  return { name, businessId: ap.business.id, u, tok };
}

test('an administrator schedules Spotlight of the Month from the member profile with every panel field; it stays hidden until its time', async () => {
  const { h, cookie } = await adminSession();
  const m = await memberBusiness(h, 'Spotlight Roofing');
  const b = await chromium.launch();
  let fid = null; const HEAD = `${m.name} keeps Dallas dry`;
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + `/portal/database?q=${encodeURIComponent(m.name)}`);
    // Earlier runs leave businesses with the same leading words, so pick the row that names this run's business.
    await p.locator('.panel > .row').filter({ hasText: m.name }).getByTestId('make-spotlight').click();
    await p.waitForURL(/tab=spotlight&business=/);
    const form = p.locator('form:has([data-testid="spotlight-panel"])');
    assert.match(await form.innerText(), new RegExp(m.name));
    // A month in the schedule window that no spotlight holds yet (withdrawn ones do not hold a month).
    const held = new Set((await (await fetch(API + '/v1/spotlight/features/admin', { headers: h })).json()).features.filter(x => x.status !== 'withdrawn').map(x => x.month.slice(0, 7)));
    const month = [24, 23, 22, 21, 20, 19, 18].map(ym).find(x => !held.has(x));
    await form.locator('input[name="month"]').fill(month);
    await form.locator('select[name="interviewId"]').selectOption({ index: 1 }).catch(async () => form.locator('select[name="interviewId"]').selectOption({ index: 0 }));
    await form.locator('input[name="headline"]').fill(HEAD);
    await form.locator('textarea[name="story"]').fill('A family business that has roofed Dallas homes and offices for three decades.');
    await form.locator('input[name="coverUrl"]').fill('https://cdn.example.org/spotlight-cover.jpg');
    await form.locator('input[name="videoUrl"]').fill('https://video.example.org/spotlight');
    await form.getByLabel(/Spotlight roof inspection/).check();
    await form.getByLabel('Show in the mobile app').uncheck();
    await form.getByLabel('LinkedIn').check();
    await form.locator('input[name="socialMessage"]').fill('Meet this month\'s Spotlight');
    await form.getByLabel('Send for approval now').check();
    await form.getByRole('button', { name: 'Save spotlight' }).click();
    await p.waitForURL(/ok=1/);
    const row = p.getByTestId('spotlight-row').filter({ hasText: HEAD });
    await row.waitFor();
    assert.match(await row.innerText(), /Pending approval/i);
    assert.match(await row.innerText(), /share on linkedin/i);
    // RR-217: THE NET cannot schedule it until the owner approves this exact wording on the Interviews page.
    assert.match(await row.innerText(), /Waiting for the owner to approve this wording\./);
    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: m.tok, url: WEB }]); const mp = await mc.newPage();
    await mp.goto(WEB + '/portal/interviews');
    const item = mp.getByTestId('my-spotlight-item').filter({ hasText: HEAD });
    assert.match(await item.innerText(), /A family business that has roofed Dallas homes/);
    await item.getByRole('button', { name: 'Approve this wording' }).click();
    await mp.getByText('Approved. THE NET can now schedule your Spotlight with this wording.').waitFor();
    assert.match(await mp.getByTestId('my-spotlight-item').filter({ hasText: HEAD }).innerText(), /Approved by you, waiting for THE NET to schedule it/i);
    await p.reload();
    assert.match(await p.getByTestId('spotlight-row').filter({ hasText: HEAD }).innerText(), /The owner approved this wording\./);
    await p.getByTestId('spotlight-row').filter({ hasText: HEAD }).getByRole('button', { name: 'Approve and schedule' }).click();
    await p.getByTestId('spotlight-row').filter({ hasText: HEAD }).filter({ hasText: /Scheduled/i }).waitFor();
    const all = (await (await fetch(API + '/v1/spotlight/features/admin', { headers: h })).json()).features;
    const f = all.find(x => x.headline === HEAD && x.business.id === m.businessId);
    fid = f.id;
    assert.equal(f.month.slice(0, 7), month); assert.equal(f.coverUrl, 'https://cdn.example.org/spotlight-cover.jpg'); assert.equal(f.showApp, false); assert.deepEqual(f.socialChannels, ['linkedin']);
    assert.equal(f.services[0].name, 'Spotlight roof inspection');
    await p.goto(WEB + '/spotlight');
    assert.equal(await p.getByText(HEAD).count(), 0, 'not public before its time');
  } finally {
    await b.close();
    if (fid) await fetch(API + `/v1/spotlight/features/${fid}/status`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'withdraw' }) });
    await fetch(API + `/v1/admin/membership/complimentary/${m.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
