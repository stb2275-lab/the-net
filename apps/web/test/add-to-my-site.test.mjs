// E-09 Add to My Site in the browser (MBP 11 acceptance): one approved workshop on the group calendar and two partner websites. A guest using
// both partners' links holds one seat. A date change reaches both embeds. Cancellation leaves a visible notice on the event page and the embeds.
// Needs ADMIN_CRED (the preview member hosts and approves; two test businesses are partners).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now() + Math.floor(Math.random() * 1000); const name = `${label} ${stamp}`; const email = `site-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Add to My Site test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Add to My Site website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}

test('a public workshop placed on two partner sites keeps one registration list, follows date changes and shows its cancellation', async () => {
  const { h, cookie } = await adminSession();
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const hostBiz = me.businesses[0].id;
  const pa = await memberBusiness(h, 'Site Partner Alpha'); const pb = await memberBusiness(h, 'Site Partner Beta');
  const title = `Pricing Workshop ${Date.now()}`;
  const ev = (await (await fetch(API + '/v1/events', { method: 'POST', headers: h, body: JSON.stringify({ organizerBusinessId: hostBiz, kind: 'workshop', title, description: 'Set prices that hold.',
    startsAt: inDays(12), endsAt: inDays(12, 20), timeZone: 'America/Chicago', address: '200 Elm St, Dallas, TX', capacity: 5, visibility: 'public', guestEligibility: 'public' }) })).json()).id;
  await fetch(API + `/v1/events/${ev}/publish`, { method: 'POST', headers: h });
  await fetch(API + `/v1/events/${ev}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', reason: 'Approved workshop' }) });
  const ends = [];
  const b = await chromium.launch();
  try {
    const hc = await b.newContext(); await hc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const hp = await hc.newPage();
    // The workshop is on the group calendar: found by title in the public event list (not by its place in the first 50, which
    // canceled test events from earlier runs can fill), and its public page opens.
    const listed = (await (await fetch(API + `/v1/events?q=${encodeURIComponent(title)}`, { headers: { 'x-thenet-association': 'the-net' } })).json()).events;
    assert.ok(listed.some(e => e.id === ev), 'event is in the public event list');
    await hp.goto(WEB + `/events/${ev}`);
    await hp.getByText(title).first().waitFor();

    // The host invites both partners. The invitation goes through the API because the partner picker lists the first 50 businesses.
    for (const p of [pa, pb]) assert.equal((await fetch(API + `/v1/event-partners/events/${ev}`, { method: 'POST', headers: h, body: JSON.stringify({ businessId: p.businessId }) })).status, 201);
    await hp.goto(WEB + `/portal/events?id=${ev}`);
    const wp = hp.getByTestId('website-partners');
    await wp.getByText(pa.name).waitFor(); await wp.getByText(pb.name).waitFor();

    // Each partner approves on its own screen and takes an embed link; partner Alpha lists its website.
    const tokens = {};
    for (const [p, origin] of [[pa, 'https://alpha.example.com'], [pb, null]]) {
      const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: p.token, url: WEB }]); const pg = await c.newPage();
      await pg.goto(WEB + '/portal/events?tab=partner');
      const card = pg.locator(`.panel:has(h2:text("${title}"))`);
      await card.getByRole('button', { name: 'Accept and partner' }).click();
      await pg.waitForURL(/ok=1/);
      if (origin) {
        await card.locator('textarea[name="origins:a"]').fill(origin + '/');
        await card.getByRole('button', { name: 'Save websites' }).click();
        await pg.waitForURL(/ok=1/);
      }
      await pg.goto(WEB + '/portal/events?tab=partner&check=embed');
      await card.getByRole('button', { name: 'Get Embed link' }).click();
      await pg.waitForURL(/ok=1/);
      await pg.goto(WEB + '/portal/events?tab=partner&check=code');
      const code = await card.locator('textarea[name="embedcode"]').inputValue();
      const m = code.match(/\/embed\/([A-Za-z0-9_-]{16})"/); assert.ok(m, code);
      tokens[p.name] = m[1];
      if (origin) assert.equal(await card.locator('textarea[name="origins:a"]').inputValue(), origin);
      await c.close();
    }
    const ta = tokens[pa.name], tb = tokens[pb.name];
    assert.notEqual(ta, tb);

    // Only the listed origin may frame partner Alpha's embed; partner Beta listed none.
    const ha = await fetch(WEB + `/embed/${ta}`); const hb = await fetch(WEB + `/embed/${tb}`);
    assert.match(ha.headers.get('content-security-policy'), /frame-ancestors https:\/\/alpha\.example\.com;/);
    assert.match(hb.headers.get('content-security-policy'), /frame-ancestors 'none';/);
    const ahtml = await ha.text();
    assert.ok(ahtml.includes(title) && ahtml.includes('shared by Site Partner Alpha'));
    assert.ok(!/virtual|guest_email|@example\.org/.test(ahtml), 'embed shows public fields only');

    // A guest registers in partner Alpha's embed, then follows partner Beta's referral link and registers again with the same email.
    const gc = await b.newContext(); const g = await gc.newPage();
    const email = `robin-${Date.now()}@example.org`;
    await g.goto(WEB + `/embed/${ta}`);
    await g.getByLabel('Name').fill('Robin Guest'); await g.getByLabel('Email').fill(email);
    await g.getByRole('button', { name: 'Register' }).click();
    await g.getByText('You are registered.').waitFor();
    await g.goto(WEB + `/r/${tb}`);
    await g.waitForURL(new RegExp(`/events/${ev}\\?ref=${tb}`));
    await g.getByLabel('Name').fill('Robin Guest'); await g.getByLabel('Email').fill(email.toUpperCase());
    await g.getByRole('button', { name: 'Register' }).click();
    await g.waitForURL(/ok=1/);
    const att = (await (await fetch(API + `/v1/events/${ev}/attendees`, { headers: h })).json()).attendees.filter(a => a.status !== 'canceled');
    assert.equal(att.length, 1, 'one seat for the guest who used both links');
    await hp.goto(WEB + `/portal/events?id=${ev}&check=counts`);
    await wp.getByText(/Embed: 1 clicks?, 0 registered/).waitFor();
    await wp.getByText(/Embed: 0 clicks, 1 registered/).waitFor();

    // A date change reaches both embeds.
    const newStart = inDays(15);
    assert.equal((await fetch(API + `/v1/events/${ev}`, { method: 'PATCH', headers: h, body: JSON.stringify({ startsAt: newStart, endsAt: inDays(15, 20) }) })).status, 200);
    const day = new Date(newStart).toLocaleDateString('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    for (const tok of [ta, tb]) { await g.goto(WEB + `/embed/${tok}?v=${Date.now()}`); await g.getByText(day).waitFor(); }

    // The host cancels in the portal; the event page and both embeds show the notice.
    await hp.goto(WEB + `/portal/events?id=${ev}&check=cancel`);
    const cancel = hp.locator('form:has(h2:text("Cancel this event"))');
    await cancel.locator('input[name="reason"]').fill('Venue flooded; we will reschedule.');
    await cancel.getByRole('button', { name: 'Cancel event' }).click();
    await hp.waitForURL(/ok=1/);
    await g.goto(WEB + `/events/${ev}`);
    assert.match(await g.getByTestId('canceled-notice').innerText(), /This event was canceled\. Venue flooded; we will reschedule\./);
    for (const tok of [ta, tb]) { await g.goto(WEB + `/embed/${tok}?c=${Date.now()}`); await g.getByText('This event was canceled.').waitFor(); assert.equal(await g.getByRole('button', { name: 'Register' }).count(), 0); }
    ends.push(pa.businessId, pb.businessId);
  } finally {
    await b.close();
    for (const id of [pa.businessId, pb.businessId]) await fetch(API + `/v1/admin/membership/complimentary/${id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
