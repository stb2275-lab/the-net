// RR-69: the pages that emails and notices link to exist: forgot and reset password, confirm email, staff invitation and moderation appeal.
// Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('password, email, invitation and appeal pages open and answer', async () => {
  const { cookie } = await adminSession();
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + '/login');
    await p.getByRole('link', { name: 'Forgot your password' }).click();
    await p.waitForURL(/\/forgot-password/);
    await p.getByLabel('Email address').fill(`nobody-${Date.now()}@example.org`);
    await p.getByRole('button', { name: 'Send me a reset link' }).click();
    await p.waitForURL(/ok=1/);
    await p.locator('.flash.ok', { hasText: 'If an account uses that address' }).waitFor();

    await p.goto(WEB + '/reset-password?token=' + 'x'.repeat(40));
    await p.getByLabel(/New password/).fill('Correct-Horse-Battery-99');
    await p.getByRole('button', { name: 'Save my new password' }).click();
    await p.locator('.flash.bad', { hasText: 'expired or was already used' }).waitFor();
    await p.goto(WEB + '/reset-password');
    assert.match(await p.getByTestId('reset-password').innerText(), /not complete/);

    await p.goto(WEB + '/verify-email?token=' + 'y'.repeat(40));
    await p.getByRole('button', { name: 'Confirm my email address' }).click();
    await p.locator('.flash.bad', { hasText: 'expired or was already used' }).waitFor();

    await p.goto(WEB + '/team/accept?token=' + 'z'.repeat(40));
    assert.equal(await p.getByRole('link', { name: 'Sign in to accept' }).getAttribute('href'), '/login?next=' + encodeURIComponent('/portal/team-accept?token=' + 'z'.repeat(40)));

    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const a = await c.newPage();
    await a.goto(WEB + '/team/accept?token=' + 'z'.repeat(40));
    await a.waitForURL(/\/portal\/team-accept\?token=z+/);
    await a.getByRole('button', { name: 'Accept the invitation' }).click();
    await a.locator('.flash.bad', { hasText: 'expired or was already used' }).waitFor();
    const r = await a.goto(WEB + '/portal/appeal/7f1d0c0e-4444-4444-8444-444444444444');
    assert.equal(r.status(), 200);
    await a.getByTestId('appeal').getByLabel(/Your statement/).waitFor();
    assert.equal((await a.goto(WEB + '/portal/appeal/not-an-id')).status(), 404);
  } finally { await b.close(); }
});
