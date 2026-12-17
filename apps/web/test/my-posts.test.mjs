// RR-70: My posts (/portal/feed/manage) lists a member's own posts by status; a draft saved from the feed can be edited and published;
// a published post can be edited and removed. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('drafts, edits, publishing and removal on My posts', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/feed?v=${stamp}`);
    await p.locator('textarea#body').fill(`My posts draft ${stamp}`);
    await p.getByRole('button', { name: 'Save as draft' }).click();
    await p.waitForURL(/\/portal\/feed\/manage\?status=draft&ok=1/);
    const draft = p.getByTestId('my-post').filter({ hasText: `My posts draft ${stamp}` });
    assert.equal(await draft.getAttribute('data-status'), 'draft');
    // Not on the feed while it is a draft.
    const feed = await (await fetch(API + '/v1/social/feed?limit=50', { headers: h })).json();
    assert.ok(!feed.posts.some(x => x.body === `My posts draft ${stamp}`));
    await draft.getByRole('link', { name: 'Edit' }).click();
    await p.waitForURL(/edit=/);
    await p.locator('textarea[name="body"]').fill(`My posts draft ${stamp} edited`);
    await p.getByRole('button', { name: 'Save changes' }).click();
    await p.waitForURL(/status=draft&ok=1/);
    const edited = p.getByTestId('my-post').filter({ hasText: `My posts draft ${stamp} edited` });
    await edited.getByRole('button', { name: 'Publish now' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(WEB + `/portal/feed/manage?status=published&v=${stamp}`);
    const pub = p.getByTestId('my-post').filter({ hasText: `My posts draft ${stamp} edited` });
    assert.equal(await pub.getAttribute('data-status'), 'published');
    const id = (await pub.getByRole('link', { name: 'View post' }).getAttribute('href')).split('/').pop();
    // Editing a published post marks it edited (photos and mentions are kept: API test my-posts.test.ts).
    await pub.getByRole('link', { name: 'Edit' }).click();
    await p.locator('textarea[name="body"]').fill(`My posts final ${stamp}`);
    await p.getByRole('button', { name: 'Save changes' }).click();
    await p.waitForURL(/ok=1/);
    const one = await (await fetch(API + `/v1/social/posts/${id}`, { headers: h })).json();
    assert.equal(one.post.body, `My posts final ${stamp}`); assert.ok(one.post.editedAt);
    // Remove needs the confirm box.
    const row = p.getByTestId('my-post').filter({ hasText: `My posts final ${stamp}` });
    await row.locator('summary', { hasText: 'Remove this post' }).click();
    await row.getByLabel(/Yes, remove it/).check();
    await row.getByRole('button', { name: 'Remove post' }).click();
    await p.waitForURL(/ok=1/);
    await row.waitFor({ state: 'detached' });
    assert.equal((await fetch(API + `/v1/social/posts/${id}`, { headers: h })).status, 404);
    // The feed links to My posts.
    await p.goto(WEB + `/portal/feed?v=${stamp}x`);
    assert.equal(await p.getByTestId('my-posts-link').getAttribute('href'), '/portal/feed/manage');
  } finally { await b.close(); }
});
