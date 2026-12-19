// RR-86 (S25-0403, S25-0412): a visitor who scanned the member page QR code asks the business a question on its storytelling page;
// the business sees it under Inquiries, From my pages, and opens the new CRM lead. Spotlight page questions are covered by
// apps/api/test/page-inquiries.test.ts (a published Spotlight needs the scheduled publication run). Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('a question from the storytelling page after a QR scan becomes a CRM lead the business can open', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Story Ask Plumbing ${stamp}`; const email = `story-ask-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Story Ask', business: name, city: 'Dallas', industry: String(ind), services: 'Plumbing', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Page inquiry website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const slug = (await (await fetch(API + '/v1/auth/me', { headers: u })).json()).businesses[0].slug;
  const b = await chromium.launch();
  try {
    const visitor = await (await b.newContext()).newPage();
    await visitor.goto(WEB + `/m/${slug}?src=qr`);
    const form = visitor.getByTestId('ask-business');
    assert.match(await form.innerText(), new RegExp(`Ask ${name} a question`, 'i'));
    await form.getByLabel('Your name').fill('Quinn Scanner');
    await form.getByLabel('Your email address').fill(`quinn-${stamp}@example.org`);
    await form.getByLabel('Your question').fill('We met at your expo table. Do you service tankless water heaters?');
    await form.getByRole('checkbox').check();
    await form.getByRole('button', { name: 'Send my question' }).click();
    await visitor.getByTestId('ask-sent').waitFor();
    assert.match(await visitor.getByTestId('ask-sent').innerText(), /They may contact you about this question only/);

    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/m/${slug}`);
    assert.equal(await p.getByTestId('ask-business').count(), 0);
    await p.goto(WEB + '/portal/inquiries?tab=pages');
    const row = p.getByTestId('page-inquiry').filter({ hasText: 'Quinn Scanner' });
    await row.waitFor();
    const text = await row.innerText();
    assert.match(text, /Member page QR code/i); assert.match(text, /Not verified/i); assert.match(text, /tankless water heaters/);
    await row.getByRole('link', { name: 'Open in CRM' }).click();
    await p.waitForURL(/\/portal\/crm\?contact=/);
    const crm = (await (await fetch(API + `/v1/crm/${ap.business.id}/contacts?q=quinn-${stamp}`, { headers: u })).json()).contacts;
    assert.equal(crm.length, 1);
    assert.equal(crm[0].source, 'qr');
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
