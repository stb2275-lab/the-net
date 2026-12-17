// RR-62: the post permalink /social/p/<id> (used by every post's permalink and by mention and comment notices) opens a built page with the post,
// poll totals with Vote, and comments. Members posts stay hidden from visitors. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a post opens at its permalink with poll totals, voting and comments', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const mk = async (body, visibility, extra = {}) => { const r = await fetch(API + '/v1/social/posts', { method: 'POST', headers: h, body: JSON.stringify({ body, visibility, action: 'publish', ...extra }) });
    assert.ok(r.status < 300, await r.clone().text()); return (await r.json()).id; };
  const poll = await mk(`Permalink poll ${stamp}`, 'members', { kind: 'poll', pollOptions: ['Mornings', 'Evenings'] });
  const pub = await mk(`Permalink public post ${stamp}`, 'public', { kind: 'text' });
  const one = await (await fetch(API + `/v1/social/posts/${poll}`, { headers: h })).json();
  assert.equal(one.post.permalink, `/social/p/${poll}`);
  // Visitors: a public post opens with a sign-in link; a members post is not found.
  const anonPub = await fetch(WEB + `/social/p/${pub}`); assert.equal(anonPub.status, 200);
  const html = await anonPub.text(); assert.ok(html.includes(`Permalink public post ${stamp}`)); assert.ok(html.includes('Sign in to comment'));
  assert.equal((await fetch(WEB + `/social/p/${poll}`)).status, 404);
  assert.equal((await fetch(WEB + '/social/p/not-a-post')).status, 404);
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    // The feed date links to the permalink.
    await p.goto(WEB + `/portal/feed?filter=newest&v=${stamp}`);
    await p.locator('article', { hasText: `Permalink poll ${stamp}` }).locator(`a[href="/social/p/${poll}"]`).click();
    await p.waitForURL(new RegExp(`/social/p/${poll}$`));
    const box = p.getByTestId('poll');
    await box.locator('.row', { hasText: 'Evenings' }).getByRole('button', { name: 'Vote' }).click();
    await p.waitForURL(/ok=1/);
    await box.locator('.row', { hasText: 'Evenings (your vote)' }).waitFor();
    assert.match(await box.locator('.row', { hasText: 'Evenings' }).innerText(), /1 vote, 100%/);
    await p.getByTestId('comments').locator('textarea[name="body"]').fill(`Permalink comment ${stamp}`);
    await p.getByTestId('comments').getByRole('button', { name: 'Comment' }).click();
    await p.getByTestId('comments').getByText(`Permalink comment ${stamp}`).waitFor();
  } finally { await b.close(); }
});
