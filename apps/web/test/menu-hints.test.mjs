// RR-167 (feature self-explanation audit N-01, N-03, N-04, N-07, F-12): every portal menu entry has a one-line description, shown on hover
// on a computer (title) and under the name in the open phone menu; Business Exchange, Members and Map and Community hub use one name in
// the menu and on the page; each Business Exchange tab says what it is for. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('menu descriptions and one name per page', async () => {
  const { cookie } = await adminSession();
  const b = await chromium.launch();
  try {
    const desk = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await desk.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]);
    const p = await desk.newPage();
    await p.goto(WEB + '/portal/network?tab=quotes');
    assert.equal((await p.locator('h1').innerText()).trim(), 'Business Exchange');
    assert.equal(await p.getByTestId('tab-line').innerText(), 'Ask several members to price a job and compare.');
    const links = p.locator('#portal-nav a[href^="/portal"]');
    const n = await links.count(); assert.ok(n >= 44, `menu entries ${n}`);
    for (let i = 0; i < n; i++) assert.ok((await links.nth(i).getAttribute('title'))?.length > 5, `title on ${await links.nth(i).getAttribute('href')}`);
    assert.equal(await p.locator('#portal-nav a[href="/portal/introductions"]').getAttribute('title'), 'Ask a member to connect you with someone');
    assert.equal(await p.getByTestId('nav-hint').first().isVisible(), false);
    await p.goto(WEB + '/portal/members');
    assert.equal((await p.locator('h1').innerText()).trim(), 'Members and Map');
    await p.goto(WEB + '/portal/community');
    assert.equal((await p.locator('h1').innerText()).trim(), 'Community hub');
    assert.match(await p.locator('#portal-nav a[href="/portal/community"]').innerText(), /Community hub/);

    const phone = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
    await phone.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]);
    const m = await phone.newPage();
    await m.goto(WEB + '/portal');
    await m.locator('.side-toggle').click();
    const hint = m.locator('#portal-nav a[href="/portal/introductions"] [data-testid="nav-hint"]');
    await hint.scrollIntoViewIfNeeded();
    assert.equal(await hint.isVisible(), true);
    assert.equal(await hint.innerText(), 'Ask a member to connect you with someone');
  } finally { await b.close(); }
});
