// RR-184: member events now say To attend, contact the host. RR-164 (feature self-explanation audit E-03 to E-18, E-23, E-24): the host's event screen says where the event stands, keeps invites
// closed until it is published, names what Publish and Send invites did, lets the host edit details, and the event page shows the
// cancellation policy with a tick box before Register. Needs ADMIN_CRED (the administrator's member account registers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

test('the host screen explains each stage of a member event and the event page says to contact the host', async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Explain Host ${stamp}`; const email = `explain-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Workshops', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Event explanation website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const e = await fetch(API + '/v1/events', { method: 'POST', headers: u, body: JSON.stringify({ organizerBusinessId: ap.business.id, kind: 'workshop', title: `Explain Workshop ${stamp}`,
    description: 'Used by the event explanation test.', startsAt: inDays(6), endsAt: inDays(6, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', cancellationPolicy: 'Cancel by the day before so someone else can come.' }) });
  assert.equal(e.status, 201, await e.clone().text()); const id = (await e.json()).id;
  const b = await chromium.launch();
  try {
    const hc = await b.newContext(); await hc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await hc.newPage();
    await p.goto(WEB + '/portal/events?tab=host');
    assert.match(await p.getByTestId('who-help').innerText(), /people who want to come contact you/);
    assert.match(await p.locator('form').filter({ hasText: 'Step 1. Post your event' }).innerText(), /THE NET does not sign anyone up for a member event/);
    await p.goto(WEB + `/portal/events?id=${id}`);
    assert.match(await p.getByTestId('event-status').innerText(), /^Draft\. Only you can see this event/);
    assert.match(await p.getByTestId('invite-closed').innerText(), /Invites open once the event is published/);
    await p.getByRole('button', { name: 'Publish' }).click();
    await p.getByText('Published. Members can now see it. Next, bring in co-hosts and invite members. People who want to come contact you.').waitFor();
    assert.match(await p.getByTestId('event-status').innerText(), /^Live\./);
    const inv = p.locator('form#invite');
    await inv.locator('select[name="audience"]').selectOption('followers');
    await inv.getByRole('button', { name: 'Send invites' }).click();
    await p.getByText(/Invites sent: \d+\. Already invited or opted out: \d+\./).waitFor();
    await p.getByTestId('edit-details').locator('summary').click();
    await p.getByTestId('edit-details').locator('input[name="title"]').fill(`Explain Workshop Edited ${stamp}`);
    await p.getByTestId('edit-details').getByRole('button', { name: 'Save changes' }).click();
    await p.getByText('Changes saved. They show on the event page now.').waitFor();
    assert.equal((await (await fetch(API + `/v1/events/${id}`, { headers: u })).json()).event.title, `Explain Workshop Edited ${stamp}`);

    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const m = await mc.newPage();
    await m.goto(WEB + `/events/${id}`);
    assert.match(await m.getByTestId('contact-host').innerText(), /To attend, contact the host\./);
    assert.equal(await m.getByRole('button', { name: 'Register' }).count(), 0);
    assert.equal(await m.getByTestId('cancel-policy').count(), 0);
    await m.goto(WEB + '/events');
    assert.match(await m.locator('body').innerText(), /Every member gets a short video spot at THE NET events/);
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
