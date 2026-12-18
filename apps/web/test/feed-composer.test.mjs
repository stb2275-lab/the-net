// RR-72: the feed composer writes any post type members can write without an upload, chooses who sees it, the language and a link,
// makes polls, and schedules a post for a Central time. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
/** A Central date-time-local value a number of days ahead at 9:30 AM. */
const centralAhead = (d) => { const x = new Date(Date.now() + d * 864e5); const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(x); return `${p}T09:30`; };

test('post types, audience, link, poll and schedule from the feed composer', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const mine = async (status = 'all') => (await (await fetch(API + `/v1/social/posts/mine?limit=50&status=${status}`, { headers: h })).json()).posts;
  // Earlier runs could leave scheduled test notes behind (their clean-up call sent no body and got 400); take them down first.
  for (const x of (await mine('scheduled')).filter(x => /^Scheduled note \d+$/.test(x.body))) await fetch(API + `/v1/social/posts/${x.id}`, { method: 'DELETE', headers: h, body: '{}' });
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    const c = () => p.getByTestId('composer');
    // A public success story in Spanish with a link.
    await p.goto(WEB + `/portal/feed?v=${stamp}`);
    await c().locator('textarea#body').fill(`Historia de exito ${stamp}`);
    await c().getByLabel('Post type').selectOption('success_story');
    await c().getByLabel('Who sees it').selectOption('public');
    await c().getByLabel('Language').selectOption('es');
    await c().locator('summary').click();
    await c().getByLabel('Article or video link (https)').fill('https://example.org/story');
    await c().getByRole('button', { name: 'Post', exact: true }).click();
    await p.getByText(`Historia de exito ${stamp}`).first().waitFor();
    const story = (await mine('published')).find(x => x.body === `Historia de exito ${stamp}`);
    assert.equal(story.kind, 'success_story'); assert.equal(story.visibility, 'public'); assert.equal(story.locale, 'es'); assert.equal(story.linkUrl, 'https://example.org/story'); assert.equal(story.status, 'published');
    // A poll with two choices.
    await p.goto(WEB + `/portal/feed?v=${stamp}p`);
    await c().locator('textarea#body').fill(`Best meeting day ${stamp}`);
    await c().getByLabel('Post type').selectOption('poll');
    await c().locator('summary').click();
    await c().getByLabel('Poll choice 1').fill('Tuesday'); await c().getByLabel('Poll choice 2').fill('Thursday');
    await c().getByRole('button', { name: 'Post', exact: true }).click();
    await p.locator('article', { hasText: `Best meeting day ${stamp}` }).or(p.locator('.flash.bad')).first().waitFor();
    const poll = (await mine('published')).find(x => x.body === `Best meeting day ${stamp}`);
    assert.deepEqual(poll.poll.options.map(o => o.label), ['Tuesday', 'Thursday']);
    // A poll with one choice is refused with a reason.
    await p.goto(WEB + `/portal/feed?v=${stamp}q`);
    await c().locator('textarea#body').fill(`One choice poll ${stamp}`);
    await c().getByLabel('Post type').selectOption('poll');
    await c().locator('summary').click();
    await c().getByLabel('Poll choice 1').fill('Only');
    await c().getByRole('button', { name: 'Post', exact: true }).click();
    await p.locator('.flash.bad', { hasText: 'at least two choices' }).waitFor();
    // Schedule without a time says so; with a time it is scheduled for that Central time and is not on the feed yet.
    await p.goto(WEB + `/portal/feed?v=${stamp}s`);
    await c().locator('textarea#body').fill(`Scheduled note ${stamp}`);
    await c().getByRole('button', { name: 'Schedule' }).click();
    await p.locator('.flash.bad', { hasText: 'Choose the date and time' }).waitFor();
    await c().locator('textarea#body').fill(`Scheduled note ${stamp}`);
    await c().locator('summary').click();
    await c().getByLabel('Publish at, Central time (for Schedule)').fill(centralAhead(3));
    await c().getByRole('button', { name: 'Schedule' }).click();
    await p.waitForURL(/\/portal\/feed\/manage\?status=scheduled&ok=1/);
    const sch = (await mine('scheduled')).find(x => x.body === `Scheduled note ${stamp}`);
    assert.equal(sch.status, 'scheduled');
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(sch.scheduledAt)).replace(', ', 'T');
    assert.equal(local, centralAhead(3));
    await p.getByTestId('my-post').filter({ hasText: `Scheduled note ${stamp}` }).waitFor();
    // Clean up the scheduled post so it never publishes into the shared feed.
    const del = await fetch(API + `/v1/social/posts/${sch.id}`, { method: 'DELETE', headers: h, body: '{}' });
    assert.ok(del.status < 300, await del.text());
  } finally { await b.close(); }
});
