// RR-122 (PROMPT 23 S25-0778): a member's public success story post appears on the homepage under Business success stories and links to the
// post; a members-only story does not. The section is listed in the admin Homepage tab. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a public success story shows on the homepage', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0];
  const stamp = Date.now(); const pubBody = `We closed a catering contract through a member referral ${stamp}`; const memBody = `Members only win ${stamp}`;
  const mk = async (body, visibility) => { const r = await fetch(API + '/v1/social/posts', { method: 'POST', headers: h, body: JSON.stringify({ kind: 'success_story', body, visibility, businessId: biz.id, action: 'publish' }) });
    assert.ok(r.status < 300, await r.clone().text()); return (await r.json()).id; };
  const mem = await mk(memBody, 'members'); const pub = await mk(pubBody, 'public');
  const b = await chromium.launch();
  try {
    const guest = await (await b.newContext()).newPage();
    await guest.goto(WEB + '/');
    const sec = guest.getByTestId('home-stories');
    await sec.waitFor();
    assert.match(await sec.innerText(), /Business success stories/);
    const story = sec.getByTestId('home-story').filter({ hasText: String(stamp) });
    assert.equal(await story.count(), 1);
    assert.match(await story.innerText(), new RegExp(biz.name));
    assert.doesNotMatch(await sec.innerText(), new RegExp(memBody));
    assert.equal(await story.getAttribute('href'), `/social/p/${pub}`);
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=homepage');
    assert.equal(await p.getByTestId('homepage-section-stories').count(), 1);
    assert.match(await p.getByTestId('homepage-section-stories').innerText(), /Business success stories/);
  } finally {
    await b.close();
    for (const id of [pub, mem]) await fetch(API + `/v1/social/posts/${id}`, { method: 'DELETE', headers: h, body: '{}' });
  }
});
