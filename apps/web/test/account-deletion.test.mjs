// Account deletion request (Prompt 16 and the app stores' in-app deletion rule): a member asks from Settings, their other sessions end,
// they can cancel and ask again, and an administrator completes it from the Account deletion tab. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('a member asks to delete their account from Settings and the office completes it', async () => {
  const stamp = Date.now(); const email = `leaving-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const reg = await fetch(API + '/v1/auth/register', { method: 'POST', headers: base, body: JSON.stringify({ email, password, displayName: `Leaving Member ${stamp}`, client: 'web' }) });
  assert.equal(reg.status, 201, await reg.clone().text());
  const sess = (reg.headers.get('set-cookie') ?? '').match(/thenet_session=([^;]+)/)?.[1];
  assert.ok(sess, 'web session cookie');
  const phone = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  assert.ok(phone);
  const { cookie } = await adminSession();
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: sess, url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/settings?tab=account');
    const box = p.getByTestId('delete-account');
    await box.waitFor();
    assert.match(await box.innerText(), /stay with the business/);
    await box.locator('input[name="reason"]').fill('Moving away');
    await box.getByLabel(/I want my account deleted/).check();
    await box.getByRole('button', { name: 'Ask to delete my account' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.getByTestId('delete-account').innerText(), /Deletion requested[\s\S]*Moving away[\s\S]*Waiting for the office/i);
    assert.equal((await fetch(API + '/v1/auth/me', { headers: { ...base, authorization: `Bearer ${phone}` } })).status, 401, 'the phone session ended');
    await p.goto(WEB + '/portal/settings?tab=account&step=cancel');
    await p.getByRole('button', { name: 'Cancel my deletion request' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.getByTestId('delete-account').innerText(), /You cancelled your last request/);
    await p.goto(WEB + '/portal/settings?tab=account&step=again');
    await p.getByTestId('delete-account').getByLabel(/I want my account deleted/).check();
    await p.getByRole('button', { name: 'Ask to delete my account' }).click();
    await p.waitForURL(/ok=1/);

    const ac = await b.newContext(); await ac.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const ap = await ac.newPage();
    await ap.goto(WEB + '/portal/admin?tab=deletions');
    const row = ap.getByTestId('deletion-row').filter({ hasText: email });
    await row.waitFor();
    assert.match(await row.innerText(), /from the website/);
    await row.locator('input[name="note"]').fill('Done at the member\'s request');
    await row.getByLabel(/Remove this person/).check();
    await row.getByRole('button', { name: 'Complete deletion' }).click();
    await ap.waitForURL(/ok=1/);
    await ap.goto(WEB + '/portal/admin?tab=deletions&status=completed');
    assert.match(await ap.getByTestId('deletion-queue').innerText(), /Former member[\s\S]*Done at the member's request/);
    await p.goto(WEB + '/portal/settings?tab=account&after=1');
    await p.waitForURL(/\/login/);
    const again = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'web' }) });
    assert.equal(again.status, 401);
  } finally { await b.close(); }
});
