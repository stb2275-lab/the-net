// RR-165 (feature self-explanation audit E-19, E-22): a registered member opens My ticket on the event page (QR code and ticket number);
// the host checks the ticket in; once the event has ended the host's After the event panel sends the thank-you note and the survey,
// the member answers the survey on the event page and the host sees the result. Needs ADMIN_CRED (the administrator's member account
// registers) and the development database (DEV_OWNER_DB) to move the event into the past.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

test('My ticket, door check-in and the after-event thank-you and survey', async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Ticket Host ${stamp}`; const email = `ticket-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Workshops', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Event ticket website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const e = await fetch(API + '/v1/events', { method: 'POST', headers: u, body: JSON.stringify({ organizerBusinessId: ap.business.id, kind: 'workshop', title: `Ticket Workshop ${stamp}`,
    description: 'Used by the event explanation test.', startsAt: inDays(6), endsAt: inDays(6, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' }) });
  assert.equal(e.status, 201, await e.clone().text()); const id = (await e.json()).id;
  // RR-184: sign-up, tickets and results belong to THE NET's events; THE NET's events office takes this one on.
  assert.ok((await fetch(API + `/v1/events/${id}/network`, { method: 'POST', headers: h, body: JSON.stringify({ networkEvent: true }) })).status < 300);
  assert.ok((await fetch(API + `/v1/events/${id}/publish`, { method: 'POST', headers: u, body: '{}' })).status < 300);
  const b = await chromium.launch();
  const db = new Client({ connectionString: DB }); await db.connect();
  try {
    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const m = await mc.newPage();
    await m.goto(WEB + `/events/${id}`);
    await m.getByRole('button', { name: 'Register' }).click();
    const tk = m.getByTestId('my-ticket'); await tk.waitFor();
    assert.match(await tk.innerText(), /Show this at the door\. The host scans it to check you in\./);
    assert.equal(await tk.locator('svg').count(), 1);
    const number = (await m.getByTestId('ticket-number').innerText()).trim();
    const mine = await (await fetch(API + `/v1/events/${id}/my-ticket`, { headers: h })).json();
    assert.equal(number, mine.ticket.number);
    const ci = await fetch(API + `/v1/events/${id}/check-in`, { method: 'POST', headers: u, body: JSON.stringify({ code: mine.ticket.code }) });
    assert.equal(ci.status, 200, await ci.clone().text());
    await m.reload(); await m.getByTestId('ticket-checked-in').waitFor();

    await db.query(`update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id = $1`, [id]);
    const hc = await b.newContext(); await hc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await hc.newPage();
    await p.goto(WEB + `/portal/events?id=${id}`);
    const after = p.getByTestId('after-event'); await after.waitFor();
    await after.getByRole('button', { name: 'Send thank-you note' }).click();
    await p.getByText('Thank-you note sent to 1 guests who came.').waitFor();
    await p.getByTestId('after-event').getByRole('button', { name: 'Send survey' }).click();
    await p.getByText('Survey sent to 1 guests who came. Answers show here as they come in.').waitFor();
    assert.match(await p.getByTestId('survey-results').innerText(), /^0 answered/);

    await m.goto(WEB + `/events/${id}#survey`);
    const sv = m.getByTestId('event-survey'); await sv.waitFor();
    await sv.locator('select[name="answers.useful:n"]').selectOption('5');
    await sv.locator('select[name="answers.again"]').selectOption('Yes');
    await sv.locator('textarea[name="answers.comment"]').fill('Clear and useful.');
    await m.getByRole('button', { name: 'Send answers' }).click();
    await m.getByText('Thank you. Your answers went to the host.').waitFor();
    await m.getByTestId('survey-answered').waitFor();

    await p.goto(WEB + `/portal/events?id=${id}`);
    assert.match(await p.getByTestId('survey-results').innerText(), /1 answered · average 5 of 5 · 1 would come again · 0 would not/);
    assert.match(await p.getByTestId('after-event').innerText(), /"Clear and useful\."/);
  } finally {
    await b.close(); await db.end();
    await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
