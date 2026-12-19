// RR-136 (C21-0157; matching member app R-136) in the browser: Members and map has a Social profiles view listing member businesses in
// good standing that listed social accounts. Links show only on their platform's own host, in platform order, open in a new tab with no
// referrer, and the platform chips show counts and filter the list. A business whose membership ends drops off. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function memberBusiness(h, name) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const email = `social-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: `${name} Owner`, business: name, city: 'Dallas', industry: String(ind), services: 'Social directory test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Social directory website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}
const setLinks = async (m, socialLinks) => {
  const r = await fetch(API + `/v1/businesses/${m.businessId}`, { method: 'PATCH', headers: { ...base, authorization: `Bearer ${m.token}` }, body: JSON.stringify({ socialLinks }) });
  assert.ok(r.status < 300, await r.text());
};

test('Social profiles lists member businesses with their own-host social links, platform chips with counts, and drops ended memberships', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const one = await memberBusiness(h, `Social Web One ${stamp}`); const two = await memberBusiness(h, `Social Web Two ${stamp}`);
  await setLinks(one, ['https://www.tiktok.com/@one', 'https://notinstagram.example.net/one', 'https://www.instagram.com/one']);
  await setLinks(two, ['https://www.instagram.com/two', 'https://www.linkedin.com/company/two']);
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/members');
    await p.getByRole('link', { name: 'Social profiles' }).click();
    await p.waitForURL(/tab=social/);
    assert.match(await p.locator('.main').textContent(), /Social accounts that member businesses chose to list in Social connections/);
    await p.locator('input[name=q]').fill(String(stamp));
    await p.getByRole('button', { name: 'Search' }).click();
    await p.waitForURL(/q=/);
    const rows = p.getByTestId('social-row');
    assert.equal(await rows.count(), 2);
    const r1 = rows.filter({ hasText: one.name });
    assert.match(await r1.textContent(), new RegExp(`${one.name} Owner`));
    assert.deepEqual(await r1.locator('a[data-platform]').allTextContents(), ['Instagram', 'TikTok']);
    assert.ok(!(await r1.innerHTML()).includes('notinstagram.example.net'), 'a link off the platform host is not shown');
    const ig = r1.locator('a[data-platform=instagram]');
    assert.equal(await ig.getAttribute('href'), 'https://www.instagram.com/one');
    assert.equal(await ig.getAttribute('target'), '_blank');
    assert.match(await ig.getAttribute('rel'), /noopener/); assert.match(await ig.getAttribute('rel'), /noreferrer/);
    assert.deepEqual(await rows.filter({ hasText: two.name }).locator('a[data-platform]').allTextContents(), ['Instagram', 'LinkedIn']);

    const chips = await p.getByTestId('social-platforms').locator('a').allTextContents();
    assert.deepEqual(chips, ['All platforms (2)', 'Instagram (2)', 'LinkedIn (1)', 'TikTok (1)']);
    await p.getByTestId('social-platforms').getByRole('link', { name: 'TikTok (1)' }).click();
    await p.waitForURL(/platform=tiktok/);
    assert.deepEqual(await p.getByTestId('social-row').locator('h3').allTextContents(), [one.name]);

    // A business whose membership ends is no longer listed.
    assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${two.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Social directory test, standing check' }) })).status < 300);
    await p.goto(WEB + `/portal/members?tab=social&q=${stamp}`);
    assert.deepEqual(await p.getByTestId('social-row').locator('h3').allTextContents(), [one.name]);
  } finally {
    await b.close();
    for (const m of [one, two]) await fetch(API + `/v1/admin/membership/complimentary/${m.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Social directory website test finished' }) }).catch(() => {});
  }
});
