// RR-58 (mobile app thread asks, 17 December 2026): a Follow button with follow state on the public member page, and a member's own
// event registration cancelled from the event page and from Portal, Events. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const session = async (b, cookie) => { const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); return ctx.newPage(); };

test('the member page shows follow state and the Follow button follows and unfollows', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses.find(b => ['active', 'past_due', 'grace'].includes(b.membershipStatus));
  assert.ok(biz, 'the administrator has a business in standing');
  const state = async () => (await fetch(API + `/v1/social/following?targetType=business&targetId=${biz.id}`, { headers: h })).json();
  await fetch(API + '/v1/social/follow', { method: 'POST', headers: h, body: JSON.stringify({ targetType: 'business', targetId: biz.id, follow: false }) });
  const before = await state();
  const b = await chromium.launch();
  try {
    const p = await session(b, cookie);
    await p.goto(WEB + `/m/${biz.slug}?v=${Date.now()}`);
    const box = p.getByTestId('follow-state');
    await box.getByRole('button', { name: 'Follow', exact: true }).click();
    await p.waitForURL(/ok=1/);
    assert.equal((await state()).following, true);
    assert.equal((await state()).followers, before.followers + 1);
    await p.getByTestId('follow-state').getByRole('button', { name: 'Following' }).waitFor();
    await p.getByTestId('follow-state').getByRole('button', { name: 'Following' }).click();
    await p.waitForURL(u => /ok=1/.test(String(u)));
    await p.getByTestId('follow-state').getByRole('button', { name: 'Follow', exact: true }).waitFor();
    assert.equal((await state()).following, false);
    // Signed out, the button sends the visitor to sign in.
    const anon = await (await b.newContext()).newPage();
    await anon.goto(WEB + `/m/${biz.slug}`);
    assert.match(await anon.getByTestId('follow-state').getByRole('link', { name: 'Follow' }).getAttribute('href'), /^\/login\?next=/);
  } finally { await b.close(); }
});

test('a member cancels their own registration from the event page and from Portal, Events', async () => {
  const { h, cookie } = await adminSession();
  const hostBiz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const mk = async (title) => {
    const ev = (await (await fetch(API + '/v1/events', { method: 'POST', headers: h, body: JSON.stringify({ organizerBusinessId: hostBiz, kind: 'networking', title, description: 'Cancel test.',
      startsAt: inDays(9), endsAt: inDays(9, 20), timeZone: 'America/Chicago', address: '300 Oak St, Dallas, TX', visibility: 'public', guestEligibility: 'members_only' }) })).json()).id;
    await fetch(API + `/v1/events/${ev}/publish`, { method: 'POST', headers: h });
    await fetch(API + `/v1/events/${ev}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', reason: 'Approved' }) });
    const r = await fetch(API + `/v1/events/${ev}/register`, { method: 'POST', headers: h, body: JSON.stringify({ policyAccepted: true }) });
    assert.ok(r.status < 300, await r.text());
    return ev;
  };
  const stamp = Date.now();
  const e1 = await mk(`Cancel Page ${stamp}`); const e2 = await mk(`Cancel List ${stamp}`);
  const mine = async (id) => (await (await fetch(API + `/v1/events/${id}`, { headers: h })).json()).myRegistration;
  const b = await chromium.launch();
  try {
    const p = await session(b, cookie);
    await p.goto(WEB + `/events/${e1}`);
    await p.getByTestId('my-registration').getByRole('button', { name: 'Cancel my registration' }).click();
    await p.waitForURL(/ok=1/);
    assert.equal(await mine(e1), null);
    await p.getByRole('button', { name: 'Register' }).waitFor();

    await p.goto(WEB + `/portal/events?tab=calendar&v=${stamp}`);
    const row = p.locator('.row', { hasText: `Cancel List ${stamp}` });
    await row.getByRole('button', { name: 'Cancel' }).click();
    await p.waitForURL(/ok=1/);
    assert.equal(await mine(e2), null);
  } finally {
    await b.close();
    for (const id of [e1, e2]) await fetch(API + `/v1/events/${id}/cancel`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
