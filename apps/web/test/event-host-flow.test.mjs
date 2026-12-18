// RR-162: a member hosts a members-only workshop and works on it with a partner business, start to finish on the website. The host sees
// the five-step guide plus the partner step; the partner reads what accepting means, accepts and takes a social link; a member opens that
// link, sees who shared it, agrees to follow-up from both, and registers; the host checks the member in from the door list and finds them
// in the follow-up list; the partner's CRM gets the lead. Needs ADMIN_CRED and the development database (DEV_OWNER_DB) for the CRM check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

async function member(h, ind, name, stamp) {
  const email = `host-flow-${name.toLowerCase().replace(/\W+/g, '-')}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Workshops', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Event host flow website test' }) })).status < 300);
  const login = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(login.status, 200, await login.clone().text());
  const tok = (await login.json()).token;
  return { biz: ap.business.id, tok, u: { ...base, authorization: `Bearer ${tok}` } };
}

test('a member hosts a workshop with a partner business, from invite to follow-up', async () => {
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
    for (const s of ['Create.', 'Publish.', 'Invite.', 'Partner with other members.', 'Check in.', 'Follow up.']) assert.ok(how.includes(s), s);
    const e = await fetch(API + '/v1/events', { method: 'POST', headers: host.u, body: JSON.stringify({ organizerBusinessId: host.biz, kind: 'workshop', title,
      description: 'A members workshop used by the host flow test.', startsAt: inDays(5), endsAt: inDays(5, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX',
      guestEligibility: 'members_only', visibility: 'members' }) });
    assert.equal(e.status, 201, await e.clone().text()); const id = (await e.json()).id;
    assert.ok((await fetch(API + `/v1/events/${id}/publish`, { method: 'POST', headers: host.u, body: '{}' })).status < 300);

    // The host invites the partner business from the partner panel on the event screen.
    await hp.goto(WEB + `/portal/events?id=${id}`);
    assert.equal(await hp.getByTestId('step-partner-with').getAttribute('data-done'), 'no');
    await hp.getByTestId('partner-search').locator('input[name="pq"]').fill(`Flow Partner ${stamp}`);
    await hp.getByTestId('partner-search').getByRole('button', { name: 'Find' }).click(); await hp.waitForURL(/pq=/);
    const panel = hp.getByTestId('website-partners');
    assert.match(await panel.innerText(), /Partner businesses/);
    await panel.locator('select[name="businessId"]').selectOption(partner.biz);
    await panel.getByRole('button', { name: 'Invite partner' }).click();
    await panel.getByText(`Flow Partner ${stamp}`, { exact: false }).first().waitFor();

    // The partner reads what accepting means, accepts, and takes a social link (no website channels on a members event).
    const pp = await as(partner.tok);
    await pp.goto(WEB + '/portal/events?tab=partner');
    const card = pp.locator('[data-testid^="partner-"]').filter({ hasText: title });
    assert.match(await card.getByTestId('partner-explain').innerText(), /own links to share/);
    await card.getByRole('button', { name: 'Accept and partner' }).click();
    await pp.locator('[data-testid^="partner-"]').filter({ hasText: title }).getByRole('button', { name: 'Get Social link' }).waitFor();
    const card2 = pp.locator('[data-testid^="partner-"]').filter({ hasText: title });
    assert.equal(await card2.getByRole('button', { name: 'Get Embed link' }).count(), 0);
    await card2.getByRole('button', { name: 'Get Social link' }).click(); await pp.waitForLoadState('networkidle');
    let token;
    for (let i = 0; i < 40 && !token; i++) {
      const mine = (await (await fetch(API + `/v1/event-partners/mine?businessId=${partner.biz}`, { headers: partner.u })).json()).partners.find(p => p.eventId === id);
      token = mine?.links.find(l => l.channel === 'social')?.token; if (!token) await new Promise(r => setTimeout(r, 250));
    }
    assert.ok(token, 'the partner has a social link');

    // A member opens the partner's link, sees who shared it, agrees to both follow-ups and registers.
    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const mp = await mc.newPage();
    await mp.goto(WEB + `/events/${id}?ref=${token}`);
    assert.match(await mp.getByTestId('shared-by').innerText(), new RegExp(`Shared with you by Flow Partner ${stamp}`));
    await mp.locator('input[name="followupConsent:b"]').check(); await mp.locator('input[name="partnerFollowupConsent:b"]').check();
    await mp.getByRole('button', { name: 'Register' }).click();
    await mp.getByTestId('my-registration').waitFor();

    // The host checks the member in at the door and finds them in the follow-up list with a CRM link.
    await hp.goto(WEB + `/portal/events?id=${id}`);
    assert.equal(await hp.getByTestId('step-partner-with').getAttribute('data-done'), 'yes');
    assert.match(await hp.getByTestId('step-partner-with').innerText(), /1 registered through partner links/);
    const row = hp.getByTestId('door-row').first();
    await row.getByRole('button', { name: 'Check in' }).click();
    await hp.getByTestId('follow-up-row').first().waitFor();
    assert.equal(await hp.getByTestId('step-check-in').getAttribute('data-done'), 'yes');
    assert.equal(await hp.getByTestId('follow-up-row').count(), 1);
    assert.equal(await hp.getByTestId('follow-up-row').getByRole('link', { name: 'Open in my CRM' }).count(), 1);

    // The partner's CRM holds the lead the partner link brought in.
    const db = new Client({ connectionString: DB }); await db.connect();
    try {
      const n = (await db.query(`select count(*)::int n from crm_activities where business_id = $1 and body like $2`, [partner.biz, `Registered through your link for ${title}, hosted by Flow Host ${stamp}%`])).rows[0].n;
      assert.equal(n, 1);
    } finally { await db.end(); }
  } finally {
    await b.close();
    for (const x of [host, partner]) await fetch(API + `/v1/admin/membership/complimentary/${x.biz}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
