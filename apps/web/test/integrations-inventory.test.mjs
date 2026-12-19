// RR-230 (V30I-0679): the System health tab lists every outside service from the redacted inventory, with whether its credentials are set,
// whether an emergency control pauses it, and that the connection was not checked. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('the System health tab shows the outside service inventory', async () => {
  const { h, cookie } = await adminSession();
  const inv = await (await fetch(API + '/v1/admin/integrations', { headers: h })).json();
  assert.ok(inv.integrations.length >= 7);
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=health');
    const panel = p.getByTestId('health-services');
    assert.match(await panel.innerText(), /Nothing here contacts a provider, so no connection is marked checked\./);
    for (const s of inv.integrations) {
      const row = panel.locator(`[data-testid="health-service"][data-key="${s.key}"]`);
      const txt = await row.innerText();
      assert.match(txt, new RegExp(s.label));
      assert.match(txt, s.configured ? /Credentials set/i : /No credentials/i);
      assert.equal(/Paused by an emergency control/i.test(txt), s.paused);
      assert.match(txt, /Connection not checked/);
    }
    assert.match(await panel.locator('[data-key="storage"]').innerText(), /File storage/);
  } finally { await b.close(); }
});
