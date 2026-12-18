// RR-106 (S25-0607): an administrator records a security incident on the admin tab Security incidents, adds a note that moves it to
// contained, and sees the note with the status change and the incident in the list. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('an administrator records a security incident and moves it to contained with a note', async () => {
  const { cookie } = await adminSession();
  const n = Date.now().toString(36);
  const title = `Suspicious sign ins ${n}`;
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=incidents');
    await p.getByLabel('Title').fill(title);
    await p.getByLabel('Category').selectOption('account_compromise');
    await p.getByLabel('Severity').first().selectOption('high');
    await p.getByLabel('Detected (Central time)').fill('2026-12-17T14:30');
    await p.getByLabel('What happened').fill('Sign ins to two accounts from an unknown country.');
    await p.getByLabel('People affected').fill('2');
    await p.getByRole('button', { name: 'Record incident' }).click();
    const detail = p.getByTestId('incident-detail');
    await detail.waitFor();
    const top = await detail.innerText();
    assert.match(top, new RegExp(title));
    assert.match(top, /Detected December 17, 2026 2:30 PM/);
    assert.match(top, /2 people affected/);
    await detail.getByLabel('Note').fill('Reset both passwords and signed the sessions out.');
    await detail.getByLabel('Change status to').selectOption('contained');
    await detail.getByRole('button', { name: 'Add note' }).click();
    await p.getByTestId('incident-note').first().waitFor();
    const note = await p.getByTestId('incident-note').first().innerText();
    assert.match(note, /Open to Contained/);
    assert.match(note, /Reset both passwords/);
    assert.match(await p.getByTestId('incident-detail').innerText(), /Contained December/);
    const row = p.getByTestId('incident').filter({ hasText: title });
    assert.match(await row.innerText(), /Contained/i);
    assert.match(await row.innerText(), /1 note/);
  } finally {
    await b.close();
  }
});
