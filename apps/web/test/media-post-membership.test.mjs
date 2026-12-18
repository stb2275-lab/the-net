// RR-121 (S25-0482, S25-0483, S25-0484, S25-0499; matching member app R-123): a guest scrolling the public feed counts one impression for a
// post they saw, and My Numbers shows Story video views, Video completion rate, Post impressions and Membership activity with their records.
// Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('post impressions from the public feed and the new My Numbers figures', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0];
  const stamp = Date.now(); const body = `Impression check ${stamp}`;
  const r = await fetch(API + '/v1/social/posts', { method: 'POST', headers: h, body: JSON.stringify({ kind: 'text', body, visibility: 'public', businessId: biz.id, action: 'publish' }) });
  assert.ok(r.status < 300, await r.clone().text());
  const postId = (await r.json()).id ?? (await (await fetch(API + `/v1/social/feed?limit=5&q=${encodeURIComponent(body)}`)).json()).posts?.[0]?.id;
  const records = async () => (await (await fetch(API + `/v1/revenue-reports/metrics/records?businessId=${biz.id}&period=today&metric=post_impressions`, { headers: h })).json()).rows;
  const seen = async () => (await records()).find(x => x[1] === body)?.[2] ?? 0;
  const b = await chromium.launch();
  try {
    const guest = await (await b.newContext({ userAgent: `Mozilla/5.0 (X11; Linux x86_64) Chrome/131 Guest-${stamp}` })).newPage();
    await guest.goto(WEB + `/feed?q=${encodeURIComponent(body)}`);
    await guest.locator(`[data-post-impression="${postId}"]`).waitFor();
    let n = 0;
    for (let i = 0; i < 40 && n < 1; i++) { await new Promise(res => setTimeout(res, 250)); n = await seen(); }
    assert.equal(n, 1);
    await guest.reload(); await new Promise(res => setTimeout(res, 2500));
    assert.equal(await seen(), 1, 'the same guest on the same day counts once');

    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + `/portal/feed`);
    await new Promise(res => setTimeout(res, 2500));
    assert.equal(await seen(), 1, 'the business\'s own people are not counted');

    await p.goto(WEB + '/portal/numbers?period=today#metrics');
    const act = p.getByTestId('activity-metrics'); await act.waitFor();
    const row = k => act.locator(`[data-testid="metric"][data-key="${k}"]`);
    for (const k of ['story_video_views', 'video_completion', 'post_impressions', 'membership_activity']) assert.equal(await row(k).count(), 1, k);
    assert.match(await row('post_impressions').innerText(), /Post impressions[\s\S]*outside social media sites are not included/);
    assert.ok(Number(await row('post_impressions').getByTestId('metric-value').innerText()) >= 1);
    assert.match(await row('membership_activity').innerText(), /Membership activity[\s\S]*\d+ posts? published/);
    assert.match(await row('video_completion').innerText(), /Video completion rate/);
    await row('post_impressions').getByRole('link', { name: 'See the records' }).click();
    await p.waitForURL(/metric=post_impressions/);
    await p.getByText(body).first().waitFor();
    await p.goto(WEB + '/portal/numbers?period=today&metric=membership_activity#metric-records');
    await p.getByText(body).first().waitFor();
    assert.match(await p.locator('body').innerText(), /Post published/);
  } finally {
    await b.close();
    if (postId) await fetch(API + `/v1/social/posts/${postId}`, { method: 'DELETE', headers: h, body: '{}' });
  }
});
