// RR-178 design pass (19 December 2026): on a 390-pixel phone no public page runs wider than the screen (the long "apply for membership"
// buttons on Scoreboard and Sponsors did), the public events lists leave canceled events out, and the home revenue band reads as a line,
// not the bare word Counting, before three members have reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('public pages fit a phone screen', async () => {
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })).newPage();
    for (const path of ['/', '/join', '/members', '/events', '/social', '/sponsors', '/scoreboard', '/spotlight', '/about']) {
      await p.goto(WEB + path, { waitUntil: 'networkidle' });
      const wide = await p.evaluate(() => [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > window.innerWidth + 2).map(e => e.tagName + '.' + e.className).slice(0, 3));
      assert.deepEqual(wide, [], `${path} runs wider than the phone screen`);
    }
  } finally { await b.close(); }
});

test('public events lists leave canceled events out', async () => {
  const ev = (await (await fetch(API + '/v1/events?limit=50', { headers: { 'x-thenet-association': 'the-net' } })).json()).events;
  const canceled = ev.filter(e => e.status === 'canceled');
  const html = await (await fetch(WEB + '/events')).text();
  for (const e of canceled) assert.ok(!html.includes(`/events/${e.id}"`), `canceled event ${e.id} is listed on /events`);
  const home = await (await fetch(WEB + '/')).text();
  for (const e of canceled) assert.ok(!home.includes(`/events/${e.id}"`), `canceled event ${e.id} is listed on the home page`);
  assert.ok(!/>Counting</.test(home));
  assert.match(home, /class="tally-figure( tally-wait)?"/);
});
