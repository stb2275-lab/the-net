// RR-97 (PROMPT 15): an administrator creates an industry community on the website; a member joins it, sees the members of its industries
// with introductions, opens its group messages, and is named moderator. Needs ADMIN_CRED.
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
  const name = `${label} ${stamp}`; const email = `comm-${label.split(' ')[0].toLowerCase()}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Fabrication', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Industry communities website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  assert.equal((await fetch(API + `/v1/businesses/${ap.business.id}`, { method: 'PATCH', headers: u, body: JSON.stringify({ servicesText: `Custom trailer weldfab${stamp} work` }) })).status, 200);
  return { name, id: ap.business.id, tok, u };
}

test('an administrator creates an industry community; a member joins it, sees its directory and group messages, and is named moderator', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const x = await member(h, 'Community Joiner', stamp);
  const b = await chromium.launch();
  let cid = null;
  const page = async tok => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); return c.newPage(); };
  try {
    const pa = await page(cookie.split('=')[1]);
    await pa.goto(WEB + '/portal/communities');
    const form = pa.locator('form:has([data-testid="community-create"])');
    await form.getByLabel('Name').fill(`Web Builders ${stamp}`);
    await form.getByLabel('Description').fill('Construction members working together.');
    await form.getByLabel('Construction', { exact: true }).check();
    await form.getByRole('button', { name: 'Create community' }).click();
    await pa.waitForURL(/\/portal\/communities\/[0-9a-f-]{36}/);
    cid = pa.url().match(/communities\/([0-9a-f-]{36})/)[1];
    await pa.getByRole('heading', { name: `Web Builders ${stamp}` }).waitFor();

    const px = await page(x.tok);
    await px.goto(WEB + '/portal/communities');
    const card = px.locator(`[data-testid="community"][data-slug="web-builders-${stamp}"]`);
    await card.getByRole('button', { name: 'Join' }).click();
    await px.waitForURL(/ok=1/);
    await px.locator(`[data-testid="community"][data-slug="web-builders-${stamp}"]`).getByText('Joined').waitFor();
    await px.goto(WEB + `/portal/communities/web-builders-${stamp}`);
    const biz = px.getByTestId('community-business').filter({ hasText: x.name });
    await biz.waitFor();
    assert.match(await biz.innerText(), /Request an introduction/);
    const room = await px.getByTestId('community-room').getAttribute('href');
    assert.match(room, /^\/portal\/rooms\?id=[0-9a-f-]{36}$/);
    await px.goto(WEB + room);
    await px.getByRole('heading', { name: `Web Builders ${stamp} members` }).waitFor();

    await pa.goto(WEB + `/portal/communities/${cid}`);
    const mod = pa.locator('form:has-text("Name a moderator from the members")');
    await mod.getByLabel('Name a moderator from the members').selectOption({ label: 'Community Joiner' });
    await mod.getByRole('button', { name: 'Name moderator' }).click();
    await pa.waitForURL(/ok=1/);
    await pa.getByTestId('community-moderators').getByText('Community Joiner').waitFor();
    await px.goto(WEB + `/portal/communities/web-builders-${stamp}`);
    assert.match(await px.getByTestId('community-people').innerText(), /Community Joiner \(moderator\)/);
    // The menu leads here.
    await px.goto(WEB + '/portal');
    assert.equal(await px.locator('a[href="/portal/communities"]').count() > 0, true);
  } finally {
    await b.close();
    if (cid) await fetch(API + `/v1/communities/${cid}`, { method: 'PATCH', headers: h, body: JSON.stringify({ status: 'archived' }) });
    await fetch(API + `/v1/admin/membership/complimentary/${x.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
