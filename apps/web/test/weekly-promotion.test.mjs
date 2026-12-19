// RR-138 (C21-0163; matching member app R-137) in the browser: a member owner asks from Weekly Promotion for this week, withdraws and asks
// again; the office creates or updates this week's promotion on the admin Weekly promotion tab, features the businesses that asked and
// publishes; Home shows "This week's business promotion" with the theme, dates, View page and Copy a post; unpublishing hides it.
// Needs ADMIN_CRED. The dev database keeps one week per Monday, so earlier runs' featured businesses are removed first.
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
  const email = `promo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: `${name} Owner`, business: name, city: 'Dallas', industry: String(ind), services: 'Roof repair and inspections', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Weekly promotion website test' }) })).status < 300);
  const lr = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(lr.status, 200, `member login: ${lr.status} ${await lr.clone().text()}`);
  const login = await lr.json();
  assert.ok(login.token, 'member login returned a token');
  return { name, token: login.token, businessId: ap.business.id };
}

test('weekly business promotion: ask, withdraw, feature, publish, Home card, unpublish', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const one = await memberBusiness(h, `Promo Web One ${stamp}`); const two = await memberBusiness(h, `Promo Web Two ${stamp}`);
  let adm = await (await fetch(API + '/v1/promotions/admin', { headers: h })).json();
  const monday = adm.thisWeek;
  const old = adm.weeks.find(w => w.weekStart === monday);
  if (old) for (const f of old.featured) await fetch(API + `/v1/promotions/admin/weeks/${old.id}/remove`, { method: 'POST', headers: h, body: JSON.stringify({ businessId: f.businessId }) });
  const b = await chromium.launch();
  try {
    const oc = await b.newContext(); await oc.addCookies([{ name: 'thenet_session', value: one.token, url: WEB }]); const o = await oc.newPage();
    await o.goto(WEB + '/portal');
    await o.getByRole('link', { name: 'Weekly Promotion' }).first().click();
    await o.waitForURL(/\/portal\/promotion/);
    await o.locator('select[name=weekStart]').selectOption(monday);
    await o.locator('textarea[name=note]').fill('Storm season roof checks');
    await o.getByRole('button', { name: 'Ask for this week' }).click();
    await o.waitForURL(/ok=1/);
    await o.goto(WEB + '/portal/promotion');
    const row = o.getByTestId('promotion-request');
    assert.match(await row.first().textContent(), /Asked.*Storm season roof checks/);
    assert.equal(await o.locator(`select[name=weekStart] option[value="${monday}"]`).count(), 0, 'a week already asked for is not offered again');
    await row.first().getByRole('button', { name: 'Withdraw' }).click();
    await o.waitForURL(/ok=1/);
    await o.goto(WEB + '/portal/promotion');
    assert.match(await o.getByTestId('promotion-request').first().textContent(), /Withdrawn/);
    await o.locator('select[name=weekStart]').selectOption(monday);
    await o.getByRole('button', { name: 'Ask for this week' }).click();
    await o.waitForURL(/ok=1/);
    await o.goto(WEB + '/portal/promotion');
    assert.match(await o.getByTestId('promotion-request').first().textContent(), /Asked/);
    assert.equal((await fetch(API + '/v1/promotions/requests', { method: 'POST', headers: { ...base, authorization: `Bearer ${two.token}` }, body: JSON.stringify({ businessId: two.businessId, weekStart: monday }) })).status, 201);

    const ac = await b.newContext(); await ac.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const a = await ac.newPage();
    await a.goto(WEB + '/portal/admin?tab=promotion');
    const theme = `Roofing week ${stamp}`;
    if (!old) {
      await a.locator('select[name=weekStart]').selectOption(monday);
      await a.locator('form:has(select[name=weekStart]) input[name=theme]').fill(theme);
      await a.locator('form:has(select[name=weekStart]) textarea[name=note]').fill('Trades that keep North Texas dry.');
      await a.getByRole('button', { name: 'Create week' }).click();
      await a.waitForURL(/ok=1/);
    }
    await a.goto(WEB + '/portal/admin?tab=promotion');
    const wk = a.locator(`[data-testid=promo-week][data-week="${monday}"]`);
    await wk.locator('input[name=theme]').fill(theme); await wk.locator('input[name=note]').fill('Trades that keep North Texas dry.');
    await wk.getByRole('button', { name: 'Save theme and note' }).click();
    await a.waitForURL(/ok=1/);
    for (const m of [one, two]) {
      await a.goto(WEB + '/portal/admin?tab=promotion');
      await a.locator(`[data-testid=promo-week][data-week="${monday}"] [data-testid=promo-request]`).filter({ hasText: m.name }).getByRole('button', { name: 'Feature' }).click();
      await a.waitForURL(/ok=1/);
    }
    await a.goto(WEB + '/portal/admin?tab=promotion');
    assert.deepEqual(await wk.getByTestId('promo-featured').locator('span').allTextContents(), [one.name, two.name]);
    await wk.getByRole('button', { name: 'Publish' }).click();
    await a.waitForURL(/ok=1/);
    await a.goto(WEB + '/portal/admin?tab=promotion');
    assert.match(await wk.locator('h2').textContent(), /Published/);

    await o.goto(WEB + '/portal');
    const card = o.getByTestId('weekly-promotion');
    assert.match(await card.textContent(), new RegExp(`This week's business promotion.*${theme}.*Trades that keep North Texas dry`));
    const names = await card.getByTestId('promoted-business').locator('b').allTextContents();
    assert.deepEqual(names, [one.name, two.name]);
    const first = card.getByTestId('promoted-business').first();
    assert.match(await first.getByRole('link', { name: 'View page' }).getAttribute('href'), /^\/m\/[a-z0-9-]+$/);
    assert.equal(await first.getByRole('button', { name: 'Copy a post' }).count(), 1);
    const cur = await (await fetch(API + '/v1/promotions/current', { headers: { ...base, authorization: `Bearer ${one.token}` } })).json();
    assert.match(cur.week.businesses[0].post, new RegExp(`^This week THE NET is promoting ${one.name}: Roof repair and inspections\\. https?://\\S+/m/\\S+$`));

    await a.goto(WEB + '/portal/admin?tab=promotion');
    await wk.getByRole('button', { name: 'Unpublish' }).click();
    await a.waitForURL(/ok=1/);
    await o.goto(WEB + '/portal');
    assert.equal(await o.getByTestId('weekly-promotion').count(), 0);
  } finally {
    await b.close();
    for (const m of [one, two]) await fetch(API + `/v1/admin/membership/complimentary/${m.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Weekly promotion website test finished' }) }).catch(() => {});
  }
});
