// RR-85 (S25-0414): a bid added on the Bids page shows as a deal in the CRM Bids pipeline, linked back to Bids, and moves
// to Submitted when the bid does. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a bid is tracked as a deal in the CRM Bids pipeline', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const title = `Parks mowing ${stamp}`;
  const made = await (await fetch(API + '/v1/ecosystem/bids', { method: 'POST', headers: h, body: JSON.stringify({ businessId: biz, title, agency: 'City of Plano', level: 'city', estValueCents: 1200000 }) })).json();
  const bid = made.id ?? made.bid?.id;
  await fetch(API + `/v1/ecosystem/bids/${bid}`, { method: 'POST', headers: h, body: JSON.stringify({ status: 'submitted' }) });
  const pipe = (await (await fetch(API + `/v1/crm/${biz}/pipelines`, { headers: h })).json()).pipelines.find(p => p.kind === 'bids');
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/crm?tab=deals&pipelineId=${pipe.id}&v=${stamp}`);
    const card = p.locator('[data-stage="submitted"]').getByTestId('deal').filter({ hasText: title });
    await card.waitFor();
    assert.match(await card.innerText(), /\$12,000/);
    assert.match(await card.getByTestId('deal-linked').innerText(), /Follows its bid; update it on Bids/);
    assert.equal(await card.locator('select[name="stage"]').count(), 0);
    await card.getByRole('link', { name: 'Bids' }).click();
    await p.waitForURL(/\/portal\/bids/);
  } finally {
    await b.close();
    await fetch(API + `/v1/ecosystem/bids/${bid}`, { method: 'POST', headers: h, body: JSON.stringify({ status: 'canceled' }) });
  }
});
