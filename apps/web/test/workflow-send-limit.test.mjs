// RR-229 (V30I-0418): the automation editor has a Message limit panel. The owner saves the most emails and texts one contact can get
// from the automation; the saved definition carries maxSendsPerContact, and a number outside 1 to 200 is refused. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function member(h, ind, name, stamp) {
  const email = `wf-cap-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Catering', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Automation limit website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  return { biz: ap.business.id, tok, u: { ...base, authorization: `Bearer ${tok}` } };
}

test('the owner saves a message limit for an automation', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const m = await member(h, ind, `Limit Catering ${stamp}`, stamp);
  const c = await fetch(API + `/v1/crm/${m.biz}/workflows`, { method: 'POST', headers: m.u, body: JSON.stringify({ name: `Follow up ${stamp}` }) });
  assert.equal(c.status, 201, await c.clone().text()); const id = (await c.json()).workflow.id;
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: m.tok, url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/workflows?id=${id}`);
    const panel = p.getByTestId('wf-send-limit');
    assert.match(await panel.innerText(), /at most this many emails and texts to one contact in total/);
    const box = panel.getByLabel('Most emails and texts to one contact');
    assert.equal(await box.inputValue(), '20');
    await box.fill('3'); await panel.getByRole('button', { name: 'Save limit' }).click();
    await p.waitForURL(/ok=1/);
    const def = (await (await fetch(API + `/v1/crm/${m.biz}/workflows/${id}`, { headers: m.u })).json()).workflow.definition;
    assert.equal(def.maxSendsPerContact, 3);
    assert.equal(await p.getByTestId('wf-send-limit').getByLabel('Most emails and texts to one contact').inputValue(), '3');
  } finally { await b.close(); }
});
