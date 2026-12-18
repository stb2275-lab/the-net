// RR-133 (S25-0634; matching the member app's Bid deadlines alert rule): on Settings, Notifications the member sets their own bid deadline
// rule (on by default, 3 days before the due date, 0 to 60). Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('bid deadline rule on Settings, Notifications', async () => {
  const { h, cookie } = await adminSession();
  const before = await (await fetch(API + '/v1/notifications/bid-deadlines', { headers: h })).json();
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/settings?tab=notifications');
    const f = () => p.getByTestId('bid-deadline-rule');
    await f().getByLabel('Days before the due date (0 to 60)').fill('7');
    await f().getByLabel('Tell me about bid deadlines').check();
    await f().getByRole('button', { name: /Save bid deadline notices/i }).click(); await p.waitForURL(/ok=/);
    await p.goto(WEB + '/portal/settings?tab=notifications');
    assert.match(await p.getByTestId('bid-deadline-summary').innerText(), /^On\. You get a notice 7 days before the due date of each government bid your business is watching or preparing\./);
    assert.deepEqual(await (await fetch(API + '/v1/notifications/bid-deadlines', { headers: h })).json(), { enabled: true, daysBefore: 7 });
    await f().getByLabel('Tell me about bid deadlines').uncheck();
    await f().getByRole('button', { name: /Save bid deadline notices/i }).click(); await p.waitForURL(/ok=/);
    await p.goto(WEB + '/portal/settings?tab=notifications');
    assert.match(await p.getByTestId('bid-deadline-summary').innerText(), /^Off\. You get no bid deadline notices\./);
  } finally {
    await b.close();
    await fetch(API + '/v1/notifications/bid-deadlines', { method: 'PUT', headers: h, body: JSON.stringify(before) });
  }
});
