// RR-84 (S25-0450): the CRM Reports tab shows lead conversion, follow-up activity, deal value estimates and customer retention,
// with the same figures as the reports API; a renewal closed in the Renewals pipeline moves the renewal counts. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('the Reports tab matches the reports API, retention included', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const crm = API + `/v1/crm/${biz}`;
  const pipes = (await (await fetch(crm + '/pipelines', { headers: h })).json()).pipelines;
  const renew = pipes.find(p => p.kind === 'renewals')?.id ?? (await (await fetch(crm + '/pipelines', { method: 'POST', headers: h, body: JSON.stringify({ kind: 'renewals' }) })).json()).id;
  const before = (await (await fetch(crm + '/reports', { headers: h })).json()).retention.renewals.renewed;
  const ct = (await (await fetch(crm + '/contacts', { method: 'POST', headers: h, body: JSON.stringify({ firstName: 'Renewing', lastName: String(stamp) }) })).json()).contact;
  const o = (await (await fetch(crm + '/opportunities', { method: 'POST', headers: h, body: JSON.stringify({ name: `Renewal ${stamp}`, contactId: ct.id, pipelineId: renew }) })).json()).opportunity;
  await fetch(crm + `/opportunities/${o.id}`, { method: 'PATCH', headers: h, body: JSON.stringify({ stage: 'renewed' }) });
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/crm?v=${stamp}`);
    await p.getByTestId('crm-more').locator('summary').click();
    await p.getByRole('link', { name: 'Reports', exact: true }).click();
    await p.waitForURL(/tab=reports/);
    const page = p.getByTestId('crm-reports');
    await page.waitFor();
    const api = await (await fetch(crm + '/reports', { headers: h })).json();
    const rt = api.retention;
    assert.ok(rt.renewals.renewed >= before + 1);
    const ret = await p.getByTestId('retention').innerText();
    assert.match(ret, new RegExp(`${rt.customers}\\s+Customers`, 'i'));
    assert.match(ret, new RegExp(`Repeat customers \\(${rt.repeatCustomers}\\)`, 'i'));
    assert.match(ret, new RegExp(`Bought again within a year \\(${rt.retained} of ${rt.earlierCustomers}\\)`, 'i'));
    const text = await page.innerText();
    assert.match(text, new RegExp(`Renewed\\s+${rt.renewals.renewed}\\b`, 'i'));
    assert.match(text, new RegExp(`Deals won`, 'i'));
    assert.match(text, new RegExp(api.winRate == null ? 'None yet' : `${api.winRate}%`));
    await page.getByText('How each figure is worked out').click();
    await page.getByText(/more than 365 days old and who also won a deal in the last 365 days/).waitFor();
  } finally { await b.close(); }
});
