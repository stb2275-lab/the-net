// RR-216 (V30 0050): CRM marketing tab shows counts of waiting messages and why they are held. Needs ADMIN_CRED and DEV_OWNER_DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

async function member(h, name, stamp) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const email = `mr-${stamp}-${Math.random().toString(36).slice(2, 7)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Consulting', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Message readiness website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const slug = (await (await fetch(API + '/v1/auth/me', { headers: u })).json()).businesses[0].slug;
  return { biz: ap.business.id, tok, u, slug };
}

test('CRM marketing shows waiting messages and why, only to the business', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const a = await member(h, `Readiness Alpha ${stamp}`, stamp);
  const c = await member(h, `Readiness Beta ${stamp}`, stamp);
  const contact = await (await fetch(API + `/v1/crm/${a.biz}/contacts`, { method: 'POST', headers: a.u, body: JSON.stringify({ firstName: 'Rae', lastName: `Waiting ${stamp}`, email: `rae-${stamp}@example.org`, allowDuplicate: true }) })).json();
  const db = new Client({ connectionString: DB }); await db.connect();
  try {
    await db.query(`insert into outbound_messages(business_id, crm_contact_id, channel, to_address, template_key, body_text, dedupe_key) values ($1, $2, 'email', $3, 'crm_campaign', 'Hello', $4)`,
      [a.biz, contact.contact.id, `rae-${stamp}@example.org`, `web-readiness-${stamp}`]);
  } finally { await db.end(); }
  const b = await chromium.launch();
  try {
    const pc = await b.newContext({ viewport: { width: 1440, height: 900 } }); await pc.addCookies([{ name: 'thenet_session', value: a.tok, url: WEB }]); const p = await pc.newPage();
    await p.goto(WEB + '/portal/crm?tab=marketing');
    const panel = p.getByTestId('message-readiness');
    const text = await panel.innerText();
    assert.match(text, /Waiting messages/);
    assert.match(text, /nothing here has gone out/);
    assert.ok(await panel.getByTestId('readiness-row').count() >= 1);
    assert.match(text, /Not checked yet|Ready|Stopped|Waiting/);
    const r = await fetch(API + `/v1/crm/${a.biz}/marketing/delivery-readiness`, { headers: c.u });
    assert.equal(r.status, 403);
  } finally { await b.close(); }
});
