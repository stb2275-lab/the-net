// RR-54 objectionable content filter, in the browser: a feed post with a block term is refused with the reason shown, and one with a review term
// is held with a waiting-for-review notice and stays out of the feed. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('the feed refuses a block term and holds a review term for moderators', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now(); const BLOCK = `zqwebblock${stamp}`; const REVIEW = `zqwebreview${stamp}`;
  for (const [term, action] of [[BLOCK, 'block'], [REVIEW, 'review']]) {
    const r = await fetch(API + '/v1/listings/moderation/prohibited-terms', { method: 'POST', headers: h, body: JSON.stringify({ term, category: 'web test', action }) });
    assert.equal(r.status, 200, await r.text());
  }
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/feed');
    await p.locator('textarea[name="body"]').fill(`Refused ${BLOCK} words`);
    await p.getByRole('button', { name: 'Post', exact: true }).click();
    await p.waitForURL(/err=/);
    assert.match(await p.locator('.flash.bad').innerText(), /not allowed on THE NET/);
    await p.goto(WEB + '/portal/feed?v=' + stamp);
    await p.locator('textarea[name="body"]').fill(`Held ${REVIEW} words`);
    await p.getByRole('button', { name: 'Post', exact: true }).click();
    await p.waitForURL(/held=1/);
    assert.match(await p.locator('.flash.ok').innerText(), /waiting for review/);
    const html = await p.content();
    assert.ok(!html.includes(`Held ${REVIEW} words`), 'the held post is not in the feed');
    assert.ok(!html.includes(`Refused ${BLOCK} words`), 'the refused post was not saved');
    const queue = await (await fetch(API + '/v1/moderation/queue', { headers: h })).json();
    const feed = await (await fetch(API + '/v1/social/feed?limit=50', { headers: h })).json();
    assert.ok(!feed.posts.some(x => String(x.body).includes(REVIEW)));
    assert.ok(queue.items.some(i => i.targetType === 'post'), 'the moderator queue has the held post');
  } finally {
    await b.close();
    for (const term of [BLOCK, REVIEW]) await fetch(API + '/v1/listings/moderation/prohibited-terms', { method: 'DELETE', headers: h, body: JSON.stringify({ term }) });
  }
});
