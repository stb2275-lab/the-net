// RR-127 (S25-0346): a sponsored placement that a visitor actually sees on a public page is counted as seen; the sponsor business's
// Advertising tab shows seen, clicks, questions and won deals for each placement with the definitions. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
// Ad windows are Central days (RR-128), so the test dates are Central dates too.
const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

test('seen placements and the sponsor results panel', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const tag = 'RR127 ' + Date.now().toString(36);
  const r = await fetch(API + '/v1/governance/ads', { method: 'POST', headers: h, body: JSON.stringify({ sponsorName: 'Analytics Test Sponsor', businessId: biz, slot: 'products', headline: tag, targetUrl: 'https://example.org/rr127', startsOn: day(0), endsOn: day(3) }) });
  const rt = await r.text(); assert.equal(r.status, 201, rt); const id = JSON.parse(rt).id;
  const b = await chromium.launch();
  try {
    assert.equal((await fetch(API + `/v1/governance/ads/${id}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approved' }) })).status, 200);
    const results = async () => (await (await fetch(API + `/v1/governance/ads/analytics?businessId=${biz}`, { headers: h })).json()).placements.find(p => p.id === id);
    assert.equal((await results()).impressions, 0);
    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + '/products');
    const ad = p.locator(`[data-ad-impression="${id}"]`);
    await ad.scrollIntoViewIfNeeded();
    let n = 0; for (let i = 0; i < 20 && n === 0; i++) { await p.waitForTimeout(500); n = (await results()).impressions; }
    assert.equal(n, 1, 'seen once after being on screen');
    await p.reload(); await p.locator(`[data-ad-impression="${id}"]`).scrollIntoViewIfNeeded(); await p.waitForTimeout(2500);
    assert.equal((await results()).impressions, 1, 'the same visitor counts once a day');

    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const ap = await c.newPage();
    await ap.goto(WEB + '/portal/governance?tab=ads');
    const panel = ap.getByTestId('sponsor-analytics');
    assert.match(await panel.innerText(), /Sponsor results/i);
    const row = panel.locator(`[data-testid="sponsor-result"][data-ad="${id}"]`);
    assert.match(await row.innerText(), new RegExp(`${tag}[\\s\\S]*1 seen · 0 clicks \\(0%\\) · 0 questions · 0 won deals`));
    assert.match(await panel.innerText(), /Seen: at least half of the placement was on screen for one second/);
    assert.match(await panel.innerText(), /Won deals: deals marked won in your CRM/);
  } finally {
    await b.close();
    await fetch(API + `/v1/governance/ads/${id}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended' }) });
  }
});
