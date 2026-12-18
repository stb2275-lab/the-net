// RR-110 (S25-0609): the admin console tab Publishing calendar shows sponsor campaigns (start and end), events, spotlights and promotions
// from every business on a month grid in Central time, and moves between months. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('an administrator sees a sponsor campaign start and end on the network publishing calendar', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const headline = `Calendar ad ${Date.now().toString(36)}`;
  const made = await fetch(API + '/v1/governance/ads', { method: 'POST', headers: h, body: JSON.stringify({ sponsorName: 'Preview Studio', businessId: biz, slot: 'feed', headline,
    targetUrl: 'https://example.com/calendar', startsOn: '2032-05-04', endsOn: '2032-05-18' }) });
  assert.equal(made.status, 201, await made.clone().text());
  const id = (await made.json()).id;
  assert.ok((await fetch(API + `/v1/governance/ads/${id}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approved' }) })).status < 300);
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=calendar&month=2032-04');
    assert.equal(await p.getByTestId('calendar-month').innerText(), 'April 2032');
    await p.getByRole('link', { name: 'Next month' }).click();
    await p.waitForURL(/month=2032-05/);
    assert.equal(await p.getByTestId('calendar-month').innerText(), 'May 2032');
    const mine = p.getByTestId('calendar-item').filter({ hasText: headline });
    assert.equal(await mine.count(), 2);
    assert.match(await mine.nth(0).innerText(), /^Sponsor campaign · Approved/);
    assert.match(await mine.nth(1).innerText(), /^Sponsor campaign ends · Approved/);
    const day = (n) => p.getByRole('gridcell').filter({ has: p.locator('.cal-n', { hasText: new RegExp(`^${n}$`) }) });
    assert.match(await day(4).innerText(), new RegExp(headline));
    assert.match(await day(18).innerText(), new RegExp(headline));
    assert.equal(await mine.nth(0).locator('a').getAttribute('href'), '/portal/governance?tab=ads');
  } finally {
    await b.close();
  }
});
