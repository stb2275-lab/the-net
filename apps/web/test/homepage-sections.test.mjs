// RR-102 (PROMPT 23 S25-0802, PROMPT 18 S25-0604): an administrator hides, reorders and renames homepage sections from the admin portal and
// the homepage follows. Needs ADMIN_CRED. Restores the standard homepage at the end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const KEYS = ['tally', 'spotlight', 'members', 'find', 'products', 'posts', 'stories', 'communities', 'events', 'how', 'features', 'join'];

test('an administrator hides, reorders and renames homepage sections and the homepage follows', async () => {
  const { h, cookie } = await adminSession();
  const standard = Object.fromEntries(KEYS.flatMap((k, i) => [[`show_${k}`, true], [`pos_${k}`, i + 1]]));
  assert.equal((await fetch(API + '/v1/site/homepage', { method: 'PUT', headers: h, body: JSON.stringify(standard) })).status, 200);
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=homepage');
    // Hides Inside the network, which no other web test reads: web test files run at the same time, and how-it-works.test.mjs reads How it works.
    await p.getByTestId('homepage-section-features').getByLabel('Show Inside the network').uncheck();
    await p.getByTestId('homepage-section-events').getByLabel('Order for Upcoming events').fill('2');
    await p.getByTestId('homepage-section-events').getByLabel('Heading for Upcoming events').fill('Coming up at THE NET');
    await p.getByRole('button', { name: 'Save homepage sections' }).click();
    await p.waitForURL(/ok=1/);
    assert.equal(await p.getByTestId('homepage-section-features').getByLabel('Show Inside the network').isChecked(), false);

    const v = await (await b.newContext()).newPage();
    await v.goto(WEB + '/');
    const html = await v.content();
    assert.ok(html.includes('Coming up at THE NET'));
    assert.ok(!html.includes('Everything a member uses, in one place'));
    assert.ok(html.includes('Membership, by design'));
    assert.ok(html.indexOf('Coming up at THE NET') < html.indexOf('Our members'), 'events now come before the member directory');
    assert.ok(html.indexOf('revenue-tally') < html.indexOf('Coming up at THE NET'), 'the revenue total stays first');
  } finally {
    await b.close();
    await fetch(API + '/v1/site/homepage', { method: 'PUT', headers: h, body: JSON.stringify(standard) });
  }
});
