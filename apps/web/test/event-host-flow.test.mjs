// RR-184 (Steven, Dec 19): a member event is for collaboration. A member posts a workshop, brings another member business in as a co-host and
// invites members. The event page names the co-host and says To attend, contact the host, with the host's contact details. Nobody can
// register, and the host screen has no door list, follow-up or after-event tools. Replaces the RR-162 member sign-up flow.
// Needs ADMIN_CRED (the administrator approves the two test businesses).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

async function member(h, ind, name, stamp) {
  const email = `host-flow-${name.toLowerCase().replace(/\W+/g, '-')}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Workshops', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Event host flow website test' }) })).status < 300);
  const login = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(login.status, 200, await login.clone().text());
  const tok = (await login.json()).token;
  return { biz: ap.business.id, tok, u: { ...base, authorization: `Bearer ${tok}` } };
}

test('a member posts a workshop with a co-host; people contact the host to attend', async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now();
  const host = await member(h, ind, `Flow Host ${stamp}`, stamp); const partner = await member(h, ind, `Flow Partner ${stamp}`, stamp);
  const title = `Flow Workshop ${stamp}`;
  const b = await chromium.launch();
  try {
    const as = async (tok) => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); return c.newPage(); };
    const hp = await as(host.tok);
    await hp.goto(WEB + '/portal/events?tab=host');
    const how = await hp.getByTestId('how-hosting').innerText();
    for (const s of ['Post it.', 'Partner with members.', 'Invite members.', 'Share it.', 'People contact you.']) assert.ok(how.includes(s), s);
    assert.match(how, /each other's stages/);
    assert.equal(await hp.locator('input[name="capacity:n"]').count(), 0);
    assert.equal(await hp.locator('select[name="networkEvent:b"]').count(), 0);
    assert.ok((await fetch(API + '/v1/cards/mine', { method: 'PUT', headers: host.u, body: JSON.stringify({ businessId: host.biz, personName: 'Flow Host', phone: '214-555-0188', phoneLevel: 'members' }) })).status < 300);
    const e = await fetch(API + '/v1/events', { method: 'POST', headers: host.u, body: JSON.stringify({ organizerBusinessId: host.biz, kind: 'workshop', title,
      description: 'A members workshop used by the co-host flow test.', startsAt: inDays(5), endsAt: inDays(5, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', visibility: 'members' }) });
    assert.equal(e.status, 201, await e.clone().text()); const ej = await e.json(); const id = ej.id;
    assert.equal(ej.networkEvent, false);
    assert.ok((await fetch(API + `/v1/events/${id}/publish`, { method: 'POST', headers: host.u, body: '{}' })).status < 300);

    // The host invites a co-host from the co-host panel on the event screen.
    await hp.goto(WEB + `/portal/events?id=${id}`);
    assert.equal(await hp.getByTestId('mstep-partner-with-members').getAttribute('data-done'), 'no');
    for (const t of ['door-list', 'follow-up', 'after-event', 'host-steps']) assert.equal(await hp.getByTestId(t).count(), 0, t);
    await hp.getByTestId('partner-search').locator('input[name="pq"]').fill(`Flow Partner ${stamp}`);
    await hp.getByTestId('partner-search').getByRole('button', { name: 'Find' }).click(); await hp.waitForURL(/pq=/);
    const panel = hp.getByTestId('website-partners');
    assert.match(await panel.innerText(), /Co-hosts/);
    assert.match(await panel.getByTestId('cohost-explain').innerText(), /contact you/);
    await panel.locator('select[name="businessId"]').selectOption(partner.biz);
    await panel.getByRole('button', { name: 'Invite co-host' }).click();
    await panel.getByText(`Flow Partner ${stamp}`, { exact: false }).first().waitFor();

    // The co-host reads what accepting means and accepts.
    const pp = await as(partner.tok);
    await pp.goto(WEB + '/portal/events?tab=partner');
    const card = pp.locator('[data-testid^="partner-"]').filter({ hasText: title });
    assert.match(await card.getByTestId('partner-explain').innerText(), /co-host this member event/);
    await card.getByRole('button', { name: 'Accept and co-host' }).click();
    await pp.locator('[data-testid^="partner-"]').filter({ hasText: title }).getByRole('button', { name: 'Get Social link' }).waitFor();

    await hp.goto(WEB + `/portal/events?id=${id}`);
    assert.equal(await hp.getByTestId('mstep-partner-with-members').getAttribute('data-done'), 'yes');

    // A member opens the event page: co-host named, contact the host, no Register button.
    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const mp = await mc.newPage();
    await mp.goto(WEB + `/events/${id}`);
    assert.match(await mp.getByTestId('cohosts').innerText(), new RegExp(`Flow Partner ${stamp}`, 'i'));
    const ch = mp.getByTestId('contact-host');
    assert.match(await ch.innerText(), /To attend, contact the host\./);
    assert.match(await mp.getByTestId('host-contact').innerText(), /214-555-0188/);
    assert.equal(await mp.getByRole('button', { name: 'Register' }).count(), 0);
    assert.match(await mp.getByTestId('message-host').getAttribute('href'), /^\/m\/.+#ask$/);
    const reg = await fetch(API + `/v1/events/${id}/register`, { method: 'POST', headers: partner.u, body: JSON.stringify({ policyAccepted: true }) });
    assert.equal(reg.status, 400); assert.match(await reg.text(), /contact_host/);
  } finally {
    await b.close();
    for (const x of [host, partner]) await fetch(API + `/v1/admin/membership/complimentary/${x.biz}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
