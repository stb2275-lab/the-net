// RR-204: a member makes a one-time testimonial link on a CRM contact; the customer writes the testimonial on THE NET's page and the
// contact shows it waiting for THE NET's review. Needs ADMIN_CRED (the administrator approves the test business).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function member(h, name, stamp) {
  const email = `testimonial-${name.split(' ')[1].toLowerCase()}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: '1', services: 'Consulting', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Testimonial request website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { biz: ap.business.id, tok: login.token, userId: login.user?.id, u: { ...base, authorization: `Bearer ${login.token}` } };
}

test('a testimonial link from the contact page lets the customer write one that waits for review', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const owner = await member(h, `Testimonial Owner ${stamp}`, stamp);
  const contact = await (await fetch(API + `/v1/crm/${owner.biz}/contacts`, { method: 'POST', headers: owner.u, body: JSON.stringify({ firstName: 'Rae', lastName: `Customer ${stamp}`, allowDuplicate: true }) })).json();
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: owner.tok, url: WEB }]);
    const p = await ctx.newPage();
    await p.goto(WEB + `/portal/crm?contact=${contact.contact.id}`);
    await p.getByRole('button', { name: 'Make a testimonial link' }).click();
    await p.waitForURL(/tlink=/);
    const shown = await p.getByTestId('testimonial-link').innerText();
    const link = shown.match(/https?:\/\/\S+\/testimonial\/[A-Za-z0-9_-]{24,64}/)[0];
    assert.match(await p.getByTestId('testimonial-request').innerText(), /Waiting for them/i);

    const v = await (await b.newContext()).newPage();
    await v.goto(link.replace(/^https?:\/\/[^/]+/, WEB));
    await v.getByTestId('testimonial-form').waitFor();
    await v.getByLabel('Your name as it should appear').fill('Rae C.');
    await v.getByLabel('How you know them').selectOption('customer');
    await v.getByLabel('Your testimonial').fill('They fixed our roof in two days and cleaned up after.');
    await v.getByLabel(/may show what I wrote/).check();
    await v.getByRole('button', { name: 'Send my testimonial' }).click();
    await v.waitForURL(/sent=1/);
    await v.getByRole('heading', { name: 'Thank you' }).waitFor();
    await v.goto(link.replace(/^https?:\/\/[^/]+/, WEB));
    await v.getByRole('heading', { name: 'Thank you' }).waitFor();

    await p.goto(WEB + `/portal/crm?contact=${contact.contact.id}`);
    assert.match(await p.getByTestId('testimonial-request').innerText(), /Received, THE NET is reviewing it/i);
  } finally { await b.close(); }
});
