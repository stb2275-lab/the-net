// CRM marketing returns (MT-0005 to MT-0010): hand-entered ad figures, a contact assigned to a campaign, a monthly plan item, and CSV downloads. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('the CRM Marketing tab shows campaign returns, takes ad figures and keeps a monthly plan', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const name = `Mkt web ${stamp}`;
  const c = await (await fetch(API + `/v1/crm/${biz}/campaigns`, { method: 'POST', headers: h, body: JSON.stringify({ name, channel: 'instagram', destinationUrl: 'https://example.org/m' }) })).json();
  assert.ok(c.id, JSON.stringify(c));
  const ct = await (await fetch(API + `/v1/crm/${biz}/contacts`, { method: 'POST', headers: h, body: JSON.stringify({ firstName: 'Mktperson', lastName: String(stamp), source: 'manual' }) })).json();
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/crm?tab=marketing');
    const card = p.locator(`[data-campaign="${name}"]`);
    await card.waitFor();
    assert.match(await card.innerText(), /Spend\s*Not entered/i);
    await card.getByLabel('Lifetime ad spend (USD)').fill('150');
    await card.getByLabel('Ad impressions').fill('5000');
    await card.getByLabel('Ad clicks').fill('90');
    await card.getByRole('button', { name: 'Save ad figures' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(WEB + '/portal/crm?tab=marketing&v=2');
    await p.locator('select[name="contactId"]').selectOption({ label: `Mktperson ${stamp}` });
    await p.locator('select[name="sourceDetail"]').selectOption({ label: name });
    await p.getByRole('button', { name: 'Assign' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(WEB + '/portal/crm?tab=marketing&v=3');
    const txt = await p.locator(`[data-campaign="${name}"]`).innerText();
    assert.match(txt, /Spend\s*\$150/i); assert.match(txt, /Leads\s*1/i); assert.match(txt, /Cost per lead\s*\$150/i);
    await p.getByLabel('Month').fill('2027-03');
    await p.getByLabel('Objective').fill('Spring push ' + stamp);
    await p.getByRole('button', { name: 'Add plan item' }).click();
    await p.waitForURL(/ok=1/);
    assert.ok((await p.getByTestId('marketing-plan').innerText()).includes('Spring push ' + stamp));
    const csv = await p.request.get(WEB + `/api/crm/${biz}/marketing?section=campaigns`);
    assert.equal(csv.status(), 200); assert.ok((await csv.text()).includes(name));
  } finally { await b.close(); }
  assert.ok(ct);
});
