// RR-219 (C21-0042, C21-0043): a member opens a local room for their city from Collaboration Rooms. It shows under Local rooms marked
// Your city, a city search finds it, a local room without a city is refused, and a room nobody can join on their own shows By invitation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('a member opens a local room for their city and a private room', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const town = `Lakeview${stamp.toString(36)}`; const name = `Local Room Co ${stamp}`; const email = `localroom-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: town, industry: String(ind), services: 'Bookkeeping', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Local rooms website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 } }); await c.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/rooms');
    const local = p.getByTestId('local-rooms');
    assert.match(await local.innerText(), new RegExp(`Your businesses are in ${town}\\.`));
    const form = p.locator('form').filter({ hasText: 'Open a room' });
    // A local room with no city is refused with a plain message.
    await form.getByLabel('Name').fill(`No city ${stamp}`);
    await form.getByLabel('Type').selectOption('local');
    await form.getByRole('button', { name: 'Open room' }).click();
    await p.getByText('Name the city for a local room.').waitFor();
    await p.goto(WEB + '/portal/rooms');
    const f2 = p.locator('form').filter({ hasText: 'Open a room' });
    await f2.getByLabel('Name').fill(`${town} owners ${stamp}`);
    await f2.getByLabel('Type').selectOption('local');
    await f2.getByLabel('City (local rooms only)').fill(town);
    await f2.getByLabel(/Any member can join/).check();
    await f2.getByRole('button', { name: 'Open room' }).click();
    await p.waitForLoadState('networkidle');
    await p.goto(WEB + '/portal/rooms');
    const row = p.getByTestId('local-room').filter({ hasText: `${town} owners ${stamp}` });
    assert.match(await row.innerText(), /Your city/i);
    assert.match(await row.innerText(), new RegExp(`${town} · 1 member`));
    // City search
    await p.goto(WEB + `/portal/rooms?city=${encodeURIComponent(town.toLowerCase())}`);
    assert.equal(await p.getByTestId('local-room').count(), 1);
    await p.goto(WEB + `/portal/rooms?city=Nowhere${stamp}`);
    assert.match(await p.getByTestId('local-rooms').innerText(), new RegExp(`No local room for Nowhere${stamp} yet\\. Open one below\\.`));
    // A private room (box left unchecked) shows By invitation in the room list.
    await p.goto(WEB + '/portal/rooms');
    const f3 = p.locator('form').filter({ hasText: 'Open a room' });
    await f3.getByLabel('Name').fill(`Private bid team ${stamp}`);
    await f3.getByRole('button', { name: 'Open room' }).click();
    await p.waitForLoadState('networkidle');
    await p.goto(WEB + '/portal/rooms');
    const prow = p.locator('.row').filter({ hasText: `Private bid team ${stamp}` }).first();
    assert.match(await prow.innerText(), /By invitation/i);
  } finally { await b.close(); }
});
