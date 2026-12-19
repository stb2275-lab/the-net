// RR-196, click test W-02 and W-07. W-02: an ordinary member who opens an admin tab or a governance tab by its link sees no office
// controls; the administrator still does. W-07: My Profile and CRM Add contact say whether the save worked, and a bad phone is named.
// Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function member(h, stamp) {
  const email = `office-ctl-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71'; const name = `Office Ctl ${stamp}`;
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Plumbing', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Office controls website test' }) })).status < 300);
  return (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
}

test('office controls show only to the office, and saves say whether they worked', async () => {
  const { h, cookie } = await adminSession();
  const tok = await member(h, Date.now());
  const b = await chromium.launch();
  try {
    const as = async (v) => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: v, url: WEB }]); return c.newPage(); };
    const p = await as(tok);
    for (const tab of ['agents', 'homepage', 'spotlight', 'chapters', 'deletions']) {
      await p.goto(WEB + `/portal/admin?tab=${tab}`);
      assert.match(await p.locator('main').innerText(), /Not available to your role/, tab);
      assert.equal(await p.locator('main').getByRole('button').count(), 0, tab);
    }
    for (const [tab, btn] of [['committees', 'Create committee'], ['recognition', 'Open award'], ['policy', 'Add item'], ['groupbuy', 'Start']]) {
      await p.goto(WEB + `/portal/governance?tab=${tab}`);
      assert.equal(await p.getByRole('button', { name: btn, exact: true }).count(), 0, tab);
    }
    const a = await as(cookie.split('=')[1]);
    await a.goto(WEB + '/portal/governance?tab=committees');
    assert.equal(await a.getByRole('button', { name: 'Create committee', exact: true }).count(), 1);

    await p.goto(WEB + '/portal/profile');
    await p.locator('textarea[name=summary]').first().fill('We fix pipes across Dallas and Fort Worth, day or night.');
    await p.locator('form').filter({ has: p.locator('textarea[name=summary]') }).first().getByRole('button').first().click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('[role=status]').first().innerText(), /Saved/);

    await p.goto(WEB + '/portal/crm');
    const form = p.locator('form').filter({ has: p.locator('input[name=firstName]') }).first();
    await form.locator('input[name=firstName]').fill('Pat');
    await form.locator('input[name=phone]').fill('abc');
    await form.getByRole('button').first().click();
    await p.waitForURL(/err=/);
    assert.match(await p.locator('[role=alert]').first().innerText(), /Check these: phone/);
    const form2 = p.locator('form').filter({ has: p.locator('input[name=firstName]') }).first();
    await form2.locator('input[name=firstName]').fill('Pat');
    await form2.locator('input[name=phone]').fill('214-555-0142');
    await form2.getByRole('button').first().click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('[role=status]').first().innerText(), /Saved/);
  } finally { await b.close(); }
});
