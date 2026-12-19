// RR-231 (C21-0362, V30I-0728, EIE-0606): the admin Data retention tab lists each short-lived record kind, shows how many records a
// trial period would remove, saves a period with a reason, and lists what is always kept. Nothing is removed by this test.
// Needs ADMIN_CRED and the development database (DEV_OWNER_DB) to put the settings back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';

test('the Data retention tab tries, saves and lists the kept records', async () => {
  const { h, cookie } = await adminSession();
  const db = new Client({ connectionString: DB }); await db.connect();
  const b = await chromium.launch();
  try {
    await db.query('update retention_policies set keep_days = null, reason = null');
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=retention');
    const rows = p.getByTestId('retention-row');
    assert.equal(await rows.count(), 4);
    for (const k of ['read_notifications', 'finished_messages', 'page_visits', 'ad_counts'])
      assert.match(await p.locator(`[data-testid="retention-row"][data-category="${k}"]`).innerText(), /Kept forever\./);
    const kept = await p.getByTestId('retention-kept').innerText();
    assert.match(kept, /Payments, dues and refunds/); assert.match(kept, /The audit log/);

    // Trial period: counts only.
    const trial = await (await fetch(API + '/v1/admin/retention?page_visits=500', { headers: h })).json();
    const want = trial.categories.find(x => x.category === 'page_visits').wouldRemove;
    await p.getByTestId('retention-try').locator('input[name="try_page_visits"]').fill('500');
    await p.getByTestId('retention-try').getByRole('button', { name: 'Show what would be removed' }).click();
    await p.waitForURL(/try_page_visits=500/);
    const pv = await p.locator('[data-testid="retention-row"][data-category="page_visits"]').innerText();
    assert.match(pv, new RegExp(`${want} records? older than 500 days would be removed now\\.`));
    assert.match(pv, /Kept forever\./);

    // Save a period with a reason.
    await p.goto(WEB + '/portal/admin?tab=retention');
    const ad = p.locator('[data-testid="retention-row"][data-category="ad_counts"]');
    await ad.locator('input[name="keepDays:n"]').fill('730');
    await ad.locator('input[name="reason"]').first().fill('Two years of placement counts is enough for sponsor reports');
    await ad.getByRole('button', { name: 'Save' }).click();
    await p.getByText('Retention setting saved.').waitFor();
    const after = await p.locator('[data-testid="retention-row"][data-category="ad_counts"]').innerText();
    assert.match(after, /Kept 730 days\./);
    assert.match(after, /Reason: Two years of placement counts/);
    assert.ok(await p.locator('[data-testid="retention-row"][data-category="ad_counts"]').getByRole('button', { name: 'Remove now' }).isVisible());
    const row = (await db.query("select keep_days from retention_policies where category = 'ad_counts'")).rows[0];
    assert.equal(row.keep_days, 730);
  } finally {
    await db.query('update retention_policies set keep_days = null, reason = null').catch(() => {});
    await db.end(); await b.close();
  }
});
