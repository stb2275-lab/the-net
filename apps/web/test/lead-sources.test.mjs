// RR-95 (S25-0501): My Numbers, Where your leads came from: leads added in the period by original source, with opportunities, conversions,
// conversion rate and won value, a CSV download, and each lead's source and result in the records. Needs ADMIN_CRED.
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
  const name = `${label} ${stamp}`; const email = `leadsrc-${label.split(' ')[0].toLowerCase()}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Fabrication', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Lead sources website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  assert.equal((await fetch(API + `/v1/businesses/${ap.business.id}`, { method: 'PATCH', headers: u, body: JSON.stringify({ servicesText: `Custom trailer weldfab${stamp} work` }) })).status, 200);
  return { name, id: ap.business.id, tok, u };
}

test('My Numbers shows where leads came from, what they became, and downloads it as CSV', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const x = await member(h, 'Lead Source Tile', stamp);
  const crm = (p, m, body) => fetch(API + `/v1/crm/${x.id}${p}`, { method: m, headers: x.u, body: body ? JSON.stringify(body) : undefined }).then(async r => { assert.ok(r.status < 300, await r.clone().text()); return r.json(); });
  const qr = (await crm('/contacts', 'POST', { firstName: 'Quinn', lastName: `Qr${stamp}`, source: 'qr', sourceDetail: 'Booth sign' })).contact;
  await crm('/contacts', 'POST', { firstName: 'Eve', lastName: `Event${stamp}`, source: 'event' });
  const opp = (await crm('/opportunities', 'POST', { name: `Patio ${stamp}`, contactId: qr.id, valueCents: 120000 })).opportunity;
  await crm(`/opportunities/${opp.id}`, 'PATCH', { stage: 'won' });
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: x.tok, url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/numbers?period=today#metrics');
    const panel = p.getByTestId('lead-sources');
    await panel.waitFor();
    const cells = async s => (await panel.locator(`[data-testid="lead-source"][data-source="${s}"] td`).allInnerTexts()).map(v => v.trim());
    assert.deepEqual(await cells('qr'), ['QR code', '1', '1', '1', '100%', '$1,200']);
    assert.deepEqual(await cells('event'), ['Event', '1', '0', '0', '0%', '$0']);
    const href = await panel.getByTestId('lead-sources-csv').getAttribute('href');
    const csv = await p.evaluate(async u => (await fetch(u)).text(), href);
    assert.match(csv, /^Period,From,To,Source,Leads,With an opportunity,Converted,Conversion,Won value\r\n/);
    assert.match(csv, /,QR code,1,1,1,100%,1200\.00\r\n/);
    await panel.getByRole('link', { name: 'See each lead and its result' }).click();
    const recs = p.getByTestId('metric-records');
    await recs.waitFor();
    const row = recs.getByTestId('record-row').filter({ hasText: `Qr${stamp}` });
    assert.match(await row.innerText(), /QR code\s+Booth sign\s+Won/);
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${x.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
