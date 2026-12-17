// RR-65: a visitor who is not signed in asks about a public service from the Business Exchange; the business sees it under Inquiries, From visitors,
// and in its CRM. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a visitor asks about a public service and the business finds it in Inquiries and the CRM', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const name = `Visitor question service ${stamp}`;
  const l = await (await fetch(API + '/v1/listings', { method: 'POST', headers: h, body: JSON.stringify({ kind: 'service', name, category: 'Consulting',
    description: 'A service used by the visitor question test.', pricingMode: 'request', primaryAction: 'request_quote', businessId: biz }) })).json();
  assert.ok(l.id, JSON.stringify(l));
  try {
    assert.equal((await (await fetch(API + `/v1/listings/${l.id}/publish`, { method: 'POST', headers: h, body: JSON.stringify({ publish: true }) })).json()).status, 'published');
    const b = await chromium.launch();
    try {
      const v = await (await b.newContext()).newPage();
      await v.goto(WEB + `/exchange?q=${encodeURIComponent(name)}`);
      await v.locator('.card', { hasText: name }).getByRole('link', { name: 'Ask about this' }).click();
      await v.waitForURL(new RegExp(`/exchange/ask/${l.id}`));
      const email = `visitor-${stamp}@example.org`;
      await v.getByLabel('Your name').fill('Visiting Person');
      await v.getByLabel('Your email address').fill(email);
      await v.getByLabel('Your question').fill('Do you have time for this next month?');
      await v.getByLabel(/may contact me about this request/).check();
      await v.getByRole('button', { name: 'Send my question' }).click();
      await v.waitForURL(/ok=1/);
      await v.locator('.flash.ok', { hasText: 'Your request was sent' }).waitFor();
      assert.equal(await v.getByRole('button', { name: 'Send my question' }).count(), 0);
      assert.equal((await v.goto(WEB + '/exchange/ask/00000000-0000-4000-8000-000000000000')).status(), 404);

      const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
      await p.goto(WEB + `/portal/inquiries?tab=guests&v=${stamp}`);
      const card = p.getByTestId('guest-inquiry').filter({ hasText: name });
      assert.match(await card.innerText(), /Visiting Person/);
      assert.match(await card.innerText(), /Do you have time for this next month/);
      await card.getByRole('link', { name: 'Open in CRM' }).click();
      await p.waitForURL(/\/portal\/crm\?q=/);
      assert.match(await p.locator('main').innerText(), new RegExp(email.replace(/[.]/g, '\\.')));
    } finally { await b.close(); }
  } finally {
    await fetch(API + `/v1/listings/${l.id}/publish`, { method: 'POST', headers: h, body: JSON.stringify({ publish: false }) });
  }
});
