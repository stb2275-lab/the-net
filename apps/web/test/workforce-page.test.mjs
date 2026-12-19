// Steven, 19 December 2026 (03:13 UTC): a tax credit workforce tab that explains second chance hiring and leads to the organizations that
// place these workers. The office keeps that list. Needs ADMIN_CRED (see admin-login.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('the workforce page explains the credit, the bond and the law, lists partners with sources, and the office adds and hides one', async () => {
  const { cookie } = await adminSession();
  const html = await (await fetch(WEB + '/workforce')).text();
  for (const id of ['wf-wotc', 'wf-bonding', 'wf-law', 'wf-partners', 'wf-steps', 'wf-sources']) assert.match(html, new RegExp(`data-testid="${id}"`));
  assert.match(html, /December 31, 2025/);
  assert.match(html, /800-695-6879/);
  assert.match(html, /142\.002/);
  assert.match(html, /Unlocking DOORS/);
  assert.match(html, /Checked December 19, 2026 at/);
  const home = await (await fetch(WEB + '/')).text();
  assert.match(home, /data-testid="home-programs"/);
  assert.match(home, /href="\/workforce"/);

  const name = `Test Second Chance Staffing ${Date.now()}`;
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext();
    await ctx.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]);
    const p = await ctx.newPage();
    await p.goto(WEB + '/portal/admin?tab=workforce');
    const f = p.locator('#wf-new');
    await f.locator('input[name="name"]').fill(name);
    await f.locator('select[name="kind"]').selectOption('staffing');
    await f.locator('input[name="what"]').fill('Places people coming home from prison in warehouse jobs.');
    await f.locator('input[name="sourceUrl"]').fill('https://example.org/about');
    await f.locator('input[name="checkedOn"]').fill('2026-12-19');
    await Promise.all([p.waitForURL(/[?&](ok|err)=/), f.getByRole('button', { name: 'Add' }).click()]);
    assert.doesNotMatch(p.url(), /err=/);
    assert.match(await (await fetch(WEB + '/workforce')).text(), new RegExp(name));
    await p.goto(WEB + '/portal/admin?tab=workforce');
    const row = p.locator('[data-testid="wf-admin-partner"]', { hasText: name });
    await row.locator('summary').click();
    await Promise.all([p.waitForURL(/[?&](ok|err)=/), row.getByRole('button', { name: 'Hide from the page' }).click()]);
    assert.doesNotMatch(await (await fetch(WEB + '/workforce')).text(), new RegExp(name));
  } finally { await b.close(); }
});
