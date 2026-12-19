// RR-144 (C21-0212) in the browser: in a collaboration room, a member adds a shared document (title, file, size, SHA-256 shown), a file whose
// content does not match its type is refused, a partner in the room downloads the same bytes and has no Remove, and the adder removes it.
// Needs ADMIN_CRED (to approve the test businesses).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function memberBusiness(h, name) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const email = `roomdoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: `${name} Owner`, business: name, city: 'Dallas', industry: String(ind), services: 'Room document test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Room document website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}
const page = async (b, m) => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: m.token, url: WEB }]); return c.newPage(); };


const api = (m, method, url, body) => fetch(API + url, { method, headers: { ...base, authorization: `Bearer ${m.token}` }, body: JSON.stringify(body ?? {}) });

test('room documents: a member adds a document, a partner in the room downloads the same bytes and cannot remove it, the adder removes it', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const a = await memberBusiness(h, `Room Doc Lead ${stamp}`); const z = await memberBusiness(h, `Room Doc Partner ${stamp}`);
  const room = (await (await api(a, 'POST', '/v1/spotlight/rooms', { name: `Doc room ${stamp}`, kind: 'project', openToJoin: false, businessId: a.businessId })).json()).id;
  const inv = await (await api(a, 'POST', `/v1/spotlight/rooms/${room}/invites`, { businessId: z.businessId })).json();
  assert.equal((await api(z, 'POST', `/v1/spotlight/room-invites/${inv.id}`, { accept: true })).status, 200);
  const pdf = Buffer.from(`%PDF-1.4\n% room doc ${stamp}\n%%EOF\n`);
  const sha = (await import('node:crypto')).createHash('sha256').update(pdf).digest('hex');
  const b = await chromium.launch();
  try {
    const p = await page(b, a); const url = WEB + `/portal/rooms?id=${room}`;
    await p.goto(url);
    const f = p.getByTestId('room-documents');
    assert.match(await f.innerText(), /No documents yet/);
    await f.getByLabel('Title (optional)').fill('Scope of work');
    await f.locator('input[type=file]').setInputFiles({ name: 'scope.pdf', mimeType: 'application/pdf', buffer: pdf });
    await f.getByRole('button', { name: 'Add document' }).click(); await p.waitForURL(/ok=1/); await p.goto(url);
    const row = p.locator('[data-doc="Scope of work"]');
    assert.match(await row.innerText(), new RegExp(`scope\\.pdf · 1 KB · added by ${a.name} Owner[\\s\\S]*SHA-256 ${sha}`));
    await f.locator('input[type=file]').setInputFiles({ name: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
    await f.getByRole('button', { name: 'Add document' }).click(); await p.waitForURL(/err=/);
    assert.match(new URL(p.url()).searchParams.get('err'), /does not match its type/);

    const q = await page(b, z); await q.goto(url);
    const zr = q.locator('[data-doc="Scope of work"]');
    assert.equal(await zr.getByRole('button', { name: 'Remove' }).count(), 0);
    const [dl] = await Promise.all([q.waitForEvent('download'), zr.getByRole('link', { name: 'Scope of work' }).click()]);
    assert.equal(dl.suggestedFilename(), 'scope.pdf');
    assert.ok((await (await import('node:fs/promises')).readFile(await dl.path())).equals(pdf));

    await p.goto(url);
    await p.locator('[data-doc="Scope of work"]').getByRole('button', { name: 'Remove' }).click(); await p.waitForURL(/ok=1/); await p.goto(url);
    assert.equal(await p.locator('[data-doc="Scope of work"]').count(), 0);
    const hist = await p.getByTestId('room-history').innerText();
    assert.match(hist, /removed document: Scope of work/); assert.match(hist, /added document: Scope of work \(scope\.pdf\)/);
  } finally {
    await b.close();
    for (const m of [a, z]) await fetch(API + `/v1/admin/membership/complimentary/${m.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Room document website test finished' }) }).catch(() => {});
  }
});
