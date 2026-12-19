// RR-207 (V30 0060 port): a member asks THE NET for help with a ribbon cutting from Events, Business launches; the office schedules it in
// Admin, Launch calendar; the member then sees the confirmed time and makes a member event draft from it.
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

test("a member requests a ribbon cutting and the office schedules it", async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Launch Host ${stamp}`; const email = `launch-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Workshops', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Launch request website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const pad = n => String(n).padStart(2, '0');
  const day = new Date(Date.now() + (30 + Math.floor(Math.random() * 900)) * 864e5); const ymd = `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;
  const b = await chromium.launch();
  try {
    const mc = await b.newContext({ viewport: { width: 1440, height: 900 } }); await mc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await mc.newPage();
    await p.goto(WEB + '/portal/events?tab=launches');
    const desk = p.getByTestId('launch-desk');
    assert.match(await desk.innerText(), /A request is not a booking or purchase\./);
    await desk.getByLabel('Celebration type').selectOption('ribbon_cutting');
    await desk.getByLabel('Business celebration title').fill(`Ribbon cutting ${stamp}`);
    await desk.getByLabel('Location address').fill('300 Oak St, Dallas, TX');
    await desk.getByLabel('Preferred start (Central)').fill(`${ymd}T11:00`);
    await desk.getByLabel('Preferred end (Central)').fill(`${ymd}T12:00`);
    await desk.getByRole('button', { name: 'Submit launch request' }).click();
    const card = p.getByTestId('launch-request').filter({ hasText: `Ribbon cutting ${stamp}` });
    await card.waitFor(); assert.match(await card.innerText(), /Submitted/i);

    const ac = await b.newContext({ viewport: { width: 1440, height: 900 } }); await ac.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const q = await ac.newPage();
    await q.goto(WEB + '/portal/admin?tab=launches');
    const staffCard = q.getByTestId('launch-request').filter({ hasText: `Ribbon cutting ${stamp}` });
    await staffCard.getByRole('button', { name: 'Confirm schedule' }).click();
    await q.getByTestId('launch-request').filter({ hasText: `Ribbon cutting ${stamp}` }).getByText(/Staff calendar:/).waitFor();

    await p.goto(WEB + '/portal/events?tab=launches');
    const c2 = p.getByTestId('launch-request').filter({ hasText: `Ribbon cutting ${stamp}` });
    assert.match(await c2.innerText(), /Scheduled/i);
    await c2.getByRole('button', { name: 'Create linked event draft' }).click();
    await p.getByTestId('launch-request').filter({ hasText: `Ribbon cutting ${stamp}` }).getByRole('link', { name: 'Open linked event' }).waitFor();
  } finally { await b.close(); }
});
