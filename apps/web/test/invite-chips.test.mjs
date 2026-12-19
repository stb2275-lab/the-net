// RR-169 (feature self-explanation audit E-09, F-23, N-08): the invite form shows only the field for the chosen audience and picks members
// with a search box and removable name chips; each AI agent card says what to ask it; a collaboration room lists its own whiteboards.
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

test('invite form fields follow the choice, agent cards say what to ask, rooms show their boards', async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Chips Host ${stamp}`; const email = `chips-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Workshops', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Invite chips website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const e = await fetch(API + '/v1/events', { method: 'POST', headers: u, body: JSON.stringify({ organizerBusinessId: ap.business.id, kind: 'workshop', title: `Chips Workshop ${stamp}`,
    description: 'Used by the event explanation test.', startsAt: inDays(6), endsAt: inDays(6, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', cancellationPolicy: 'Cancel by the day before so someone else can come.' }) });
  assert.equal(e.status, 201, await e.clone().text()); const id = (await e.json()).id;
  assert.ok((await fetch(API + `/v1/events/${id}/publish`, { method: 'POST', headers: u, body: '{}' })).status < 300);
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const room = await (await fetch(API + '/v1/spotlight/rooms', { method: 'POST', headers: u, body: JSON.stringify({ name: `Chips room ${stamp}`, kind: 'project', openToJoin: false, businessId: ap.business.id }) })).json();
  const wb = await fetch(API + '/v1/ecosystem/whiteboards', { method: 'POST', headers: u, body: JSON.stringify({ title: `Room board ${stamp}`, roomId: room.id }) });
  const b = await chromium.launch();
  try {
    const hc = await b.newContext({ viewport: { width: 1440, height: 900 } }); await hc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await hc.newPage();
    await p.goto(WEB + `/portal/events?id=${id}`);
    const inv = p.locator('form#invite');
    assert.equal(await inv.locator('input[name="city"]').count(), 0);
    assert.equal(await inv.locator('select[name="userIds:a"]').count(), 0);
    await inv.locator('select[name="audience"]').selectOption('city');
    assert.equal(await inv.locator('input[name="city"]').count(), 1);
    assert.equal(await inv.locator('select[name="industryId:n"]').count(), 0);
    await inv.locator('select[name="audience"]').selectOption('selected');
    assert.equal(await inv.locator('input[name="city"]').count(), 0);
    assert.match(await inv.getByTestId('member-chips').innerText(), /Type a name or business and press Add\./);
    const who = me.user.displayName ?? me.user.name;
    await inv.getByLabel('Find a member').fill(who.slice(0, 6));
    await inv.getByTestId('chip-match').first().waitFor();
    await inv.getByRole('button', { name: 'Add', exact: true }).click();
    assert.equal(await inv.getByTestId('chosen-chip').count(), 1);
    await inv.getByRole('button', { name: 'Send invites' }).click();
    await p.getByText(/Invites sent: 1\. Already invited or opted out: 0\./).waitFor();

    await p.goto(WEB + '/portal/agents');
    assert.ok(await p.getByTestId('agent-ask').count() >= 10);
    assert.match(await p.locator('body').innerText(), /Ask it to find grants your business qualifies for\./);
    if (wb.status < 300) {
      await p.goto(WEB + `/portal/rooms?id=${room.id}`);
      assert.match(await p.getByTestId('room-boards').innerText(), new RegExp(`Room board ${stamp}`));
    } else assert.fail('room board not created: ' + await wb.text());
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
