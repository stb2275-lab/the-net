// RR-93: the Share Scoreboard is on the public website, reached from the site menu, with the plain explanation of a share and the ranking;
// members still record shares in the portal, which shows the same explanation. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net' };

test('visitors open the Share Scoreboard from the menu and see the ranking with its explanation', async () => {
  const { cookie } = await adminSession();
  const api = await (await fetch(API + '/v1/spotlight/scoreboard/public', { headers: base })).json();
  const b = await chromium.launch();
  try {
    const v = await (await b.newContext()).newPage();
    await v.goto(WEB + '/');
    await v.locator('header').getByRole('link', { name: 'Scoreboard' }).first().click();
    await v.waitForURL(/\/scoreboard$/);
    assert.match(await v.getByTestId('scoreboard-explained').innerText(), /A share is when a member business posts about another member business/);
    const board = v.getByTestId('public-scoreboard');
    assert.match(await board.innerText(), /Leaders for/);
    assert.equal(await board.getByTestId('leader').count(), api.leaders.length);
    if (api.leaders.length) assert.match(await board.getByTestId('leader').first().innerText(), new RegExp(`1\\. ${api.leaders[0].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    assert.equal(await v.getByRole('link', { name: 'Record a share in the member portal' }).getAttribute('href'), '/login?next=/portal/scoreboard');

    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/scoreboard');
    assert.match(await p.getByTestId('scoreboard-explained').innerText(), /How the ranking works|starts over on the first of each month/i);
    assert.equal(await p.locator('p.small a[href="/scoreboard"]').count(), 1);
  } finally { await b.close(); }
});
