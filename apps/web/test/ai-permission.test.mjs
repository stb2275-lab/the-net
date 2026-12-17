// RR-57 AI assistant permission, in the browser: Settings > Account shows who receives the data, gives permission and withdraws it; the AI agents page shows the same.
// Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a member gives and withdraws AI permission from Settings, and the agents page shows it', async () => {
  const { h, cookie } = await adminSession();
  const start = (await (await fetch(API + '/v1/agents/consent', { headers: h })).json()).given;
  if (start) await fetch(API + '/v1/agents/consent', { method: 'PUT', headers: h, body: JSON.stringify({ given: false }) });
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/settings?tab=account');
    const box = p.locator('[aria-label="AI assistant permission"]');
    assert.match(await box.innerText(), /sent to Anthropic/);
    assert.match(await box.innerText(), /Not given/i);
    await box.getByRole('button', { name: 'Allow sending to Anthropic' }).click();
    await p.waitForURL(/ok=1/);
    assert.equal((await (await fetch(API + '/v1/agents/consent', { headers: h })).json()).given, true);
    await p.goto(WEB + '/portal/agents');
    assert.equal(await p.locator('[data-ai-permission]').getAttribute('data-ai-permission'), 'given');
    await p.getByRole('button', { name: 'Withdraw permission' }).click();
    await p.waitForURL(/ok=1/);
    assert.equal((await (await fetch(API + '/v1/agents/consent', { headers: h })).json()).given, false);
  } finally {
    await b.close();
    if (start) await fetch(API + '/v1/agents/consent', { method: 'PUT', headers: h, body: JSON.stringify({ given: true }) });
  }
});
