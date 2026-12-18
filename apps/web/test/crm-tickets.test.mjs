// RR-116 (C21-0296; matching member app R-121): the owner opens a support ticket on a contact's page, moves it along the allowed steps,
// adds a dated note, sees each change on the timeline, and finds it under the right filter on the Support tickets tab. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a support ticket on a contact: open, move, note, filter', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now();
  const cr = await (await fetch(API + `/v1/crm/${biz}/contacts`, { method: 'POST', headers: h, body: JSON.stringify({ firstName: 'Ticket', lastName: `Customer ${stamp}` }) })).json();
  const contactId = cr.contact?.id ?? cr.id;
  assert.ok(contactId, JSON.stringify(cr));
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + `/portal/crm?contact=${contactId}`);
    const form = p.locator('form', { has: p.getByRole('heading', { name: 'New support ticket' }) });
    const subject = `Replace broken gate latch ${stamp}`;
    await form.getByLabel('What the customer needs').fill(subject);
    await form.locator('select[name=priority]').selectOption('urgent');
    await form.locator('select[name=channel]').selectOption('phone');
    await form.getByLabel('Details').fill('Latch snapped after the storm');
    await form.getByRole('button', { name: 'Open ticket' }).click();
    const row = () => p.getByTestId('contact-tickets').getByTestId('ticket').filter({ hasText: subject });
    await row().waitFor();
    assert.match(await row().innerText(), /Open/i);
    assert.match(await row().innerText(), /Urgent priority/i);
    assert.match(await row().innerText(), /by Phone/);
    assert.match(await p.getByTestId('contact-timeline').innerText(), new RegExp(`Support ticket opened: ${subject} \\(Urgent priority, by Phone\\)`));
    assert.equal(await row().getByRole('button', { name: 'Close' }).count(), 0);
    await row().getByRole('button', { name: 'Waiting on customer' }).click();
    await row().getByRole('button', { name: 'Back to Open' }).waitFor();
    await row().getByText('Add a note').click();
    await row().getByLabel('Ticket note').fill('Ordered a new latch');
    await row().getByRole('button', { name: 'Save note' }).click();
    await row().getByTestId('ticket-notes').waitFor();
    assert.match(await row().getByTestId('ticket-notes').innerText(), /\d{4} at \d{1,2}:\d{2} [AP]M: Ordered a new latch/);
    await row().getByRole('button', { name: 'Resolve' }).click();
    await row().getByRole('button', { name: 'Close' }).waitFor();
    assert.match(await row().innerText(), /resolved \w+ \d{1,2}, \d{4}/);
    const tl = await p.getByTestId('contact-timeline').innerText();
    assert.match(tl, new RegExp(`Support ticket marked Waiting on customer: ${subject}`));
    assert.match(tl, new RegExp(`Support ticket note on ${subject}: Ordered a new latch`));
    assert.match(tl, new RegExp(`Support ticket marked Resolved: ${subject}`));
    await p.goto(WEB + '/portal/crm?tab=tickets');
    assert.equal(await p.getByTestId('ticket').filter({ hasText: subject }).count(), 0);
    await p.getByRole('link', { name: /^Resolved \(\d+\)$/ }).click();
    await p.waitForURL(/view=resolved/);
    const res = p.getByTestId('ticket').filter({ hasText: subject });
    assert.equal(await res.count(), 1);
    assert.match(await res.innerText(), new RegExp(`Customer ${stamp}`));
    await res.getByRole('button', { name: 'Close' }).click();
    await p.getByTestId('ticket').filter({ hasText: subject }).waitFor({ state: 'detached' });
    await p.getByRole('link', { name: /^Closed \(\d+\)$/ }).click();
    await p.waitForURL(/view=closed/);
    assert.equal(await p.getByTestId('ticket').filter({ hasText: subject }).count(), 1);
  } finally {
    await b.close();
    await fetch(API + `/v1/crm/${biz}/contacts/${contactId}/archive`, { method: 'POST', headers: h, body: JSON.stringify({ archived: true }) });
  }
});
