// RR-94 (S25-0230, S25-0231, S25-0232): a member sets service territory, who they serve and professional qualifications on My Profile;
// another member finds them on Find me someone like this by territory, capability and qualification, and sees why. Needs ADMIN_CRED.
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
  const name = `${label} ${stamp}`; const email = `terr-${label.split(' ')[0].toLowerCase()}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Fabrication', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Matchmaker territory website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  assert.equal((await fetch(API + `/v1/businesses/${ap.business.id}`, { method: 'PATCH', headers: u, body: JSON.stringify({ servicesText: `Custom trailer stonefab${stamp} work` }) })).status, 200);
  return { name, id: ap.business.id, tok, u };
}

test('a member sets service territory and qualifications, and Find me someone like this filters by territory, capability and qualification', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const x = await member(h, 'Seeker Stone', stamp); const y = await member(h, 'Found Stone', stamp);
  const b = await chromium.launch();
  const page = async tok => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); return c.newPage(); };
  try {
    const py = await page(y.tok);
    await py.goto(WEB + '/portal/profile');
    const form = py.locator('form:has([data-testid="match-profile"])');
    await form.getByLabel('Service territory').fill(`Rockwall${stamp} County`);
    await form.getByLabel('Who I serve').selectOption('regional');
    await form.getByLabel('Professional qualifications').fill(`Certified fabricator${stamp}`);
    await form.getByRole('button', { name: 'Save' }).click();
    await py.waitForURL(/ok=1/);
    const saved = (await (await fetch(API + `/v1/businesses/${y.id}`, { headers: y.u })).json()).business;
    assert.equal(saved.serviceArea, `Rockwall${stamp} County`); assert.equal(saved.serviceScope, 'regional'); assert.equal(saved.qualifications, `Certified fabricator${stamp}`);

    const px = await page(x.tok);
    await px.goto(WEB + `/like-this?kind=business&id=${x.id}&territory=Elsewhere${stamp}`);
    assert.equal(await px.locator('article').filter({ hasText: y.name }).count(), 0);
    const f = px.getByTestId('match-filters');
    await f.getByLabel('Service territory').fill(`rockwall${stamp}`);
    await f.getByLabel('Capability').fill(`stonefab${stamp}`);
    await f.getByLabel('Qualification').fill(`fabricator${stamp}`);
    await f.getByRole('button', { name: 'Filter' }).click();
    await px.waitForURL(new RegExp(`territory=rockwall${stamp}`));
    const card = px.locator('article').filter({ hasText: y.name });
    await card.waitFor();
    const prof = await card.getByTestId('match-profile').innerText();
    assert.match(prof, new RegExp(`Service territory: Rockwall${stamp} County`)); assert.match(prof, new RegExp(`Qualifications: Certified fabricator${stamp}`));
    const txt = await card.innerText();
    assert.match(txt, new RegExp(`Serves rockwall${stamp}`)); assert.match(txt, new RegExp(`Lists the capability: stonefab${stamp}`)); assert.match(txt, new RegExp(`Lists the qualification: fabricator${stamp}`));
    await px.goto(WEB + `/like-this?kind=business&id=${x.id}&qualification=welder${stamp}`);
    await px.getByTestId('match-filters').waitFor();
    assert.equal(await px.locator('article').filter({ hasText: y.name }).count(), 0);
  } finally {
    await b.close();
    for (const id of [x.id, y.id]) await fetch(API + `/v1/admin/membership/complimentary/${id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
