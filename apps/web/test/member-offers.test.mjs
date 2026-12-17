// B-15 Member Offers in the browser: a member business posts an offer, another member claims a pass and sees its code and QR, a third account cannot
// load that QR, the offering business redeems the code once and records the saving, and the saving counts after the member confirms it. Needs ADMIN_CRED.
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
  const stamp = Date.now(); const name = `${label} ${stamp}`; const email = `offers-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Offer Tester', business: name, city: 'Dallas', industry: String(ind), services: 'Member offer test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve' }) })).status < 300);
  // Member offers are for businesses in good standing: the office grants a free membership for the test and ends it afterwards.
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Member offers website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}

test('members post, claim, redeem and confirm member offers; the QR pass stays with the claiming business', async () => {
  const { h, cookie } = await adminSession();
  const buyer = await memberBusiness(h, 'Offer Buyer Co');
  const outsider = await memberBusiness(h, 'Offer Outsider Co');
  const title = `Ten percent off signs ${Date.now()}`;
  const b = await chromium.launch();
  let offerId = '';
  try {
    const sc = await b.newContext(); await sc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const s = await sc.newPage();
    const bc = await b.newContext(); await bc.addCookies([{ name: 'thenet_session', value: buyer.token, url: WEB }]); const p = await bc.newPage();

    // The sidebar leads to the page, and the seller posts an offer.
    await s.goto(WEB + '/portal');
    await s.getByRole('link', { name: 'Member Offers' }).first().click();
    await s.waitForURL(/\/portal\/offers/);
    await s.getByRole('link', { name: 'My business offers' }).click();
    const post = s.locator('form:has(h2:text("Post a member offer"))');
    await post.locator('input[name=title]').fill(title);
    await post.locator('textarea[name=details]').fill('Ten percent off any sign order for members of THE NET.');
    await post.getByRole('button', { name: 'Post offer' }).click();
    await s.waitForURL(/ok=1/);
    await s.getByText(title).first().waitFor();

    // The buyer claims a pass and sees the code and QR.
    await p.goto(WEB + '/portal/offers');
    const card = p.locator(`.panel:has(h2:text("${title}"))`);
    await card.getByRole('button', { name: 'Claim a pass' }).click();
    await p.waitForURL(/tab=passes/);
    const pass = p.locator(`.panel:has(h2:text("${title}"))`);
    const code = (await pass.locator('b').last().textContent()).trim();
    assert.match(code, /^[A-Z2-9]{10}$/);
    const img = pass.locator('img');
    await img.waitFor();
    await p.waitForFunction(el => el.complete && el.naturalWidth > 0, await img.elementHandle(), { timeout: 15000 });
    const src = await img.getAttribute('src');
    const own = await bc.request.get(WEB + src);
    assert.equal(own.status(), 200); assert.equal(own.headers()['content-type'], 'image/png');
    const other = await fetch(WEB + src, { headers: { cookie: `thenet_session=${outsider.token}` } });
    assert.equal(other.status, 404, 'another business cannot load the pass');

    // The outsider cannot see who claimed.
    const meOut = await (await fetch(API + '/v1/auth/me', { headers: { ...base, authorization: `Bearer ${outsider.token}` } })).json();
    const sellerBiz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses.find(x => ['active', 'past_due', 'grace'].includes(x.membershipStatus));
    assert.equal((await fetch(API + `/v1/offers/claims?businessId=${sellerBiz.id}&side=offered`, { headers: { ...base, authorization: `Bearer ${outsider.token}` } })).status, 403);
    assert.ok(meOut.businesses.length);
    offerId = (await (await fetch(API + `/v1/offers?businessId=${sellerBiz.id}`, { headers: h })).json()).offers.find(o => o.title === title).id;

    // The seller opens the QR link, which fills the code, and redeems it with the saving given.
    await s.goto(WEB + `/portal/offers?tab=mine&redeem=${code}`);
    const red = s.locator('form:has(h2:text("Redeem a pass"))');
    assert.equal(await red.locator('input[name=code]').inputValue(), code);
    await red.locator('input[name="savingsCents:c"]').fill('25.50');
    await red.getByRole('button', { name: 'Redeem' }).click();
    await s.waitForURL(/ok=1/);
    await s.goto(WEB + `/portal/offers?tab=mine&redeem=${code}`);
    await s.locator('form:has(h2:text("Redeem a pass"))').getByRole('button', { name: 'Redeem' }).click();
    await s.waitForURL(/err=/);
    assert.ok(decodeURIComponent(s.url()).includes('already redeemed'), 'a code works once');

    // The buyer confirms the saving, and only then it counts.
    await p.goto(WEB + '/portal/offers?tab=passes');
    assert.ok((await p.locator('.panel:has(h2:text("Confirmed savings"))').textContent()).includes('$0'));
    await p.locator(`.panel:has(h2:text("${title}"))`).getByRole('button', { name: 'Confirm the saving' }).click();
    await p.waitForURL(/ok=1/);
    assert.ok((await p.locator('.panel:has(h2:text("Confirmed savings"))').textContent()).includes('$25.50'));
  } finally {
    await b.close();
    for (const m of [buyer, outsider]) await fetch(API + `/v1/admin/membership/complimentary/${m.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Member offers website test finished' }) });
    if (offerId) await fetch(API + `/v1/offers/${offerId}/status`, { method: 'POST', headers: h, body: JSON.stringify({ status: 'ended' }) });
  }
});
