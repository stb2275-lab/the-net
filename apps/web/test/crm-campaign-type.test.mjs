// RR-112 (S25-0364 to S25-0372, matching member app R-118): a social campaign gets an optional type when it is made, shows it as a tag,
// can change or clear it, and the Campaign results list filters by type with "No campaigns of this type." when none match. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('a social campaign is typed, filtered by type, retyped and cleared', async () => {
  const { cookie } = await adminSession();
  const name = `Typed campaign ${Date.now().toString(36)}`;
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/crm?tab=social');
    const form = p.locator('form', { has: p.getByRole('heading', { name: 'New social campaign' }) });
    const types = await form.locator('select[name=campaignType] option').allInnerTexts();
    assert.deepEqual(types, ['No type', 'Product launch', 'Grand opening', 'Business introduction', 'Educational video', 'Event promotion', 'Business anniversary',
      'Community initiative', 'Special offer', 'New service announcement']);
    await form.getByLabel('Campaign name').fill(name);
    await form.locator('select[name=channel]').selectOption('instagram');
    await form.locator('select[name=campaignType]').selectOption('grand_opening');
    await form.getByLabel('Where the link should go (https)').fill('https://example.org/opening');
    await form.getByRole('button', { name: 'Create tracked link' }).click();
    const row = p.getByTestId('social-campaign').filter({ hasText: name });
    await row.waitFor();
    assert.match(await row.locator('td').first().innerText(), /Grand opening/i);

    await p.goto(WEB + '/portal/crm?tab=social&type=grand_opening');
    assert.equal(await p.getByTestId('social-campaign').filter({ hasText: name }).count(), 1);
    assert.equal(await p.locator('nav[aria-label="Campaign type"] a[aria-current="true"]').innerText(), 'Grand opening');
    await p.goto(WEB + '/portal/crm?tab=social&type=educational_video');
    assert.equal(await p.getByTestId('social-campaign').filter({ hasText: name }).count(), 0);
    if (!(await p.getByTestId('social-campaign').count())) assert.match(await p.locator('body').innerText(), /No campaigns of this type\./);

    await p.goto(WEB + '/portal/crm?tab=social&type=grand_opening');
    const mine = p.getByTestId('social-campaign').filter({ hasText: name });
    await mine.locator('select[name=campaignType]').selectOption('business_anniversary');
    await mine.getByRole('button', { name: 'Save' }).click();
    await mine.waitFor({ state: 'detached' });
    await p.goto(WEB + '/portal/crm?tab=social&type=business_anniversary');
    const moved = p.getByTestId('social-campaign').filter({ hasText: name });
    assert.equal(await moved.count(), 1);
    assert.match(await moved.locator('td').first().innerText(), /Business anniversary/i);
    await moved.locator('select[name=campaignType]').selectOption('none');
    await moved.getByRole('button', { name: 'Save' }).click();
    await moved.waitFor({ state: 'detached' });
    await p.goto(WEB + '/portal/crm?tab=social&type=none');
    const plain = p.getByTestId('social-campaign').filter({ hasText: name });
    assert.equal(await plain.count(), 1);
    assert.doesNotMatch(await plain.locator('td').first().innerText(), /anniversary|opening/i);
  } finally {
    await b.close();
  }
});
