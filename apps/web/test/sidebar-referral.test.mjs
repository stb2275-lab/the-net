// Sidebar order, the Skool-style leaderboard removal, and referral tracking in the CRM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const { chromium } = createRequire(import.meta.url)('playwright');

const GROUPS = ['Start here', 'My page', 'Members', 'Events and learning', 'Run my business', 'Funding and contracts', 'Association', 'My account'];

async function page(cookie, width) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width, height: 900 } });
  await ctx.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]);
  return { b, p: await ctx.newPage() };
}

test('portal sidebar shows the groups in order and nothing overlaps on desktop and phone', async () => {
  const { cookie } = await adminSession();
  for (const width of [1280, 390]) {
    const { b, p } = await page(cookie, width);
    await p.goto(WEB + '/portal');
    if (width < 900) await p.click('.side-toggle');
    const heads = await p.$$eval('.side .grp', els => els.map(e => e.textContent.trim()).filter(Boolean));
    assert.deepEqual(heads, GROUPS, `sidebar groups at ${width}px`);
    const boxes = await p.$$eval('.side a', els => els.map(e => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; }));
    for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][0] >= boxes[i - 1][1] - 1, `sidebar links overlap at ${width}px`);
    await b.close();
  }
});

test('the Skool-style leaderboard is gone from the API and the Classroom', async () => {
  const { h, cookie } = await adminSession();
  const r = await fetch(API + '/v1/classroom/leaderboard', { headers: h });
  assert.equal(r.status, 404);
  const html = await (await fetch(WEB + '/portal/classroom', { headers: { cookie } })).text();
  assert.ok(!/leaderboard/i.test(html.replace(/<script[\s\S]*?<\/script>/g, '')), 'classroom page mentions a leaderboard');
});

test('CRM referral tracking tab shows the rule, the link and the month', async () => {
  const { cookie } = await adminSession();
  const html = await (await fetch(WEB + '/portal/crm?tab=referral', { headers: { cookie } })).text();
  assert.match(html, /Referral tracking/);
  assert.match(html, /good standing/);
  assert.match(html, /join\?ref=/);
});

test('the top bar fits on one line at every desktop width and the home page has no member clips section', async () => {
  const b = await chromium.launch();
  for (const width of [1440, 1280, 1100, 1024, 961]) {
    const p = await (await b.newContext({ viewport: { width, height: 900 } })).newPage();
    await p.goto(WEB + '/media');
    const r = await p.evaluate(() => ({ right: document.querySelector('#site-nav').getBoundingClientRect().right, vw: innerWidth, h: document.querySelector('header.bar').getBoundingClientRect().height }));
    assert.ok(r.right <= r.vw, `top bar runs off the screen at ${width}px`);
    assert.ok(r.h < 80, `top bar wraps at ${width}px`);
  }
  await b.close();
  const home = await (await fetch(WEB + '/')).text();
  assert.ok(!/Heard from the members/.test(home));
  assert.match(await (await fetch(WEB + '/media')).text(), /Member Gallery/);
});
