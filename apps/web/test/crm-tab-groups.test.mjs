// RR-171 (feature self-explanation audit N-09): CRM tabs in three groups, the first three in view and the rest under More,
// with More open when the current tab is inside it. Every business tab leads with "Your private customer list". Signed-in member with a business (ADMIN_CRED).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('CRM tabs are grouped with the rest under More', async () => {
  const { cookie } = await adminSession();
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/crm');
    const nav = p.getByTestId('crm-tabs');
    const shown = nav.locator(':scope > .chips a');
    assert.deepEqual(await shown.allTextContents(), ['Contacts and deals', 'Deal pipeline', 'Appointments']);
    const more = p.getByTestId('crm-more');
    assert.equal(await more.getAttribute('open'), null, 'More is closed on Contacts');
    assert.equal(await p.getByRole('link', { name: 'Marketing', exact: true }).isVisible(), false);
    await more.locator('summary').click();
    const groups = await more.getByTestId('crm-group').locator('.small').allTextContents();
    assert.deepEqual(groups.slice(0, 3), ['Contacts and deals', 'Getting leads', 'Reports']);
    assert.deepEqual(await more.getByTestId('crm-group').nth(1).locator('a').allTextContents(), ['Lead forms', 'Social', 'Marketing', 'Texas businesses']);
    await p.getByRole('link', { name: 'Marketing', exact: true }).click();
    await p.waitForURL(/tab=marketing/);
    assert.notEqual(await p.getByTestId('crm-more').getAttribute('open'), null, 'More stays open on a tab inside it');
    assert.equal(await p.getByTestId('crm-more').getByRole('link', { name: 'Marketing', exact: true }).getAttribute('aria-current'), 'true');
    for (const t of ['contacts', 'deals', 'appointments', 'tickets', 'forms', 'social', 'marketing', 'reports']) {
      await p.goto(WEB + `/portal/crm?tab=${t}`);
      assert.match(await p.locator('main').innerText(), /Your private customer list for /, t);
    }
  } finally { await b.close(); }
});
