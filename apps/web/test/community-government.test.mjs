// RR-99 (PROMPT 15: S25-0517, S25-0518, S25-0526, S25-0528): government bids and grants on an industry community page. The moderator
// (here the administrator) posts a bid with its official source; a member tracks it in the bidding portal and records a fresh source check. Needs ADMIN_CRED.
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
  const name = `${label} ${stamp}`; const email = `gov-${label.toLowerCase().replace(/[^a-z]+/g, '-')}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Fabrication', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Community government website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  assert.equal((await fetch(API + `/v1/businesses/${ap.business.id}`, { method: 'PATCH', headers: u, body: JSON.stringify({ servicesText: `Custom trailer weldfab${stamp} work` }) })).status, 200);
  return { name, id: ap.business.id, tok, u };
}

test('a moderator posts a government bid with its official source; a member tracks it in the bidding portal and records a fresh source check', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const x = await member(h, 'Bid Tracker', stamp);
  const ind = (await (await fetch(API + '/v1/industries', { headers: { 'x-thenet-association': 'the-net' } })).json()).industries[0].id;
  const cr = await (await fetch(API + '/v1/communities', { method: 'POST', headers: h, body: JSON.stringify({ name: `Bid Builders ${stamp}`, industryIds: [ind] }) })).json();
  const cid = cr.id; const slug = cr.slug;
  assert.equal((await fetch(API + `/v1/communities/${cid}/join`, { method: 'POST', headers: x.u, body: '{}' })).status, 200);
  const b = await chromium.launch();
  const page = async tok => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); return c.newPage(); };
  try {
    const pa = await page(cookie.split('=')[1]);
    await pa.goto(WEB + `/portal/communities/${slug}`);
    const form = pa.locator('form:has([data-testid="opportunity-add"])');
    await form.getByLabel('Type').selectOption('bid');
    await form.getByLabel('Title').fill(`Fire station HVAC ${stamp}`);
    await form.getByLabel('Agency or funder').fill('City of Garland');
    await form.getByLabel('Government level (bids)').selectOption('city');
    await form.getByLabel('Solicitation or opportunity number').fill(`IFB-${stamp}`);
    await form.getByLabel('Official source (https)').fill('https://www.garlandtx.gov/1063/Bids-Proposals');
    await form.getByLabel('Due (Central time)').fill('2027-03-15T14:00');
    await form.getByRole('button', { name: 'Post opportunity' }).click();
    await pa.waitForURL(/ok=1/);
    const posted = pa.getByTestId('community-bid').filter({ hasText: `Fire station HVAC ${stamp}` });
    await posted.waitFor();
    assert.match(await posted.innerText(), /City of Garland · IFB-\d+ · due March 15, 2027 2:00 PM/);
    assert.match(await posted.getByTestId('source-checked').innerText(), /^Source checked /);

    const px = await page(x.tok);
    await px.goto(WEB + `/portal/communities/${slug}`);
    const row = px.getByTestId('community-bid').filter({ hasText: `Fire station HVAC ${stamp}` });
    assert.equal(await row.getByRole('link', { name: 'Official source' }).getAttribute('href'), 'https://www.garlandtx.gov/1063/Bids-Proposals');
    assert.equal(await row.getByRole('button', { name: 'I checked the source today' }).count(), 0);
    await row.getByRole('button', { name: 'Track in my bids' }).click();
    await px.waitForURL(/\/portal\/bids/);
    const tracked = px.locator('.panel').filter({ hasText: `Fire station HVAC ${stamp}` });
    await tracked.waitFor();
    assert.match(await tracked.getByTestId('bid-source').innerText(), /Official source checked /);
    assert.match(await tracked.innerText(), new RegExp(`From the Bid Builders ${stamp} industry community`));
    const bidId = (await (await fetch(API + `/v1/ecosystem/bids?businessId=${x.id}`, { headers: x.u })).json()).bids.find(v => v.title === `Fire station HVAC ${stamp}`).id;
    await px.goto(WEB + '/portal/bids?tab=open');
    await px.locator('.panel').filter({ hasText: `Fire station HVAC ${stamp}` }).getByRole('button', { name: 'I checked the source today' }).click();
    await px.waitForURL(/ok=1/);
    const after = (await (await fetch(API + `/v1/ecosystem/bids?businessId=${x.id}`, { headers: x.u })).json()).bids.find(v => v.id === bidId);
    assert.ok(Date.now() - new Date(after.sourceCheckedAt).getTime() < 120000);
    await fetch(API + '/v1/ecosystem/bids/' + bidId, { method: 'POST', headers: x.u, body: JSON.stringify({ status: 'canceled' }) });
  } finally {
    await b.close();
    await fetch(API + `/v1/communities/${cid}`, { method: 'PATCH', headers: h, body: JSON.stringify({ status: 'archived' }) });
  }
});
