// RR-68: the portal events calendar has day, week and month views in Central time next to the list. A published event shows on its
// Central day in each view, the day link opens the day view, and "Only events I signed up for" filters to the member's registrations. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
// 18:00 UTC is noon Central in December and every other month, so the Central day equals the UTC date.
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

test('day, week and month views show an event on its Central day', async () => {
  const { h, cookie } = await adminSession();
  const hostBiz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const title = `Calendar view test ${stamp}`; const other = `Calendar other test ${stamp}`;
  const make = async (t, d) => {
    const ev = (await (await fetch(API + '/v1/events', { method: 'POST', headers: h, body: JSON.stringify({ organizerBusinessId: hostBiz, kind: 'networking', title: t, description: 'Calendar view test.',
      startsAt: inDays(d), endsAt: inDays(d, 20), timeZone: 'America/Chicago', address: '300 Oak St, Dallas, TX', visibility: 'public', guestEligibility: 'members_only' }) })).json()).id;
    await fetch(API + `/v1/events/${ev}/publish`, { method: 'POST', headers: h });
    await fetch(API + `/v1/events/${ev}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', reason: 'Approved' }) });
    return ev;
  };
  const ev = await make(title, 10); const ev2 = await make(other, 10);
  const r = await fetch(API + `/v1/events/${ev}/register`, { method: 'POST', headers: h, body: JSON.stringify({ policyAccepted: true }) });
  assert.ok(r.status < 300, await r.text());
  const day = inDays(10).slice(0, 10);
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + `/portal/events?tab=calendar&view=month&date=${day}`);
    const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z'));
    assert.equal(await p.getByTestId('calendar-title').innerText(), monthName);
    const cell = p.locator(`.cal-d[data-day="${day}"]`);
    const link = cell.getByRole('link', { name: new RegExp(title) });
    assert.match(await link.innerText(), /12:00 PM/);
    assert.equal(await link.getAttribute('href'), `/events/${ev}`);
    await cell.locator('.cal-n').click();
    await p.waitForURL(/view=day/);
    assert.match(await p.locator(`article[data-day="${day}"]`).innerText(), new RegExp(title));
    await p.goto(WEB + `/portal/events?tab=calendar&view=week&date=${day}`);
    assert.match(await p.locator(`article[data-day="${day}"]`).innerText(), new RegExp(other));
    await p.getByRole('link', { name: 'Only events I signed up for' }).click();
    await p.waitForURL(/mine=yes/);
    const mine = await p.locator(`article[data-day="${day}"]`).innerText();
    assert.match(mine, new RegExp(title)); assert.doesNotMatch(mine, new RegExp(other));
    await p.getByRole('link', { name: 'Next week' }).click();
    await p.waitForURL(new RegExp(`date=${new Date(Date.parse(day) + 864e5 * (7 - new Date(day + 'T00:00:00Z').getUTCDay())).toISOString().slice(0, 10)}`));
    await p.goto(WEB + '/portal/events?tab=calendar');
    assert.equal(await p.locator('nav[aria-label="Calendar view"] [aria-current="true"]').innerText(), 'List');
  } finally {
    await b.close();
    for (const id of [ev, ev2]) await fetch(API + `/v1/events/${id}/cancel`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Calendar view test finished' }) });
  }
});
