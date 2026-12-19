// RR-197, sponsor plan Section 9 item 6 (Steven, 19 December 2026 03:30 UTC): the office records an underwriting term on a sponsor's
// record, the Incubator page names the sponsor while it runs, the office sees the report so far, and withdrawing takes the name off.
// Needs ADMIN_CRED (the administrator owns an active business, used here as the sponsor).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

test('an underwriting term shows on the program page and in the office record', async () => {
  const { h, cookie } = await adminSession();
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const biz = me.businesses[0];
  const mine = await (await fetch(API + '/v1/spotlight/sponsors/underwritings', { headers: h })).json();
  for (const u of mine.underwritings.filter(u => u.status === 'active' && u.program === 'incubator'))
    await fetch(API + `/v1/spotlight/sponsors/underwritings/${u.id}/withdraw`, { method: 'POST', headers: h, body: '{}' });
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]);
    const p = await c.newPage();
    await p.goto(WEB + `/portal/sponsors?view=office&rel=${biz.id}`);
    const panel = p.getByTestId('uw-office');
    await panel.locator('select[name=program]').selectOption('incubator');
    await panel.locator('input[name=startsOn]').fill(day(-1));
    await panel.locator('input[name=endsOn]').fill(day(60));
    await Promise.all([p.waitForURL(/okm=underwritingSaved/), panel.getByRole('button', { name: 'Record term' }).click()]);
    assert.match(await p.locator('body').innerText(), /Term recorded/);
    const term = p.getByTestId('uw-office').getByTestId('uw-term').first();
    assert.match(await term.innerText(), /Incubator/);
    assert.match(await term.getByTestId('uw-report').innerText(), /Entrepreneurs enrolled: \d+/);

    const v = await (await b.newContext()).newPage();
    await v.goto(WEB + '/incubator');
    assert.match(await v.getByTestId('program-underwriter').innerText(), new RegExp(`The Incubator is underwritten by ${biz.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} through`));

    await Promise.all([p.waitForURL(/okm=underwritingWithdrawn/), p.getByTestId('uw-office').getByTestId('uw-term').first().getByRole('button', { name: 'Withdraw' }).click()]);
    assert.match(await p.locator('body').innerText(), /Term withdrawn/);
    await v.goto(WEB + '/incubator');
    assert.equal(await v.getByTestId('program-underwriter').count(), 0);
  } finally { await b.close(); }
});
