// RR-172 (LP-0052): a current sponsor fills in Your vendor details on the portal Sponsors page, and members see a panel for it with tier,
// what it buys, how to get on its vendor list, the contact with a direct line and an Open programs button. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const pdf = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64');
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `${label} ${stamp}`; const email = `sp-vendor-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Profile Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Commercial roofing and repair', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  const sh = { ...base, authorization: `Bearer ${login.token}` };
  const me = await (await fetch(API + '/v1/auth/me', { headers: sh })).json();
  return { name, h: sh, biz: me.businesses[0], token: login.token };
}

test('a sponsor fills in its vendor details and members see them on the Sponsors page', async () => {
  const { h, cookie } = await adminSession();
  const sp = await memberBusiness(h, 'Vendor Panel Co');
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${sp.biz.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Sponsor vendor test' }) })).status < 300);
  const stamp = Date.now();
  const tier = await (await fetch(API + '/v1/spotlight/sponsors/tiers', { method: 'POST', headers: h, body: JSON.stringify({ key: `v${stamp}`.slice(0, 20), name: 'Vendor Silver', rank: 61, benefits: [] }) })).json();
  let appId = null;
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: sp.token, url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/sponsors');
    assert.equal(await p.getByTestId('sponsor-vendor-form').count(), 0, 'no vendor form before the business is a sponsor');
    const ap = await fetch(API + '/v1/spotlight/sponsors/applications', { method: 'POST', headers: sp.h, body: JSON.stringify({ businessId: sp.biz.id, tierId: tier.id }) });
    assert.equal(ap.status, 201, await ap.clone().text()); appId = (await ap.json()).id;
    const up = await (await fetch(API + `/v1/sponsorship/applications/${appId}/agreement`, { method: 'POST', headers: h, body: JSON.stringify({ title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf(appId) }) })).json();
    assert.equal((await fetch(API + `/v1/sponsorship/applications/${appId}/sign`, { method: 'POST', headers: sp.h, body: JSON.stringify({ fullName: 'Vendor Owner', title: 'Owner', agreementSha256: up.sha256, agree: true }) })).status, 200);
    assert.equal((await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approved', note: 'Approved' }) })).status, 200);

    await p.goto(WEB + '/portal/sponsors');
    const form = p.locator('form', { has: p.getByTestId('sponsor-vendor-form') });
    await form.getByLabel('What your business buys').fill('Catering and printing for our events.');
    await form.getByLabel('How to get on your vendor list').fill('Send a capability statement to procurement.');
    await form.getByLabel('Contact name').fill('Jordan Buyer');
    await form.getByLabel('Contact title').fill('Procurement Lead');
    await form.getByLabel('Direct line').fill('214-555-0177');
    await form.getByLabel('Programs link (https)').fill('https://example.org/vendors');
    await form.getByRole('button', { name: 'Save vendor details' }).click();
    await p.waitForURL(/okm=vendorSaved/);
    assert.match(await p.locator('.flash.ok').innerText(), /Vendor details saved/);

    const ma = await (await b.newContext()).newPage();
    await ma.context().addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]);
    await ma.goto(WEB + '/portal/sponsors');
    const card = ma.getByTestId('sponsor-vendor').filter({ hasText: sp.name });
    const txt = await card.innerText();
    assert.match(txt, /Vendor Silver/i);
    assert.match(txt, /What they buy\. Catering and printing for our events\./);
    assert.match(txt, /How to get on their vendor list\. Send a capability statement to procurement\./);
    assert.match(await card.getByTestId('sponsor-vendor-contact').innerText(), /Jordan Buyer, Procurement Lead · 214-555-0177/);
    assert.equal(await card.getByRole('link', { name: '214-555-0177' }).getAttribute('href'), 'tel:2145550177');
    assert.match(await card.getByTestId('sponsor-programs').innerText(), /example\.org\/vendors/);
    assert.equal(await card.getByTestId('sponsor-programs').locator('a').count(), 0);
    assert.equal(await card.getByRole('link', { name: 'View profile' }).getAttribute('href'), `/sponsors/${sp.biz.slug}`);
  } finally {
    await b.close();
    if (appId) await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended', note: 'Test finished' }) });
    await fetch(API + `/v1/admin/membership/complimentary/${sp.biz.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Sponsor vendor test finished' }) });
  }
});
