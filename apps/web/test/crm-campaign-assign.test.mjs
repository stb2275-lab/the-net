// RR-56 (MT-0007): on CRM Contacts and deals, each contact row and each open deal row has a campaign pick; saving assigns it. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a contact and a deal are each assigned to a campaign from their own rows', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const crm = API + `/v1/crm/${biz}`;
  const camp = await (await fetch(crm + '/campaigns', { method: 'POST', headers: h, body: JSON.stringify({ name: `Assign web ${stamp}`, channel: 'facebook', destinationUrl: 'https://example.org/a' }) })).json();
  const ct = await (await fetch(crm + '/contacts', { method: 'POST', headers: h, body: JSON.stringify({ firstName: 'Assignee', lastName: String(stamp), source: 'manual' }) })).json();
  const cid = ct.contact?.id ?? ct.id;
  const op = await (await fetch(crm + '/opportunities', { method: 'POST', headers: h, body: JSON.stringify({ name: `Assign deal ${stamp}`, contactId: cid, valueCents: 1000 }) })).json();
  const oid = op.opportunity?.id ?? op.id;
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/crm?q=${stamp}`);
    const row = p.locator('form', { has: p.locator(`[data-contact-campaign="${cid}"]`) });
    await row.locator('select[name="sourceDetail"]').selectOption(`campaign:${camp.id}`);
    await row.getByRole('button', { name: 'Save' }).click();
    await p.waitForURL(/ok=1/);
    const c = await (await fetch(crm + `/contacts/${cid}`, { headers: h })).json();
    assert.equal((c.contact ?? c).sourceDetail, `campaign:${camp.id}`);
    await p.goto(WEB + `/portal/crm?q=${stamp}&v=2`);
    const deal = p.locator('form', { has: p.locator(`[data-deal-campaign="${oid}"]`) });
    await deal.locator('select[name="campaignId"]').selectOption(camp.id);
    await deal.getByRole('button', { name: 'Save' }).click();
    await p.waitForURL(/ok=1/);
    const list = await (await fetch(crm + '/opportunities?status=open', { headers: h })).json();
    assert.equal(list.opportunities.find(x => x.id === oid).campaignId, camp.id);
  } finally {
    await b.close();
    await fetch(crm + `/opportunities/${oid}`, { method: 'PATCH', headers: h, body: JSON.stringify({ campaignId: 'none' }) });
  }
});
