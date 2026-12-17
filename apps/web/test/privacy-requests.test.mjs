// RR-63: a member files a privacy request in Settings, Account, confirms it with their password, member support completes it from the admin tab,
// and the member downloads the account data copy. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('a member asks for a copy of their data, confirms it, the office completes it and the member downloads it', async () => {
  const stamp = Date.now(); const email = `privacy-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71'; const name = `Privacy Member ${stamp}`;
  const reg = await fetch(API + '/v1/auth/register', { method: 'POST', headers: base, body: JSON.stringify({ email, password, displayName: name, client: 'web' }) });
  assert.equal(reg.status, 201, await reg.clone().text());
  const sess = (reg.headers.get('set-cookie') ?? '').match(/thenet_session=([^;]+)/)?.[1];
  assert.ok(sess, 'web session cookie');
  const { cookie } = await adminSession();
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: sess, url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + `/portal/settings?tab=account&v=${stamp}`);
    const panel = p.getByTestId('privacy-requests');
    await panel.getByLabel('Request').selectOption('export');
    await panel.getByLabel('Anything member support should know, optional').fill('Everything you hold about me');
    await panel.getByRole('button', { name: 'File request' }).click();
    await p.waitForURL(/ok=1/);
    const row = p.getByTestId('privacy-row').filter({ hasText: 'Copy of my account data' });
    await row.getByLabel('Confirm with your password').fill('not my password at all');
    await row.getByRole('button', { name: 'Confirm request' }).click();
    await p.locator('.flash.bad').waitFor();
    await p.goto(WEB + `/portal/settings?tab=account&v=${stamp}b`);
    await row.getByLabel('Confirm with your password').fill(password);
    await row.getByRole('button', { name: 'Confirm request' }).click();
    await p.waitForURL(/ok=1/);
    await row.getByRole('button', { name: 'Confirm request' }).waitFor({ state: 'detached' });
    assert.match(await row.innerText(), /confirmed/);

    const ac = await b.newContext(); await ac.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const ap = await ac.newPage();
    await ap.goto(WEB + `/portal/admin?tab=privacy&v=${stamp}`);
    const q = ap.getByTestId('privacy-review-row').filter({ hasText: name });
    assert.match(await q.innerText(), /confirmed by the member/);
    assert.match(await q.innerText(), /Everything you hold about me/);
    await q.getByLabel('Set status').selectOption('in_progress');
    await q.getByLabel('Note to the member').fill('Preparing your copy now');
    await q.getByRole('button', { name: 'Save' }).click();
    await ap.waitForURL(/ok=1/);
    await ap.goto(WEB + `/portal/admin?tab=privacy&v=${stamp}b`);
    await q.getByLabel('Set status').selectOption('completed');
    await q.getByLabel('Note to the member').fill('Your copy is ready to download');
    await q.getByRole('button', { name: 'Save' }).click();
    await ap.waitForURL(/ok=1/);
    await q.getByRole('button', { name: 'Save' }).waitFor({ state: 'detached' });

    await p.goto(WEB + `/portal/settings?tab=account&v=${stamp}c`);
    const link = row.getByTestId('privacy-download');
    const href = await link.getAttribute('href');
    const dl = await p.request.get(WEB + href);
    assert.equal(dl.status(), 200);
    assert.match(dl.headers()['cache-control'], /no-store/);
    const data = await dl.json();
    assert.equal(data.profile.email, email);
    assert.equal(data.profile.display_name, name);
    assert.equal((await ap.request.get(WEB + href)).status(), 404, 'only the member can download their copy');
  } finally { await b.close(); }
});
