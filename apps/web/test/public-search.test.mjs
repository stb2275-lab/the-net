// RR-147 (S25-0204): public search by business name, industry, location, hashtag, product and service. A visitor opens Search from the
// site footer and finds a member business by its name and by its city, its published service, and its public post by hashtag; the hashtag
// links on the public feed open the posts with that tag; the member directory takes a location. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const word = () => Array.from({ length: 8 }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');

test('public search: businesses by name and location, products and services, posts by hashtag', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const w = word(); const city = `Searchtown ${word()}`; const name = `Quillon ${w} Masonry`;
  const email = `search-${Date.now()}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Search Owner', business: name, city, industry: String(ind), services: 'Brick and stone repair', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Public search website test' }) })).status < 300);
  const lr = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(lr.status, 200, `member login: ${lr.status}`);
  const u = { ...base, authorization: `Bearer ${(await lr.json()).token}` };
  const service = `Chimney tuckpoint ${w}`;
  const l = await (await fetch(API + '/v1/listings', { method: 'POST', headers: u, body: JSON.stringify({ kind: 'service', name: service, category: 'Masonry',
    description: 'Tuckpointing and crown repair for brick chimneys.', pricingMode: 'request', primaryAction: 'request_quote', businessId: ap.business.id }) })).json();
  assert.ok(l.id, JSON.stringify(l));
  assert.equal((await (await fetch(API + `/v1/listings/${l.id}/publish`, { method: 'POST', headers: u, body: JSON.stringify({ publish: true }) })).json()).status, 'published');
  const tag = `brick${w}`;
  const post = await fetch(API + '/v1/social/posts', { method: 'POST', headers: u, body: JSON.stringify({ kind: 'text', body: `Spring chimney checks are open. #${tag}`, visibility: 'public', businessId: ap.business.id, action: 'publish' }) });
  assert.ok(post.status < 300, await post.clone().text());

  const b = await chromium.launch();
  try {
    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + '/');
    await p.locator('footer').getByRole('link', { name: 'Search', exact: true }).first().click();
    await p.waitForURL(/\/search$/);
    const form = p.getByTestId('site-search');
    await form.locator('input[name=q]').fill(`Quillon ${w}`);
    await form.getByRole('button', { name: 'Search' }).click();
    await p.waitForURL(/q=/);
    assert.match(await p.getByTestId('search-businesses').innerText(), new RegExp(name));
    assert.equal(await p.getByTestId('search-business').count(), 1);

    await p.goto(WEB + `/search?city=${encodeURIComponent(city)}`);
    assert.match(await p.getByTestId('search-businesses').innerText(), new RegExp(`${name}[\\s\\S]*${city}`));
    assert.equal(await p.getByTestId('search-listings').count(), 0, 'location searches cover businesses');

    await p.goto(WEB + `/search?q=${encodeURIComponent('tuckpoint ' + w)}`);
    assert.match(await p.getByTestId('search-listings').innerText(), new RegExp(`${service}[\\s\\S]*Service · Masonry · ${name}`));

    await p.goto(WEB + `/search?q=${encodeURIComponent('#' + tag)}`);
    assert.match(await p.getByTestId('search-posts').innerText(), new RegExp(`Posts tagged #${tag}[\\s\\S]*Spring chimney checks are open`));
    assert.equal(await p.getByTestId('search-post').count(), 1);
    assert.equal(await p.getByTestId('search-listings').count(), 0, 'a hashtag searches posts only');

    await p.goto(WEB + `/feed?q=${encodeURIComponent('chimney checks')}`);
    await p.locator(`[data-testid=post-tag]`, { hasText: `#${tag}` }).first().click();
    await p.waitForURL(new RegExp(`tag=${tag}`));
    assert.match(await p.getByTestId('feed-tag').innerText(), new RegExp(`#${tag}`));
    assert.equal(await p.getByTestId('public-post').count(), 1);

    await p.goto(WEB + `/members?city=${encodeURIComponent(city)}`);
    assert.match(await p.locator('main').innerText(), new RegExp(name));
    assert.equal(await p.locator('input[name=city]').inputValue(), city);
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Public search website test finished' }) });
  }
});
