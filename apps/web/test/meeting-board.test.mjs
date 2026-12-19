// RR-206 (V30 0061 port): the host of an event opens a private meeting board from the event screen, adds a note and turns it into a CRM
// follow-up task with a lead and a due time; the note then shows the task status. A member who is not registered sees no contribution form.
// Needs ADMIN_CRED (the administrator's member account is the invited member).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

test("a host turns a meeting note into a CRM follow-up", async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Meeting Host ${stamp}`; const email = `meeting-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Workshops', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Meeting board website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const e = await fetch(API + '/v1/events', { method: 'POST', headers: u, body: JSON.stringify({ organizerBusinessId: ap.business.id, kind: 'workshop', title: `Meeting Workshop ${stamp}`,
    description: 'Used by the event explanation test.', startsAt: inDays(6), endsAt: inDays(6, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', cancellationPolicy: 'Cancel by the day before so someone else can come.' }) });
  assert.equal(e.status, 201, await e.clone().text()); const id = (await e.json()).id;
  assert.ok((await fetch(API + `/v1/events/${id}/publish`, { method: 'POST', headers: u, body: '{}' })).status < 300);
  const b = await chromium.launch();
  try {
    const hc = await b.newContext({ viewport: { width: 1440, height: 900 } }); await hc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await hc.newPage();
    await p.goto(WEB + `/portal/events?id=${id}`);
    const panel = p.getByTestId('meeting-board');
    assert.match(await panel.innerText(), /Turn any note into a follow-up task in your CRM\./);
    await panel.getByRole('button', { name: 'Start the meeting board' }).click();
    await p.waitForURL(/\/portal\/whiteboard\?id=/);
    assert.match(await p.locator('h1').innerText(), new RegExp(`Meeting: Meeting Workshop ${stamp}`));
    await p.getByLabel('Note').fill(`Order name badges ${stamp}`);
    await p.getByRole('button', { name: 'Add note' }).click();
    await p.getByText(`Order name badges ${stamp}`).waitFor();
    const f = p.getByTestId('note-followup').first();
    await f.locator('summary').click();
    const due = new Date(Date.now() + 3 * 864e5); const pad = n => String(n).padStart(2, '0');
    await f.getByLabel('Due date and time (Central)').fill(`${due.getUTCFullYear()}-${pad(due.getUTCMonth() + 1)}-${pad(due.getUTCDate())}T10:00`);
    await f.getByRole('button', { name: 'Assign follow-up' }).click();
    await p.getByTestId('note-followup-status').first().waitFor();
    assert.match(await p.getByTestId('note-followup-status').first().innerText(), /CRM follow-up: Open/i);
    await p.goto(WEB + `/portal/events?id=${id}`);
    assert.equal(await p.getByTestId('meeting-board-open').count(), 1);

    const ac = await b.newContext({ viewport: { width: 1440, height: 900 } }); await ac.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const q = await ac.newPage();
    await q.goto(WEB + `/portal/events?id=${id}`);
    assert.equal(await q.getByTestId('meeting-contribute').count(), 0);
    assert.equal(await q.getByTestId('meeting-board').count(), 0);
  } finally { await b.close(); }
});
