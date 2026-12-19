// M-21 (Steven, 16 December 2026: "i need the sponsership clear how to join join within the app. And in the sponsorship, they will have access automatically
// to the documents for the 501c3 information that they will be provided once they have solidified a contract agreement. Then once it's approved, then that
// information will be sent to them. Put that in the portal.")
// In the browser: the public page and the portal show the five steps; a member business applies; the office sends the agreement PDF; the sponsor signs it;
// the office approves; the 501(c)(3) documents appear in the sponsor's portal with a notice; another account cannot download them. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const pdf = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

async function memberBusiness(h) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Sponsor Test Co ${stamp}`; const email = `sponsor-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Sponsor Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Sponsorship test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  // Click test W-01 (RR-195): member tools need a paid membership; the office lets this test business in for free.
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Website test business' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token };
}

test('a business joins as a sponsor step by step and receives the 501(c)(3) documents only after signing and approval', async () => {
  // The public page explains the steps and links into the portal.
  const pub = await (await fetch(WEB + '/sponsors')).text();
  for (const s of ['How to become a sponsor', 'Receive your agreement', 'Sign in the portal', '501(c)(3) documents']) assert.ok(pub.includes(s), `public page shows ${s}`);
  assert.ok(pub.includes('href="/login?next=/portal/sponsors"'));

  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  let tiers = (await (await fetch(API + '/v1/spotlight/sponsors/tiers', { headers: h })).json()).tiers;
  if (!tiers.length) {
    const r = await fetch(API + '/v1/spotlight/sponsors/tiers', { method: 'POST', headers: h, body: JSON.stringify({ key: `t${stamp}`.slice(0, 20), name: 'Event sponsor', rank: 50, benefits: ['Recognition at events'] }) });
    assert.equal(r.status, 201);
    tiers = (await (await fetch(API + '/v1/spotlight/sponsors/tiers', { headers: h })).json()).tiers;
  }
  const sponsor = await memberBusiness(h);
  const outsider = await memberBusiness(h);
  const agreementTitle = `Sponsorship agreement ${stamp}`; const npTitle = `IRS determination letter ${stamp}`;
  const b = await chromium.launch();
  let appId = ''; let npId = '';
  try {
    const sc = await b.newContext(); await sc.addCookies([{ name: 'thenet_session', value: sponsor.token, url: WEB }]); const s = await sc.newPage();
    const oc = await b.newContext(); await oc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const o = await oc.newPage();

    // Step 1: the sponsor sees the steps and applies.
    await s.goto(WEB + '/portal/sponsors');
    assert.ok(await s.getByRole('heading', { name: 'How to become a sponsor' }).isVisible());
    assert.equal(await s.locator('.sp-step').count(), 5);
    await s.selectOption('select[name=tierId]', tiers[0].id);
    await s.fill('textarea[name=message]', 'We want to support THE NET events');
    await s.getByRole('button', { name: 'Apply' }).click();
    await s.waitForURL(/ok=1/);
    await s.getByText('Your application is with the network office').waitFor();
    assert.equal(await s.locator('.sp-step.now b').innerText(), 'Receive your agreement');
    appId = new URL(await s.locator('a[href*="?app="]').first().getAttribute('href'), WEB).searchParams.get('app');
    assert.ok(appId);

    // Step 2: the office sends the agreement PDF from the office view.
    await o.goto(WEB + `/portal/sponsors?view=office&app=${appId}`);
    await o.fill('form:has(input[name=applicationId]) input[name=title]', agreementTitle);
    await o.setInputFiles('form:has(input[name=applicationId]) input[type=file]', { name: 'agreement.pdf', mimeType: 'application/pdf', buffer: pdf('agreement') });
    await o.getByRole('button', { name: 'Send agreement for signature' }).click();
    await o.waitForURL(/ok=/);
    await o.getByText(agreementTitle).waitFor();

    // Step 3: the sponsor opens the agreement and signs it.
    await s.goto(WEB + `/portal/sponsors?app=${appId}`);
    await s.getByText(agreementTitle).waitFor();
    assert.equal(await s.locator('.sp-step.now b').innerText(), 'Sign in the portal');
    const agHref = await s.locator('#application a[href^="/api/sponsor-documents/"]').first().getAttribute('href');
    const ag = await fetch(WEB + agHref, { headers: { cookie: `thenet_session=${sponsor.token}` }, redirect: 'manual' });
    assert.equal(ag.status, 200); assert.equal(ag.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await ag.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    assert.equal((await fetch(WEB + agHref, { headers: { cookie: `thenet_session=${outsider.token}` }, redirect: 'manual' })).status, 307, 'another business is sent away');
    assert.equal(await s.getByText('501(c)(3) documents', { exact: true }).count() <= 1, true);
    await s.fill('input[name=title]', 'Owner');
    await s.check('input[name="agree:b"]');
    await s.getByRole('button', { name: 'Sign agreement' }).click();
    await s.waitForURL(/ok=1/);
    await s.getByText('Signed. The network office is reviewing it for approval.').waitFor();

    // The office adds a 501(c)(3) document; the sponsor still cannot see it before approval.
    await o.goto(WEB + '/portal/sponsors?view=office');
    await o.fill('form:not(:has(input[name=applicationId])):has(input[type=file]) input[name=title]', npTitle);
    await o.setInputFiles('form:not(:has(input[name=applicationId])):has(input[type=file]) input[type=file]', { name: 'determination.pdf', mimeType: 'application/pdf', buffer: pdf('determination') });
    await o.getByRole('button', { name: 'Add document' }).click();
    await o.waitForURL(/ok=/);
    await o.getByText(npTitle).waitFor();
    npId = (await o.locator(`.row:has-text("${npTitle}") a[href^="/api/sponsor-documents/"]`).getAttribute('href')).split('/').pop();
    assert.equal((await fetch(WEB + `/api/sponsor-documents/${npId}`, { headers: { cookie: `thenet_session=${sponsor.token}` }, redirect: 'manual' })).status, 307, 'hidden before approval');

    // Steps 4 and 5: the office approves; the documents appear in the sponsor's portal with a notice.
    await o.goto(WEB + `/portal/sponsors?view=office&app=${appId}`);
    await o.selectOption('select[name=decision]', 'approved');
    await o.fill('input[name=note]', 'Welcome to THE NET sponsors');
    await o.getByRole('button', { name: 'Record decision' }).click();
    await o.waitForURL(/ok=1/);
    await s.goto(WEB + `/portal/sponsors?app=${appId}`);
    await s.getByText('Approved. Your 501(c)(3) documents are below.').waitFor();
    assert.equal(await s.locator('.sp-step.done').count(), 5);
    await s.getByText(npTitle).waitFor();
    const np = await fetch(WEB + `/api/sponsor-documents/${npId}`, { headers: { cookie: `thenet_session=${sponsor.token}` }, redirect: 'manual' });
    assert.equal(np.status, 200);
    assert.equal((await fetch(WEB + `/api/sponsor-documents/${npId}`, { headers: { cookie: `thenet_session=${outsider.token}` }, redirect: 'manual' })).status, 307);
    const notes = await (await fetch(API + '/v1/notifications?limit=50', { headers: { ...base, authorization: `Bearer ${sponsor.token}` } })).json();
    const titles = (notes.notifications ?? notes.items ?? []).map(n => n.title);
    assert.ok(titles.includes('Your 501(c)(3) documents are in the portal'), 'notice sent');
    assert.ok(titles.includes('Your sponsorship agreement is ready to sign'), 'agreement notice sent');
  } finally {
    await b.close();
    // Leave the development data as it was: end the test sponsorship and remove the test document.
    if (appId) await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended', note: 'Test sponsorship ended' }) });
    if (npId) await fetch(API + `/v1/sponsorship/nonprofit-documents/${npId}`, { method: 'DELETE', headers: { 'x-thenet-association': 'the-net', authorization: h.authorization } });
  }
});
