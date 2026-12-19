// RR-87 (S25-0233, S25-0236, S25-0237, S25-0258): a member sets business size, availability and referrals wanted on My Profile;
// another member finds them with the Find me someone like this filters, sees those fields, and invites them to collaborate in a new
// project room; the invited business accepts and is in the room. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function member(h, label, stamp) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const name = `${label} ${stamp}`; const email = `match-${label.split(' ')[0].toLowerCase()}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Fabrication', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Matchmaker filter website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  assert.equal((await fetch(API + `/v1/businesses/${ap.business.id}`, { method: 'PATCH', headers: u, body: JSON.stringify({ servicesText: `Custom trailer weldfab${stamp} work` }) })).status, 200);
  return { name, id: ap.business.id, tok, u };
}

test('filters find a member by size and availability, and Invite to collaborate brings them into a project room', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const x = await member(h, 'Seeker Welding', stamp); const y = await member(h, 'Found Welding', stamp);
  const b = await chromium.launch();
  const page = async tok => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); return c.newPage(); };
  try {
    const py = await page(y.tok);
    await py.goto(WEB + '/portal/profile');
    const form = py.locator('form:has([data-testid="match-profile"])');
    await form.getByLabel('Business size').selectOption('2_10');
    await form.getByLabel('Availability').selectOption('open');
    await form.getByLabel('Referrals I want').fill('Trailer hitch installs');
    await form.getByRole('button', { name: 'Save' }).click();
    await py.waitForURL(/ok=1/);
    const saved = (await (await fetch(API + `/v1/businesses/${y.id}`, { headers: y.u })).json()).business;
    assert.equal(saved.businessSize, '2_10'); assert.equal(saved.availabilityStatus, 'open'); assert.equal(saved.referralPreferences, 'Trailer hitch installs');

    const px = await page(x.tok);
    await px.goto(WEB + `/like-this?kind=business&id=${x.id}&size=51_200`);
    assert.equal(await px.locator('article').filter({ hasText: y.name }).count(), 0);
    const f = px.getByTestId('match-filters');
    await f.getByLabel('Business size').selectOption('2_10');
    await f.getByLabel('Availability').selectOption('open');
    await f.getByLabel('Wants referrals for').fill('hitch');
    await f.getByRole('button', { name: 'Filter' }).click();
    await px.waitForURL(/size=2_10/);
    const card = px.locator('article').filter({ hasText: y.name });
    await card.waitFor();
    const prof = await card.getByTestId('match-profile').innerText();
    assert.match(prof, /2 to 10 people/); assert.match(prof, /Taking new work/); assert.match(prof, /Trailer hitch installs/);
    await card.getByTestId('invite-collab').click();
    await px.waitForURL(/\/portal\/rooms\?invite=/);
    const panel = px.getByTestId('room-invite-panel');
    assert.match(await panel.innerText(), new RegExp(`Invite ${y.name} to collaborate`, 'i'));
    await panel.getByLabel('Room name').fill(`Trailer project ${stamp}`);
    await panel.getByRole('button', { name: 'Open room and invite' }).click();
    await px.waitForURL(/\/portal\/rooms\?id=/);

    await py.goto(WEB + '/portal/rooms?tab=invites');
    const inv = py.getByTestId('room-invite').filter({ hasText: `Trailer project ${stamp}` });
    await inv.waitFor();
    assert.match(await inv.innerText(), new RegExp(`From ${x.name}`));
    await inv.getByRole('button', { name: 'Accept' }).click();
    await py.waitForURL(/\/portal\/rooms\?id=/);
    await py.getByText(y.name).first().waitFor();
    assert.match(await py.locator('body').innerText(), new RegExp(x.name));
  } finally {
    await b.close();
    for (const id of [x.id, y.id]) await fetch(API + `/v1/admin/membership/complimentary/${id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
