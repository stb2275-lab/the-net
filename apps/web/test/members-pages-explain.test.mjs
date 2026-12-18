// RR-168 (feature self-explanation audit N-05, N-06, N-09, F-18): the Member Database says what it is for, its Message button opens a
// message to that member and View page and share opens their page; the six Members pages carry one shared line telling them apart; the
// CRM tabs lead with Your private customer list; the Community hub states how points work with the points each level needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('member pages explain themselves and the database buttons go where they say', async () => {
  const { h, cookie } = await adminSession();
  const lv = await (await fetch(API + '/v1/classroom/levels', { headers: h })).json();
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await c.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]);
    const p = await c.newPage();
    for (const path of ['/portal/members', '/portal/database', '/portal/networking', '/portal/introductions', '/portal/referrals', '/portal/network']) {
      await p.goto(WEB + path);
      assert.match(await p.getByTestId('members-line').innerText(), /^Members finds anyone\. Introductions asks for a warm connection\. Referrals sends business\./, path);
    }
    await p.goto(WEB + '/portal/database');
    assert.match(await p.locator('main, body').first().innerText(), /Find members to support this month and feature them in your posts\./);
    assert.match(await p.getByTestId('your-three').innerText(), /pick three members, open their page and share it or mention them in a post/);
    assert.equal(await p.getByRole('link', { name: 'Support', exact: true }).count(), 0);
    const view = p.getByRole('link', { name: 'View page and share' }).first();
    assert.match(await view.getAttribute('href'), /^\/m\//);
    const msg = p.getByTestId('db-message').first();
    const bizId = (await msg.getAttribute('href')).split('biz=')[1];
    await msg.click();
    await p.waitForURL(/\/portal\/messages\?biz=/);
    assert.equal(await p.locator('select[name="businessId"]').inputValue(), bizId);
    await p.goto(WEB + '/portal/crm?tab=deals');
    assert.match(await p.locator('h1 + p').innerText(), /^Your private customer list for /);
    await p.goto(WEB + '/portal/community');
    const pts = await p.getByTestId('points-line').innerText();
    assert.match(pts, /How points work\. You earn points only from real activity/);
    const l2 = lv.levels.find(l => l.level === 2);
    assert.ok(pts.includes(`level 2 at ${l2.minPoints}`), pts);
  } finally { await b.close(); }
});
