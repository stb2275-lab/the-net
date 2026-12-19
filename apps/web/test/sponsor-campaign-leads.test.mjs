// RR-91 (S25-0415): a visitor who came through a sponsor's own sponsored placement asks a question on the sponsor's page; the sponsor finds it
// under Inquiries, From my pages, named by the campaign, and the lead is in its CRM with source sponsor. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const pdf = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64');
const today = (d = 0) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `${label} ${stamp}`; const email = `sp-campaign-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Campaign Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Commercial roofing and repair', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  const sh = { ...base, authorization: `Bearer ${login.token}` };
  const me = await (await fetch(API + '/v1/auth/me', { headers: sh })).json();
  return { name, h: sh, biz: me.businesses[0] };
}

test('a question from a sponsored placement visitor becomes a named sponsor campaign lead', async () => {
  const { h } = await adminSession();
  const sp = await memberBusiness(h, 'Campaign Roofing');
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${sp.biz.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Sponsor campaign test' }) })).status < 300);
  const stamp = Date.now();
  const tier = await (await fetch(API + '/v1/spotlight/sponsors/tiers', { method: 'POST', headers: h, body: JSON.stringify({ key: `c${stamp}`.slice(0, 20), name: 'Campaign Gold', rank: 61, benefits: ['Recognition'] }) })).json();
  let appId = null; let ad = null;
  try {
    const ap = await fetch(API + '/v1/spotlight/sponsors/applications', { method: 'POST', headers: sp.h, body: JSON.stringify({ businessId: sp.biz.id, tierId: tier.id }) });
    assert.equal(ap.status, 201, await ap.clone().text()); appId = (await ap.json()).id;
    const up = await (await fetch(API + `/v1/sponsorship/applications/${appId}/agreement`, { method: 'POST', headers: h, body: JSON.stringify({ title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf(appId) }) })).json();
    assert.equal((await fetch(API + `/v1/sponsorship/applications/${appId}/sign`, { method: 'POST', headers: sp.h, body: JSON.stringify({ fullName: 'Campaign Owner', title: 'Owner', agreementSha256: up.sha256, agree: true }) })).status, 200);
    assert.equal((await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approved', note: 'Approved' }) })).status, 200);
    const headline = `Spring roof checkups ${stamp}`;
    const made = await fetch(API + '/v1/governance/ads', { method: 'POST', headers: h, body: JSON.stringify({ sponsorName: sp.name, businessId: sp.biz.id, slot: 'home', headline,
      targetUrl: `https://thenetdfw.com/sponsors/${sp.biz.slug}`, startsOn: today(-1), endsOn: today(20) }) });
    assert.ok(made.status < 300, await made.clone().text()); ad = (await made.json()).id;
    assert.ok((await fetch(API + `/v1/governance/ads/${ad}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approved' }) })).status < 300);
    const b = await chromium.launch();
    try {
      const v = await (await b.newContext()).newPage();
      await v.goto(WEB + `/sponsors/${sp.biz.slug}?ad=${ad}`);
      const form = v.getByTestId('ask-business');
      assert.match(await form.innerText(), new RegExp(`Ask ${sp.name} a question`, 'i'));
      await form.getByLabel('Your name').fill('Casey Campaign');
      await form.getByLabel('Your email address').fill(`casey-${stamp}@example.org`);
      await form.getByLabel('Your question').fill('Saw your spring checkup placement. Do you cover Plano?');
      await form.getByRole('checkbox').check();
      await form.getByRole('button', { name: 'Send my question' }).click();
      await v.getByTestId('ask-sent').waitFor();

      const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: sp.h.authorization.slice(7), url: WEB }]); const p = await ctx.newPage();
      await p.goto(WEB + `/sponsors/${sp.biz.slug}`);
      assert.equal(await p.getByTestId('ask-business').count(), 0);
      await p.goto(WEB + '/portal/inquiries?tab=pages');
      const row = p.getByTestId('page-inquiry').filter({ hasText: 'Casey Campaign' });
      await row.waitFor();
      assert.match(await row.innerText(), new RegExp(`Sponsor campaign: ${headline}`, 'i'));
      const crm = (await (await fetch(API + `/v1/crm/${sp.biz.id}/contacts?q=casey-${stamp}`, { headers: sp.h })).json()).contacts;
      assert.equal(crm.length, 1); assert.equal(crm[0].source, 'sponsor');
    } finally { await b.close(); }
  } finally {
    if (ad) await fetch(API + `/v1/governance/ads/${ad}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended' }) });
    if (appId) await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended', note: 'Test finished' }) });
    await fetch(API + `/v1/admin/membership/complimentary/${sp.biz.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
