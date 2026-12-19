// RR-208 (V30 0044 port): a member invites another member business to collaborate from Collaborations; the other business sees it,
// suggests changes, and the first business accepts. Needs ADMIN_CRED (the administrator owns the other business).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

test("two member businesses agree to collaborate", async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Collab Host ${stamp}`; const email = `collab-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Workshops', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Collaboration website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const other = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0];
  const pad = n => String(n).padStart(2, '0'); const d = new Date(Date.now() + 20 * 864e5); const ymd = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const b = await chromium.launch();
  try {
    const mc = await b.newContext({ viewport: { width: 1440, height: 900 } }); await mc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await mc.newPage();
    await p.goto(WEB + `/portal/connections?to=${other.id}&pq=${encodeURIComponent(other.name)}`);
    assert.match(await p.locator('body').innerText(), /Say what the work is, the role you want them to play and a deadline\./);
    const inv = p.getByTestId('connection-invite');
    assert.equal(await inv.getByLabel('Member business').inputValue(), other.id);
    await inv.getByLabel('What the work is').fill(`Joint workshop ${stamp}`);
    await inv.getByLabel('Role you want them to play').fill('Co-presenter');
    await inv.getByLabel('Deadline (Central)').fill(`${ymd}T17:00`);
    await inv.getByRole('button', { name: 'Send invitation' }).click();
    await p.getByText('Invitation sent. Their owners and managers get a notice.').waitFor();
    assert.match(await p.getByTestId('connection').filter({ hasText: `Joint workshop ${stamp}` }).innerText(), /Waiting for an answer/i);

    const ac = await b.newContext({ viewport: { width: 1440, height: 900 } }); await ac.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const q = await ac.newPage();
    await q.goto(WEB + '/portal/connections');
    const card = q.getByTestId('connection').filter({ hasText: `Joint workshop ${stamp}` });
    assert.match(await card.innerText(), /Role they asked you to play: Co-presenter/);
    await card.getByTestId('connection-counter').locator('summary').click();
    await card.getByLabel('Role').fill('Co-presenter and host');
    await card.getByLabel('New deadline (Central)').fill(`${ymd}T18:00`);
    await card.getByRole('button', { name: 'Send my changes' }).click();
    await q.getByText('Your changes were sent. They decide next.').waitFor();

    await p.goto(WEB + '/portal/connections');
    const mine = p.getByTestId('connection').filter({ hasText: `Joint workshop ${stamp}` });
    assert.match(await mine.innerText(), /Co-presenter and host/);
    await mine.getByRole('button', { name: 'Accept' }).click();
    await p.getByText('Accepted. You are now working together on this.').waitFor();
    assert.match(await p.getByTestId('connection').filter({ hasText: `Joint workshop ${stamp}` }).innerText(), /Working together/i);
    const end = p.getByTestId('connection').filter({ hasText: `Joint workshop ${stamp}` }).getByRole('button', { name: 'End this collaboration' });
    await end.click(); await p.waitForLoadState('networkidle');
  } finally { await b.close(); }
});
