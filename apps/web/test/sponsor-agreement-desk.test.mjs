// RR-53 sponsorship agreement desk (V8 docs/api/SPONSORSHIP.md), in the browser: after the join steps, the office offers fixed terms, the business owner
// accepts them with an attestation, the office activates, the pipeline shows the term in its 30-day renewal stage, and the public sponsor list shows the placement.
// Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const pdf = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64');

async function memberBusiness(h) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Desk Sponsor Co ${stamp}`; const email = `desk-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Desk Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Sponsorship desk test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  // Click test W-01 (RR-195): member tools need a paid membership; the office lets this test business in for free.
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Website test business' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  const me = await (await fetch(API + '/v1/auth/me', { headers: { ...base, authorization: `Bearer ${login.token}` } })).json();
  return { name, token: login.token, h: { ...base, authorization: `Bearer ${login.token}` }, bizId: me.businesses[0].id };
}

test('the office offers fixed terms, the owner accepts, the office activates, and the pipeline and public list follow', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  let tiers = (await (await fetch(API + '/v1/spotlight/sponsors/tiers', { headers: h })).json()).tiers;
  if (!tiers.length) {
    assert.equal((await fetch(API + '/v1/spotlight/sponsors/tiers', { method: 'POST', headers: h, body: JSON.stringify({ key: `d${stamp}`.slice(0, 20), name: 'Event sponsor', rank: 50, benefits: ['Recognition at events'] }) })).status, 201);
    tiers = (await (await fetch(API + '/v1/spotlight/sponsors/tiers', { headers: h })).json()).tiers;
  }
  const sp = await memberBusiness(h);
  const appR = await (await fetch(API + '/v1/spotlight/sponsors/applications', { method: 'POST', headers: sp.h, body: JSON.stringify({ businessId: sp.bizId, tierId: tiers[0].id, message: 'Desk test' }) })).json();
  const appId = appR.id; assert.ok(appId, JSON.stringify(appR));
  const up = await (await fetch(API + `/v1/sponsorship/applications/${appId}/agreement`, { method: 'POST', headers: h, body: JSON.stringify({ title: 'Desk agreement', fileName: 'desk.pdf', contentBase64: pdf('desk ' + stamp) }) })).json();
  assert.ok((await fetch(API + `/v1/sponsorship/applications/${appId}/sign`, { method: 'POST', headers: sp.h, body: JSON.stringify({ fullName: 'Desk Owner', title: 'Owner', agreementSha256: up.sha256, agree: true }) })).status < 300);
  assert.ok((await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approved', note: 'Approved for the desk test' }) })).status < 300);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const end = new Date(Date.parse(today + 'T00:00:00Z') + 20 * 864e5).toISOString().slice(0, 10);
  const terms = `Desk terms ${stamp}: recognition at every event during the term, no exclusivity.`;
  const b = await chromium.launch();
  let agreementId = '';
  try {
    const oc = await b.newContext(); await oc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const o = await oc.newPage();
    const sc = await b.newContext(); await sc.addCookies([{ name: 'thenet_session', value: sp.token, url: WEB }]); const s = await sc.newPage();

    // The office offers the terms from the desk.
    await o.goto(WEB + '/portal/sponsors?view=office');
    await o.getByRole('heading', { name: 'Sponsorship agreement desk' }).waitFor();
    const offer = o.locator('form', { has: o.getByRole('button', { name: 'Send agreement for acceptance' }) });
    await offer.locator('select[name="applicationId"]').selectOption(appId);
    await offer.locator('input[name="startsOn"]').fill(today);
    await offer.locator('input[name="endsOn"]').fill(end);
    await offer.locator('input[name="amountCents:c"]').fill('0');
    await offer.locator('select[name="slot"]').selectOption('events');
    await offer.locator('textarea[name="terms"]').fill(terms);
    await offer.locator('input[name="deliverables:a"]').fill('Event recognition, Newsletter mention');
    await offer.getByRole('button', { name: 'Send agreement for acceptance' }).click();
    await o.waitForURL(/ok=1/);
    const list = await (await fetch(API + `/v1/spotlight/sponsors/agreements?businessId=${sp.bizId}`, { headers: sp.h })).json();
    agreementId = list.agreements[0].id; assert.equal(list.agreements[0].status, 'offered');

    // The owner sees the exact terms and accepts with the attestation.
    await s.goto(WEB + `/portal/sponsors?app=${appId}`);
    await s.getByRole('heading', { name: 'Your sponsorship terms' }).waitFor();
    assert.ok(await s.getByText(terms).isVisible());
    const acceptForm = s.locator('form', { has: s.getByRole('button', { name: 'Accept agreement' }) });
    await acceptForm.locator('input[name="attest:b"]').check();
    await acceptForm.getByRole('button', { name: 'Accept agreement' }).click();
    await s.waitForURL(/ok=1/);

    // The office activates; no receipt is needed for a zero amount.
    await o.goto(WEB + `/portal/sponsors?view=office&v=${stamp}`);
    const card = o.locator('article', { hasText: terms });
    await card.locator('input[name="confirmed:b"]').check();
    await card.getByRole('button', { name: 'Activate sponsorship' }).click();
    await o.waitForURL(/ok=1/);
    await o.goto(WEB + `/portal/sponsors?view=office&v=${stamp}b`);
    const renewal = await o.locator('[data-stage="renewal"]').innerText();
    assert.ok(renewal.includes(sp.name), 'pipeline shows the term in its renewal stage');
    assert.match(await o.locator('article', { hasText: terms }).innerText(), /Active/i);
    const pub = await (await fetch(API + '/v1/spotlight/sponsors/current', { headers: base })).json();
    assert.deepEqual(pub.sponsors.find(x => x.name === sp.name)?.placements, ['events']);
  } finally {
    await b.close();
    if (agreementId) await fetch(API + `/v1/spotlight/sponsors/agreements/${agreementId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Desk test cleanup' }) });
    await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended', note: 'Desk test cleanup' }) });
  }
});
