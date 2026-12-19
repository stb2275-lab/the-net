// RR-61: a member mutes a business from a feed post, finds it in Settings, Account, Muted, and unmutes it; follows are listed with Unfollow. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `${label} ${stamp}`; const email = `prefs-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: `${label} Owner`, business: name, city: 'Dallas', industry: String(ind), services: 'Preferences test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  const sh = { ...base, authorization: `Bearer ${login.token}` };
  return { name, h: sh, biz: (await (await fetch(API + '/v1/auth/me', { headers: sh })).json()).businesses[0] };
}

test('mute a business from the feed, then unmute it and unfollow from Settings', async () => {
  const { h, cookie } = await adminSession();
  const m = await memberBusiness(h, 'Prefs Muted Co');
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${m.biz.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Preferences test' }) })).status < 300);
  const stamp = Date.now();
  try {
    const pr = await fetch(API + '/v1/social/posts', { method: 'POST', headers: m.h, body: JSON.stringify({ kind: 'text', body: `Preferences test post ${stamp}`, visibility: 'members', businessId: m.biz.id, action: 'publish' }) });
    assert.ok(pr.status < 300, await pr.clone().text());
    assert.equal((await fetch(API + '/v1/social/follow', { method: 'POST', headers: h, body: JSON.stringify({ targetType: 'business', targetId: m.biz.id, follow: true }) })).status, 200);
    const b = await chromium.launch();
    try {
      const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
      await p.goto(WEB + `/portal/feed?filter=newest&v=${stamp}`);
      const card = p.locator('article', { hasText: `Preferences test post ${stamp}` });
      await card.getByRole('button', { name: `Mute ${m.name}` }).click();
      await p.waitForURL(/ok=1/);
      await p.locator('.flash.ok').waitFor();
      await p.locator('article', { hasText: `Preferences test post ${stamp}` }).waitFor({ state: 'detached' });

      await p.goto(WEB + `/portal/settings?tab=account&v=${stamp}`);
      const muted = p.getByTestId('muted-list').locator('.row', { hasText: m.name });
      await muted.getByRole('button', { name: 'Unmute' }).click();
      await p.waitForURL(/ok=1/);
      await p.getByTestId('muted-list').locator('.row', { hasText: m.name }).waitFor({ state: 'detached' });
      const fol = p.getByTestId('following-list').locator('.row', { hasText: m.name });
      assert.equal(await fol.getByRole('link', { name: m.name }).getAttribute('href'), `/m/${m.biz.slug}`);
      await fol.getByRole('button', { name: 'Unfollow' }).click();
      await p.waitForURL(u => /ok=1/.test(String(u)));
      await p.getByTestId('following-list').locator('.row', { hasText: m.name }).waitFor({ state: 'detached' });
      const prefs = await (await fetch(API + '/v1/social/preferences', { headers: h })).json();
      assert.ok(!prefs.follows.some(f => f.targetId === m.biz.id) && !prefs.mutes.some(x => x.targetKey === m.biz.id));
    } finally { await b.close(); }
  } finally {
    await fetch(API + '/v1/social/mute', { method: 'POST', headers: h, body: JSON.stringify({ targetType: 'business', targetKey: m.biz.id, mute: false }) });
    await fetch(API + `/v1/admin/membership/complimentary/${m.biz.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Preferences test finished' }) });
  }
});
