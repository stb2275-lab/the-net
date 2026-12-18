// RR-107 (S25-0608): the admin console tab System health shows what the API reports: overall status and attention lines, migrations applied,
// every background job queue with the ones behind marked, outgoing messages and the outside service settings. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('an administrator sees system health on the admin console, matching the API', async () => {
  const { h, cookie } = await adminSession();
  const api = await (await fetch(API + '/v1/admin/system-health', { headers: h })).json();
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=health');
    const sum = await p.getByTestId('health-summary').innerText();
    assert.match(sum, api.status === 'ok' ? /Everything checked is working/i : /Needs attention/i);
    assert.match(sum, new RegExp(`Latest migration ${api.migrations.latest}`));
    assert.match(sum, new RegExp(String(api.migrations.applied)));
    assert.match(sum, api.audit.intact ? /Intact/i : /Broken at entry/i);
    for (const j of api.jobs.filter(x => ['outbox.deliver', 'reports.monthly'].includes(x.name))) {
      const row = await p.getByTestId(`job-${j.name}`).innerText();
      assert.match(row, new RegExp(`^${j.name.replace('.', '\\.')}`));
      assert.equal(/Behind/i.test(row), j.behind);
    }
    if (api.attention.length) assert.match(await p.getByTestId('health-attention').innerText(), new RegExp(api.attention[0].slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    const svc = await p.getByTestId('health-services').innerText();
    assert.match(svc, /Card payments/);
    assert.match(svc, /Email and texts/);
    assert.match(await p.getByTestId('health-messages').innerText(), new RegExp(`${api.messages.queued} queued`));
  } finally {
    await b.close();
  }
});
