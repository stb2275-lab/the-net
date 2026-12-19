// V30 port 0051: on the CRM Marketing tab an owner previews an email campaign against contacts who said yes, records it, and sees the
// message held with 0 sent. A contact without email permission is left out and named as such. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('preview and record a held campaign rehearsal from the CRM Marketing tab', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now();
  const s = await fetch(API + `/v1/crm/${biz}/settings`, { method: 'PUT', headers: h, body: JSON.stringify({ senderName: 'THE NET test sender', mailingAddress: '100 Example St, Dallas, TX 75201', timeZone: 'America/Chicago', smsStartHour: 8, smsEndHour: 21 }) });
  assert.ok(s.status < 300, await s.text());
  const mk = async (first, email, emailOk) => (await (await fetch(API + `/v1/crm/${biz}/contacts`, { method: 'POST', headers: h, body: JSON.stringify({ firstName: first, lastName: String(stamp), email, emailOk }) })).json());
  const yes = await mk('Rehearsalyes', `yes-${stamp}@example.test`, true); const no = await mk('Rehearsalno', `no-${stamp}@example.test`, false);
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/crm?tab=marketing');
    const panel = p.getByTestId('campaign-rehearsals');
    await panel.waitFor({ timeout: 90000 });
    await panel.getByLabel('Name for this campaign').fill(`Spring note ${stamp}`);
    await panel.getByLabel('Who it goes to').selectOption('selected');
    await panel.locator('summary').click();
    await panel.locator(`input[name="segment.contactIds:a"][value="${yes.id ?? yes.contact?.id}"]`).check();
    await panel.locator(`input[name="segment.contactIds:a"][value="${no.id ?? no.contact?.id}"]`).check();
    await panel.getByLabel('Subject, for email').fill('Spring update');
    await panel.getByLabel('Message, 480 characters at most for a text').fill('Our spring hours start Monday.');
    await panel.getByRole('button', { name: 'Preview who it reaches' }).click();
    await p.waitForLoadState('networkidle'); if (/err=/.test(p.url())) throw new Error('form error ' + decodeURIComponent(p.url()));
    const card = p.getByTestId('rehearsal').filter({ hasText: `Spring note ${stamp}` });
    await card.waitFor();
    assert.match(await card.innerText(), /2 matched · 1 can receive it · 0 held · 0 sent/);
    assert.match(await card.innerText(), /No permission for this channel: 1/);
    await card.getByRole('button', { name: 'Record and hold' }).click();
    await p.getByTestId('rehearsal').filter({ hasText: `Spring note ${stamp}` }).filter({ hasText: /Recorded and held/i }).waitFor();
    assert.match(await p.getByTestId('rehearsal').filter({ hasText: `Spring note ${stamp}` }).innerText(), /1 held · 0 sent/);
  } finally { await b.close(); }
});
