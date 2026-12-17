// Steven, 16 December 2026: "there shouldn't be no pages found. Every page should be built out completely."
// "on home page member sign up needs to be seen soon as they see the page". "we need admin messages inside the CRM unlimited members".
// Needs ADMIN_CRED (see admin-login.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const NOT_FOUND = /<h1[^>]*>This page is not part of THE NET<\/h1>/;

test('the home page opens with the member sign up form in the hero', async () => {
  const html = await (await fetch(WEB + '/')).text();
  const hero = html.slice(html.indexOf('class="dark hero'), html.indexOf('class="hero-photo"'));
  assert.match(hero, /Member sign up/);
  assert.match(hero, /Become a member/);
  assert.match(hero, /name="email"/);
  assert.match(hero, /Start my application/);
  assert.match(html, /class="btn btn-gold bar-join" href="\/join"/);
});

test('the CRM has a Member messages tab for administrators with no recipient limit', async () => {
  const { cookie } = await adminSession();
  const html = await (await fetch(WEB + '/portal/crm?tab=office', { headers: { cookie } })).text();
  assert.match(html, /Member messages/);
  assert.match(html, /New message to members/);
  assert.match(html, /There is no limit on how many members you message/);
  assert.match(html, /name="audience.kind"/);
  assert.match(html, /name="audience.businessIds:a"/);
  assert.match(html, /value="\/v1\/admin-messages"/);
});

test('every link reached from the public pages and the portal opens a built page', { timeout: 300000 }, async () => {
  const { cookie } = await adminSession();
  const start = ['/', '/portal', '/like-this'];
  const seen = new Map(); const from = new Map(); const queue = [...start]; const keys = new Set();
  const key = p => p.replace(/([?&](id|call|feature|to|biz|month|ok|err|q|next|refine|key|category|kind|tab2|status|lang|msg|office)=)[^&]*/g, '$1*');
  while (queue.length && seen.size < 600) {
    const p = queue.shift(); if (seen.has(p)) continue;
    const k = key(p); if (keys.has(k) && !p.startsWith('/m/')) { seen.set(p, 'skip'); continue; } keys.add(k);
    const r = await fetch(WEB + p, { headers: { cookie }, redirect: 'manual' });
    await new Promise(x => setTimeout(x, 250));
    seen.set(p, r.status);
    if (r.status !== 200) continue;
    const html = await r.text();
    if (NOT_FOUND.test(html)) { seen.set(p, 'not-found-page'); continue; }
    for (const m of html.matchAll(/href="([^"]+)"/g)) {
      const raw = m[1].replace(/&amp;/g, '&');
      assert.ok(!/\?[^#]*\?/.test(raw), `doubled query string ${raw} on ${p}`);
      let u; try { u = new URL(raw, WEB); } catch { continue; }
      if (u.origin !== WEB || u.pathname.startsWith('/_next') || u.pathname.startsWith('/api/')) continue;
      const n = u.pathname + u.search;
      if (!from.has(n)) from.set(n, p);
      if (!seen.has(n)) queue.push(n);
    }
  }
  let bad = [...seen].filter(([, s]) => s !== 200 && s !== 'skip' && s !== 307 && s !== 308).map(([p, s]) => [p, s]);
  // Other test files run at the same time and can end a test business's membership mid-crawl. A link counts as broken only if the page it came from still shows it.
  const still = [];
  for (const [p, s] of bad) {
    const src = from.get(p); const html = src ? await (await fetch(WEB + src, { headers: { cookie } })).text() : '';
    if (!src || html.replace(/&amp;/g, '&').includes(`href="${p}"`)) still.push(`${s} ${p} from ${src}`);
  }
  bad = still;
  assert.deepEqual(bad, []);
});
