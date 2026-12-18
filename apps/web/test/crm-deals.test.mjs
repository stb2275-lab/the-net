// RR-74: CRM, Deal pipeline shows deals by stage with open value; a deal is added with a contact and value, moved to another stage,
// and marking it lost needs a reason. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('deals are added, moved between stages and closed as lost with a reason', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const crm = API + `/v1/crm/${biz}`;
  const ct = await (await fetch(crm + '/contacts', { method: 'POST', headers: h, body: JSON.stringify({ firstName: 'Pipeline', lastName: String(stamp), source: 'manual' }) })).json();
  const cid = ct.contact?.id ?? ct.id;
  const pipe = (await (await fetch(crm + '/pipelines', { headers: h })).json()).pipelines[0];
  const open = pipe.stages.filter(s => !s.terminal);
  const lost = pipe.stages.find(s => s.terminal === 'lost');
  const deal = async () => (await (await fetch(crm + `/opportunities?pipelineId=${pipe.id}`, { headers: h })).json()).opportunities.find(o => o.name === `Pipeline deal ${stamp}`);
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/crm?v=${stamp}`);
    await p.getByRole('link', { name: 'Deal pipeline' }).click();
    await p.waitForURL(/tab=deals/);
    const tab = p.getByTestId('deals-tab');
    await tab.getByLabel('Deal name').fill(`Pipeline deal ${stamp}`);
    const add = tab.locator('form', { has: p.getByRole('button', { name: 'Add deal' }) });
    await add.locator('select[name="stage"]').selectOption(open[0].key);
    await add.locator('select[name="contactId"]').selectOption(cid);
    await tab.getByLabel('Value in dollars').fill('12500');
    await tab.getByLabel('Expected close').first().fill('2027-03-15');
    await tab.getByRole('button', { name: 'Add deal' }).click();
    await p.waitForURL(/ok=1/);
    const d1 = await deal();
    assert.equal(d1.valueCents, 1250000); assert.equal(d1.contactId, cid); assert.equal(d1.stage, open[0].key); assert.equal(String(d1.expectedClose).slice(0, 10), '2027-03-15');
    const card = () => p.getByTestId('deal').filter({ hasText: `Pipeline deal ${stamp}` });
    assert.match(await card().innerText(), new RegExp(`\\$12,500.*Pipeline ${stamp}.*close March 15, 2027`, 's'));
    assert.equal(await p.locator(`[data-stage="${open[0].key}"]`).getByTestId('deal').filter({ hasText: `Pipeline deal ${stamp}` }).count(), 1);
    // Move to the next open stage.
    await card().locator('select[name="stage"]').selectOption(open[1].key);
    await card().getByRole('button', { name: 'Save' }).click();
    // The URL already carries ok=1 from adding the deal, so wait for the card in its new stage instead.
    await p.locator(`[data-stage="${open[1].key}"]`).getByTestId('deal').filter({ hasText: `Pipeline deal ${stamp}` }).waitFor();
    assert.equal((await deal()).stage, open[1].key);
    // Lost without a reason is refused; with a reason it is lost.
    await card().locator('select[name="stage"]').selectOption(lost.key);
    await card().getByRole('button', { name: 'Save' }).click();
    await p.locator('.flash.bad', { hasText: 'Say why the deal was lost' }).waitFor();
    assert.equal((await deal()).status, 'open');
    await card().locator('select[name="stage"]').selectOption(lost.key);
    await card().getByLabel('Reason, if lost').fill('Chose another bid');
    await card().getByRole('button', { name: 'Save' }).click();
    await p.waitForURL(/ok=1/);
    const d3 = await deal();
    assert.equal(d3.status, 'lost'); assert.equal(d3.lossReason, 'Chose another bid');
    assert.match(await card().innerText(), /Lost: Chose another bid/);
  } finally { await b.close(); }
});

test('the weighted estimate drops each deal\'s fraction of a cent, the same as the API forecast', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const crm = API + `/v1/crm/${biz}`;
  const pipe = (await (await fetch(crm + '/pipelines', { headers: h })).json()).pipelines[0];
  const st = pipe.stages.find(s => !s.terminal && (333 * s.probability) % 100);
  const made = await (await fetch(crm + '/opportunities', { method: 'POST', headers: h, body: JSON.stringify({ name: `Cent deal ${stamp}`, pipelineId: pipe.id, stage: st.key, valueCents: 333 }) })).json();
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/crm?tab=deals&pipelineId=${pipe.id}&v=${stamp}`);
    const shown = Number(await p.getByTestId('deals-weighted').getAttribute('data-cents'));
    // RR-148: the page shows the API's open totals, which cover every open deal of the pipeline (the list stops at 500).
    const res = await (await fetch(crm + `/opportunities?pipelineId=${pipe.id}&status=open`, { headers: h })).json();
    assert.ok(res.opportunities.some(o => o.name === `Cent deal ${stamp}`));
    assert.equal(shown, res.openSummary.weightedCents);
    if (res.opportunities.length < res.listLimit) assert.equal(shown, res.opportunities.reduce((s, o) => s + Math.trunc((o.valueCents ?? 0) * (o.probability ?? 0) / 100), 0));
  } finally {
    await b.close();
    await fetch(crm + `/opportunities/${made.opportunity.id}`, { method: 'PATCH', headers: h, body: JSON.stringify({ stage: pipe.stages.find(s => s.terminal === 'lost').key, lossReason: 'Test deal' }) });
  }
});
