// RR-90 (S25-0400): joining with the same Gmail mailbox written another way is refused, and an application for a business with the
// same name as a member business shows a warning to the reviewer. Other duplicate signs are covered by apps/api/test/duplicate-accounts.test.ts.
// Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('a second account for the same mailbox is refused and a same-name application carries a warning for the reviewer', async () => {
  const { h, cookie } = await adminSession();
  const ind = String((await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id);
  const stamp = Date.now(); const name = `Cedar Ridge Fence ${stamp}`; const password = 'Correct-Horse-Battery-71';
  const join = (email, business) => fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Cedar Ridge', business, city: 'Dallas', industry: ind, services: 'Fences', attest: 'yes' }) });
  const j = await join(`cedar.ridge.${stamp}@gmail.com`, name);
  assert.equal(j.status, 201, await j.clone().text());
  const again = await join(`cedarridge${stamp}+second@gmail.com`, `Another Fence ${stamp}`);
  assert.equal(again.status, 409);
  assert.match((await again.json()).message, /already exists/);
  const apps = async () => (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications;
  const first = (await apps()).find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${first.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  const twin = `The Cedar Ridge Fence ${stamp} LLC`;
  assert.equal((await join(`twin-${stamp}@example.org`, twin)).status, 201);
  const second = (await apps()).find(a => a.business.name === twin);
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=applications');
    const panel = p.locator('.panel', { hasText: twin }).first();
    await panel.waitFor();
    const warn = panel.getByTestId('possible-duplicates');
    assert.match(await warn.innerText(), new RegExp(`${name} \\(Active\\): Same business name`, 'i'));
    assert.match(await warn.innerText(), /One owner may run more than one business/);
    assert.equal(await p.locator('.panel', { hasText: `Another Fence ${stamp}` }).count(), 0);
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/applications/${second.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'reject', note: 'Test finished' }) }).catch(() => {});
  }
});
