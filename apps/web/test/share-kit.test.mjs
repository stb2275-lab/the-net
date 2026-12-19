// S-14 Share kit in the browser (MBP 07 acceptance): an approved item about a member business is shared manually with the kit, and the page keeps
// share intent, the member's confirmed post and tracked clicks apart; the featured business withdraws it and its kit and tracked link stop working.
// Needs ADMIN_CRED (the preview member shares; a test business is featured).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function memberBusiness(h) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Kit Featured Co ${stamp}`; const email = `kit-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Kit Featured', business: name, city: 'Dallas', industry: String(ind), services: 'Share kit test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Share kit website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}

test('the share kit separates intent, confirmed posts and tracked clicks, and withdrawal disables it', async () => {
  const { h, cookie } = await adminSession();
  const feat = await memberBusiness(h);
  const fh = { ...base, authorization: `Bearer ${feat.token}` };
  const title = `Spotlight graphic ${Date.now()}`; const asset = `https://img.example.com/kit-${Date.now()}.png`;
  const r = await fetch(API + '/v1/spotlight/library', { method: 'POST', headers: fh, body: JSON.stringify({ businessId: feat.businessId, kind: 'graphic', title, url: asset, caption: `Meet ${feat.name}, a member of THE NET.` }) });
  assert.equal(r.status, 201);
  const b = await chromium.launch();
  try {
    const pc = await b.newContext({ permissions: ['clipboard-read', 'clipboard-write'] }); await pc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await pc.newPage();
    const fc = await b.newContext(); await fc.addCookies([{ name: 'thenet_session', value: feat.token, url: WEB }]); const f = await fc.newPage();

    await p.goto(WEB + '/portal');
    await p.getByRole('link', { name: 'Share Kit' }).first().click();
    await p.waitForURL(/\/portal\/share/);
    const card = p.locator(`.panel:has(h2:text("${title}"))`);
    await card.getByRole('button', { name: 'Copy link' }).click();
    await card.getByText('Link copied.').waitFor();
    const link = await card.locator('input[readonly]').inputValue();
    assert.match(link, /\/s\/[A-Za-z0-9_-]{16}$/);
    assert.equal(await p.evaluate(() => navigator.clipboard.readText()), link);
    await card.getByRole('button', { name: 'Copy caption' }).click();
    await card.getByText('Caption copied with your link.').waitFor();
    assert.ok((await p.evaluate(() => navigator.clipboard.readText())).includes(link));
    assert.equal(await card.getByRole('link', { name: 'Download' }).getAttribute('href'), asset);
    // Headless Chromium has no native share, so the channel fallback appears with the tracked link.
    await card.getByRole('button', { name: 'Share' }).click();
    const li = await card.getByRole('link', { name: 'LinkedIn' }).getAttribute('href');
    assert.ok(li.includes(encodeURIComponent(link)), 'channel share uses the tracked link');

    // A click on the tracked link goes to the approved asset and is counted.
    const go = await fetch(WEB + link.replace(/^https?:\/\/[^/]+/, ''), { redirect: 'manual' });
    assert.equal(go.status, 302); assert.equal(go.headers.get('location'), asset);

    // The member records the post they made on their own account.
    await card.locator('summary:text("I posted it")').click();
    await card.locator('select[name=platform]').selectOption('linkedin');
    await card.locator('input[name=url]').fill(`https://www.linkedin.com/posts/preview-${Date.now()}`);
    await card.getByRole('button', { name: 'Record my post' }).click();
    await p.waitForURL(/ok=1/);
    const counts = await p.locator(`.panel:has(h2:text("${title}"))`).textContent();
    assert.match(counts, /2 kit uses/); assert.match(counts, /1 confirmed posts/); assert.match(counts, /1 tracked clicks/);

    // The featured business sees all sharers and withdraws.
    await f.goto(WEB + '/portal/share');
    const own = f.locator(`.panel:has(h2:text("${title}"))`);
    assert.match(await own.textContent(), /1 confirmed posts/);
    await own.locator('summary:text("Withdraw permission")').click();
    await own.locator('input[name=reason]').fill('Out of date');
    await own.getByRole('button', { name: 'Withdraw' }).click();
    await f.waitForURL(/ok=1/);
    assert.equal(await f.locator(`.panel:has(h2:text("${title}"))`).count(), 0);
    assert.equal((await fetch(WEB + link.replace(/^https?:\/\/[^/]+/, ''), { redirect: 'manual' })).status, 404, 'tracked link disabled');
    await p.goto(WEB + '/portal/share?after=withdraw');
    assert.equal(await p.locator(`.panel:has(h2:text("${title}"))`).count(), 0, 'kit gone for members');
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${feat.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Share kit website test finished' }) });
  }
});
