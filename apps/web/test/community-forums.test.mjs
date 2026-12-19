// RR-98 (PROMPT 15: S25-0519, S25-0520, S25-0525): an industry community's forum and resources on the website. Members start a topic and
// reply; the moderator (here the administrator) removes a reply, locks the topic and adds an official source. Needs ADMIN_CRED.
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
  const name = `${label} ${stamp}`; const email = `forum-${label.toLowerCase().replace(/[^a-z]+/g, '-')}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Fabrication', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Community forum website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  assert.equal((await fetch(API + `/v1/businesses/${ap.business.id}`, { method: 'PATCH', headers: u, body: JSON.stringify({ servicesText: `Custom trailer weldfab${stamp} work` }) })).status, 200);
  return { name, id: ap.business.id, tok, u };
}

test('community members start topics and reply; a moderator locks a topic, removes a reply and adds an educational resource', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const x = await member(h, 'Forum Poster', stamp); const y = await member(h, 'Forum Replier', stamp);
  const ind = (await (await fetch(API + '/v1/industries', { headers: { 'x-thenet-association': 'the-net' } })).json()).industries[0].id;
  const cr = await (await fetch(API + '/v1/communities', { method: 'POST', headers: h, body: JSON.stringify({ name: `Forum Builders ${stamp}`, industryIds: [ind] }) })).json();
  const cid = cr.id; const slug = cr.slug;
  for (const m of [x, y]) assert.equal((await fetch(API + `/v1/communities/${cid}/join`, { method: 'POST', headers: m.u, body: '{}' })).status, 200);
  const b = await chromium.launch();
  const page = async tok => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); return c.newPage(); };
  try {
    const px = await page(x.tok);
    await px.goto(WEB + `/portal/communities/${slug}`);
    const forum = px.getByTestId('community-forum');
    await forum.getByLabel('Topic title').fill(`Concrete suppliers ${stamp}`);
    await forum.getByLabel('What would you like to discuss').fill('Who has reliable ready-mix delivery in Collin County?');
    await forum.getByRole('button', { name: 'Start topic' }).click();
    await px.waitForURL(/ok=1/);
    const link = px.getByTestId('forum-topic').filter({ hasText: `Concrete suppliers ${stamp}` }).getByRole('link');
    const href = await link.getAttribute('href');
    const tid = href.match(/topic=([0-9a-f-]{36})/)[1];

    const py = await page(y.tok);
    await py.goto(WEB + `/portal/communities/${slug}?topic=${tid}`);
    const t1 = py.getByTestId('community-topic');
    await t1.getByLabel('Your reply').fill(`Try North Texas Ready Mix ${stamp}`);
    await t1.getByRole('button', { name: 'Reply' }).click();
    await py.waitForURL(/ok=1/);
    await py.getByTestId('topic-reply').filter({ hasText: `North Texas Ready Mix ${stamp}` }).waitFor();
    assert.equal(await py.getByTestId('topic-moderation').count(), 0);

    const pa = await page(cookie.split('=')[1]);
    await pa.goto(WEB + `/portal/communities/${slug}?topic=${tid}`);
    await pa.getByTestId('topic-reply').filter({ hasText: `North Texas Ready Mix ${stamp}` }).getByRole('button', { name: 'Remove reply' }).click();
    await pa.waitForURL(/ok=1/);
    await pa.getByTestId('topic-reply').filter({ hasText: `North Texas Ready Mix ${stamp}` }).waitFor({ state: 'detached' });
    await pa.getByTestId('topic-moderation').getByRole('button', { name: 'Lock topic' }).click();
    await pa.getByTestId('topic-moderation').getByRole('button', { name: 'Unlock topic' }).waitFor();
    const res = pa.locator('form:has([data-testid="resource-add"])');
    await res.getByLabel('Title').fill(`OSHA construction ${stamp}`);
    await res.getByLabel('Kind').selectOption('official_source');
    await res.getByLabel('Web address (https)').fill('https://www.osha.gov/construction');
    await res.getByLabel('Source', { exact: true }).fill('U.S. Department of Labor, OSHA');
    await res.getByLabel('Review by').fill('2027-06-30');
    await res.getByRole('button', { name: 'Add resource' }).click();
    await pa.getByTestId('community-resource').filter({ hasText: `OSHA construction ${stamp}` }).waitFor();

    await py.goto(WEB + `/portal/communities/${slug}?topic=${tid}`);
    assert.match(await py.getByTestId('community-topic').innerText(), /This topic is locked\./);
    assert.equal(await py.getByTestId('topic-reply').count(), 0);
    assert.match(await py.getByTestId('community-resources').innerText(), new RegExp(`OSHA construction ${stamp}[\\s\\S]*U\\.S\\. Department of Labor, OSHA`));
  } finally {
    await b.close();
    await fetch(API + `/v1/communities/${cid}`, { method: 'PATCH', headers: h, body: JSON.stringify({ status: 'archived' }) });
    for (const m of [x, y]) await fetch(API + `/v1/admin/membership/complimentary/${m.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
