// Settings > Account lists the members the signed-in member blocked and unblocks them (store review: members can manage blocks). Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('a blocked member is listed in Settings and can be unblocked there', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now(); const name = `Blocked Person ${stamp}`;
  const r = await fetch(API + '/v1/auth/register', { method: 'POST', headers: base, body: JSON.stringify({ email: `blocked-${stamp}@example.org`, password: 'Correct-Horse-Battery-71', displayName: name }) });
  const reg = await r.json(); const uid = reg.userId ?? reg.user?.id;
  assert.ok(uid, JSON.stringify(reg));
  assert.equal((await fetch(API + '/v1/social/block', { method: 'POST', headers: h, body: JSON.stringify({ userId: uid, block: true }) })).status, 200);
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/settings?tab=account');
    const panel = p.getByTestId('blocked-members');
    const row = panel.locator('.row', { hasText: name });
    await row.waitFor();
    await row.getByRole('button', { name: 'Unblock' }).click();
    await p.waitForLoadState('networkidle');
    const left = (await (await fetch(API + '/v1/social/blocks', { headers: h })).json()).blocks;
    assert.ok(!left.some(x => x.userId === uid), 'unblocked');
    await p.goto(WEB + '/portal/settings?tab=account&v=2');
    assert.ok(!(await p.getByTestId('blocked-members').innerText()).includes(name));
  } finally {
    await b.close();
    await fetch(API + '/v1/social/block', { method: 'POST', headers: h, body: JSON.stringify({ userId: uid, block: false }) });
  }
});
