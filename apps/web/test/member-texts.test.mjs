// Member texts in test mode (MT-0035 to MT-0040): the office creates a preview for an update or an upcoming event, sees matched, eligible and
// excluded counts with 0 sent, and members see their text preferences in Settings. Nothing is delivered. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('the office previews member texts in test mode and members see their text preferences', async () => {
  const { cookie } = await adminSession();
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/crm?tab=texts');
    assert.match(await p.locator('main').innerText(), /No SMS leaves THE NET/);
    const body = 'Texts test ' + Date.now();
    await p.getByLabel('Topic').selectOption('updates');
    await p.getByLabel('Audience').selectOption('all');
    await p.getByLabel('Text (up to 480 characters)').fill(body);
    await p.getByRole('button', { name: 'Create preview' }).click();
    await p.waitForURL(/ok=1/);
    const row = p.locator('.row', { hasText: body });
    await row.waitFor();
    assert.match(await row.innerText(), /\d+ matched · \d+ eligible · \d+ excluded · 0 sent/);
    await p.goto(WEB + '/portal/crm?tab=texts&v=event');
    await p.getByLabel('Audience').selectOption('event');
    assert.ok(await p.getByLabel('Upcoming event (if selected)').count());
    assert.ok(await p.getByText('Only people Going').count());
    await p.goto(WEB + '/portal/settings?tab=texts');
    const main = await p.locator('main').innerText();
    assert.match(main, /Member text preferences/);
    assert.match(main, /test-only/);
  } finally { await b.close(); }
});
