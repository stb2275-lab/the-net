// RR-212 (V30 0068 port): the membership office finds a member business in the office CRM, sees its application and membership
// standing, adds a follow-up, marks it done and saves a private note. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('the membership office works a member record', async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Office Record ${stamp}`; const email = `office-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Bookkeeping', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const b = await chromium.launch();
  try {
    const ac = await b.newContext({ viewport: { width: 1440, height: 900 } }); await ac.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const q = await ac.newPage();
    await q.goto(WEB + `/portal/admin?tab=office-crm&q=${encodeURIComponent(name)}`);
    const row = q.getByTestId('office-row').filter({ hasText: name });
    assert.match(await row.innerText(), /Application: Applied\. Membership: None\./);
    assert.match(await row.innerText(), /Not in the member directory/);
    const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
    assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
    assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Office CRM website test' }) })).status < 300);
    await q.goto(WEB + `/portal/admin?tab=office-crm&q=${encodeURIComponent(name)}`);
    await q.getByTestId('office-row').filter({ hasText: name }).getByRole('link', { name: 'Open record' }).click();
    const rec = q.getByTestId('office-record'); await rec.waitFor();
    assert.match(await rec.innerText(), /Membership: Active member\./); assert.match(await rec.innerText(), /Complimentary/i);
    await rec.getByLabel('Follow-up').fill(`Call about renewal ${stamp}`);
    await rec.getByLabel('Due date').fill('2026-01-05');
    await rec.getByRole('button', { name: 'Add follow-up' }).click();
    await q.getByText('Follow-up added.').waitFor();
    const task = q.getByTestId('office-task').filter({ hasText: `Call about renewal ${stamp}` });
    assert.match(await task.innerText(), /Due 2026-01-05/); assert.match(await task.innerText(), /Open/i);
    await q.goto(WEB + `/portal/admin?tab=office-crm&followup=due&q=${encodeURIComponent(name)}`);
    assert.match(await q.getByTestId('office-row').filter({ hasText: name }).innerText(), /1 open follow-up\. Next due 2026-01-05/);
    await q.getByTestId('office-row').filter({ hasText: name }).getByRole('link', { name: 'Open record' }).click();
    await q.getByTestId('office-task').filter({ hasText: `Call about renewal ${stamp}` }).getByRole('button', { name: 'Mark done' }).click(); await q.waitForLoadState('networkidle');
    assert.match(await q.getByTestId('office-task').filter({ hasText: `Call about renewal ${stamp}` }).innerText(), /Done/i);
    await q.getByLabel('Office note').fill(`Owner prefers calls after 3 PM ${stamp}`);
    await q.getByRole('button', { name: 'Save note' }).click();
    await q.getByText('Note saved.').waitFor();
    assert.equal(await q.getByTestId('office-note').filter({ hasText: `Owner prefers calls after 3 PM ${stamp}` }).count(), 1);
  } finally { await b.close(); }
});
