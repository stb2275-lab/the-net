// RR-222 (S25-0392): a member marks an accepted collaboration done on Collaborations, says what came of it, and both businesses see it
// as done with the completed count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function member(h, ind, label, stamp) {
  const name = `${label} ${stamp}`; const email = `${label.toLowerCase().replace(/\W+/g, '-')}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Events', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Completed collaborations website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  return { tok, id: ap.business.id, name, h: { ...base, authorization: `Bearer ${tok}` } };
}

test('a member marks a collaboration done and both see it counted', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now();
  const a = await member(h, ind, 'Done Host', stamp); const b = await member(h, ind, 'Done Partner', stamp);
  const inv = await fetch(API + `/v1/connections/${a.id}`, { method: 'POST', headers: a.h, body: JSON.stringify({ recipientId: b.id, purpose: `Spring open house ${stamp}`, role: 'Co-host', deadline: new Date(Date.now() + 10 * 864e5).toISOString() }) });
  assert.equal(inv.status, 201, await inv.clone().text()); const cid = (await inv.json()).id;
  assert.equal((await fetch(API + `/v1/connections/${b.id}/${cid}`, { method: 'POST', headers: b.h, body: JSON.stringify({ revision: 1, action: 'accept' }) })).status, 200);
  const br = await chromium.launch();
  try {
    const ctx = await br.newContext({ viewport: { width: 1440, height: 900 } }); await ctx.addCookies([{ name: 'thenet_session', value: a.tok, url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/connections');
    assert.match(await p.getByTestId('collab-completed-count').innerText(), /^0 collaborations done with other members\.$/);
    const card = p.getByTestId('connection').filter({ hasText: `Spring open house ${stamp}` });
    await card.getByTestId('connection-complete').locator('summary').click();
    await card.getByLabel('What came of it (optional)').fill('Thirty guests and two new clients each');
    await card.getByRole('button', { name: 'Mark done' }).click();
    await p.getByText('Marked done. It counts as a completed collaboration for both businesses.').waitFor();
    assert.match(await p.getByTestId('collab-completed-count').innerText(), /^1 collaboration done with other members\.$/);
    const done = p.getByTestId('connection').filter({ hasText: `Spring open house ${stamp}` });
    assert.match(await done.innerText(), /Done/i);
    assert.match(await done.getByTestId('connection-done').innerText(), /You marked it done on .+\. What came of it: Thirty guests and two new clients each/);
    const c2 = await br.newContext({ viewport: { width: 1440, height: 900 } }); await c2.addCookies([{ name: 'thenet_session', value: b.tok, url: WEB }]); const q = await c2.newPage();
    await q.goto(WEB + '/portal/connections');
    assert.match(await q.getByTestId('collab-completed-count').innerText(), /^1 collaboration done/);
    assert.match(await q.getByTestId('connection').filter({ hasText: `Spring open house ${stamp}` }).getByTestId('connection-done').innerText(), new RegExp(`Done Host ${stamp} marked it done`));
  } finally { await br.close(); }
});
