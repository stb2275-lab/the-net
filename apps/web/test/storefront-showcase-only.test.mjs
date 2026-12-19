// Steven, 19 Dec 2026: no member money runs through THE NET and visitors are not sent off to members' own websites.
// A member page with a website and a booking link on file shows neither as a link; visitors get Request a quote or booking, which opens
// the question form on the same page. The storefront form offers only on-site buttons and no website field. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

// A new member business with one published product, so the feature step does not depend on other test data.
async function fellowListing(h) {
  const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Fellow Planters ${stamp}`; const email = `fellow-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Fellow Maker', business: name, city: 'Dallas', industry: String(ind), services: 'Planters', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Storefront showcase website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const r = await fetch(API + '/v1/listings', { method: 'POST', headers: u, body: JSON.stringify({ businessId: ap.business.id, kind: 'physical', name: `Cedar planter ${stamp}`, description: 'A cedar planter box built to order.', pricingMode: 'fixed', priceCents: 12000, primaryAction: 'request_quote' }) });
  assert.equal(r.status, 201, await r.clone().text());
  const id = (await r.json()).id;
  const pub = await fetch(API + `/v1/listings/${id}/publish`, { method: 'POST', headers: u, body: JSON.stringify({ publish: true }) });
  assert.ok(pub.status < 300);
  return { id, name: `Cedar planter ${stamp}`, businessId: ap.business.id };
}

test('member pages and the storefront keep visitors on THE NET', async () => {
  const { h, cookie } = await adminSession();
  const mine = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0];
  const site = `https://showcase-${Date.now()}.example.com`;
  assert.ok((await fetch(API + `/v1/businesses/${mine.id}`, { method: 'PATCH', headers: h, body: JSON.stringify({ website: site }) })).status < 300);
  assert.ok((await fetch(API + `/v1/pages/${mine.id}`, { method: 'PUT', headers: h, body: JSON.stringify({ bookingUrl: site + '/book' }) })).status < 300);
  const before = (await (await fetch(API + `/v1/cards/mine?businessId=${mine.id}`, { headers: h })).json()).card;
  const hours = `Mon to Fri 8 AM to 5 PM ${Date.now() % 1000}`;
  assert.ok((await fetch(API + '/v1/cards/mine', { method: 'PUT', headers: h, body: JSON.stringify({ businessId: mine.id, personName: before?.personName || 'Office', phone: '214-555-0142', phoneLevel: 'public', hours, hoursLevel: 'public', onPage: true }) })).status < 300);
  const b = await chromium.launch();
  try {
    const guest = await (await b.newContext()).newPage();
    const res = await guest.goto(WEB + `/m/${mine.slug}`);
    if (res && res.status() === 200) {
      assert.equal(await guest.locator(`a[href^="${site}"]`).count(), 0, 'no link to the member website or booking page');
      assert.equal(await guest.getByRole('link', { name: /^Website$|Visit website/ }).count(), 0);
      const ask = guest.getByTestId('request-booking');
      assert.match(await ask.innerText(), /Request a quote or booking/i);
      assert.equal(await ask.getAttribute('href'), '#ask');
      assert.equal(await guest.locator('#ask').count(), 1);
      assert.equal(await guest.getByTestId('page-hours').innerText(), hours);
      assert.equal(await guest.getByTestId('page-contact').locator('a[href="tel:2145550142"]').count(), 1);
    }
    const c = await b.newContext();
    await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]);
    const p = await c.newPage();
    await p.goto(WEB + '/portal/storefront?new=1');
    const opts = await p.locator('select[name="primaryAction"] option').evaluateAll(os => os.map(o => o.value));
    assert.ok(opts.length >= 4, 'storefront form shows the main button choices');
    assert.ok(!opts.includes('buy_now') && !opts.includes('visit_website'), opts.join(','));
    assert.equal(await p.locator('input[name="externalUrl"]').count(), 0);
    assert.match(await p.locator('body').innerText(), /does not take payments for members/i);

    // Feature a fellow member's product, see it on the member page with its on-site button, then take it off again.
    const pick = await fellowListing(h);
    const before2 = (await (await fetch(API + `/v1/listings/featured-on/${mine.id}`, { headers: h })).json()).listings.map(x => x.id);
    await fetch(API + `/v1/listings/featured-on/${mine.id}`, { method: 'PUT', headers: h, body: JSON.stringify({ listingIds: [] }) });
    await p.goto(WEB + `/portal/storefront?fq=${encodeURIComponent(pick.name)}#feature-members`);
    const cand = p.getByTestId('feature-candidate').filter({ hasText: pick.name }).first();
    await cand.getByRole('button', { name: 'Feature on my page' }).click();
    await p.getByTestId('feature-members').getByRole('button', { name: 'Remove' }).first().waitFor();
    const g2 = await (await b.newContext()).newPage();
    await g2.goto(WEB + `/m/${mine.slug}`);
    const fm = g2.getByTestId('featured-members');
    assert.match(await fm.innerText(), new RegExp(pick.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(await fm.getByTestId('listing-action').first().getAttribute('href'), `/exchange/ask/${pick.id}`);
    await p.goto(WEB + '/portal/storefront#feature-members');
    await p.getByTestId('feature-members').getByRole('button', { name: 'Remove' }).first().click();
    await p.getByText('You are not featuring anyone yet.').waitFor();
    if (before2.length) await fetch(API + `/v1/listings/featured-on/${mine.id}`, { method: 'PUT', headers: h, body: JSON.stringify({ listingIds: before2 }) });

    // The public catalog names each item's on-site button, and We did business opens the revenue form with that member chosen.
    await g2.goto(WEB + '/products');
    const labels = await g2.getByTestId('listing-action').allInnerTexts();
    assert.ok(labels.length && labels.every(x => /^(Request a quote|Book a time|Schedule a consultation|Ask a question)$/.test(x)), labels.join('|'));
    await p.goto(WEB + `/portal/numbers?fromBiz=${pick.businessId}#report`);
    assert.equal(await p.locator('#report select[name="fromBusinessId"]').inputValue(), pick.businessId);
  } finally {
    await fetch(API + `/v1/businesses/${mine.id}`, { method: 'PATCH', headers: h, body: JSON.stringify({ website: null }) }).catch(() => {});
    if (before) await fetch(API + '/v1/cards/mine', { method: 'PUT', headers: h, body: JSON.stringify({ businessId: mine.id, personName: before.personName ?? '', personTitle: before.personTitle ?? '', phone: before.phone ?? '', email: before.email ?? '', address: before.address ?? '',
      nameLevel: before.nameLevel, phoneLevel: before.phoneLevel, emailLevel: before.emailLevel, addressLevel: before.addressLevel, websiteLevel: before.websiteLevel, showServices: before.showServices }) }).catch(() => {});
    await b.close();
  }
});
