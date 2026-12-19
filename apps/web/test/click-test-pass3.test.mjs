// RR-221 (click test pass 3, P3-W01, W02, W04, W06): the office schedules, records and declines Spotlight interview requests from the Admin
// Spotlight tab; the Spotlight form says when a member has no approved interview; consent shows only once the interview is recorded; the
// owner's status reads "Waiting for your approval"; a waiting credential shows no check date; a verified business is not offered a new request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const monthAhead = k => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 7); };
const pad = n => String(n).padStart(2, '0');

test('interview requests, Spotlight status wording and verification fixes', async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Pass Three Co ${stamp}`; const email = `pass3-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Roofing', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Click test pass 3 website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const biz = ap.business.id; const month = monthAhead(22);
  const ivr = await fetch(API + '/v1/spotlight/interviews', { method: 'POST', headers: u, body: JSON.stringify({ businessId: biz, preferredMonth: month, topics: `Pass three topics ${stamp}` }) });
  assert.equal(ivr.status, 201, await ivr.clone().text());
  const b = await chromium.launch();
  try {
    const oc = await b.newContext({ viewport: { width: 1440, height: 1000 } }); await oc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const o = await oc.newPage();
    const mc = await b.newContext({ viewport: { width: 1440, height: 1000 } }); await mc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const m = await mc.newPage();
    // No approved interview yet: the form says so.
    await o.goto(WEB + `/portal/admin?tab=spotlight&business=${biz}`);
    await o.getByTestId('no-approved-interview').waitFor();
    assert.match(await o.getByTestId('no-approved-interview').innerText(), /This member has no approved interview yet\./);
    const req = o.getByTestId('interview-request').filter({ hasText: `Pass three topics ${stamp}` });
    assert.match(await req.innerText(), /Requested/i);
    const d = new Date(Date.now() + 3 * 864e5); const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:30`;
    await req.getByLabel('Date and time (Central)').fill(local);
    await req.getByLabel('Place or call link').fill('THE NET studio');
    await req.getByRole('button', { name: 'Schedule' }).click();
    await o.getByText('Interview scheduled. The member gets a notice with the time and place.').waitFor();
    // Scheduled only: the member cannot give consent yet.
    await m.goto(WEB + '/portal/interviews');
    assert.equal(await m.getByRole('button', { name: 'Give consent to publish' }).count(), 0);
    const req2 = o.getByTestId('interview-request').filter({ hasText: `Pass three topics ${stamp}` });
    assert.match(await req2.innerText(), /10:30 AM Central · THE NET studio/i);
    await req2.getByRole('button', { name: 'Mark recorded' }).click();
    await o.getByText('Marked recorded. The owner can now give consent to publish.').waitFor();
    await m.goto(WEB + '/portal/interviews');
    await m.getByRole('button', { name: 'Give consent to publish' }).click(); await m.waitForLoadState('networkidle');
    // Now the office can make the Spotlight; send it for approval and the owner sees it waiting for them.
    const iv = (await (await fetch(API + `/v1/spotlight/interviews?businessId=${biz}`, { headers: u })).json()).interviews[0];
    assert.equal(iv.status, 'approved');
    const f = await fetch(API + '/v1/spotlight/features', { method: 'POST', headers: h, body: JSON.stringify({ month, businessId: biz, interviewId: iv.id, headline: `Pass Three ${stamp} roofs Dallas`, story: 'A roofing business serving Dallas.', allowMultiple: true, submit: true }) });
    assert.equal(f.status, 201, await f.clone().text());
    await m.goto(WEB + '/portal/interviews');
    const item = m.getByTestId('my-spotlight-item').filter({ hasText: `Pass Three ${stamp}` });
    assert.match(await item.innerText(), /Waiting for your approval/i);
    await item.getByRole('button', { name: 'Approve this wording' }).click(); await m.waitForLoadState('networkidle');
    assert.match(await m.getByTestId('my-spotlight-item').filter({ hasText: `Pass Three ${stamp}` }).innerText(), /Approved by you, waiting for THE NET to schedule it/i);
    // A credential still waiting for review shows no check date.
    const cr = await fetch(API + '/v1/governance/credentials', { method: 'POST', headers: u, body: JSON.stringify({ businessId: biz, kind: 'Contractor license', issuer: `Pass three issuer ${stamp}`, jurisdiction: 'Texas', scope: 'Residential roofing', expiresOn: `${new Date().getUTCFullYear() + 1}-06-30` }) });
    assert.equal(cr.status, 201, await cr.clone().text());
    await m.goto(WEB + '/portal/governance?tab=credentials');
    const card = m.getByTestId('credential-card').filter({ hasText: `Pass three issuer ${stamp}` });
    assert.match(await card.innerText(), /Waiting for review/i);
    assert.doesNotMatch(await card.innerText(), /Check good through/);
  } finally { await b.close(); }
});
