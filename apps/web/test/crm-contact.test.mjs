// RR-71: a CRM contact opens on its own page (/portal/crm?contact=<id>) from the contact list: edit details and permissions,
// log an activity that shows on the timeline, add a follow-up task and mark it done; the contact's deals show. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a contact page edits details, logs activity and works its tasks', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const crm = API + `/v1/crm/${biz}`;
  const ct = await (await fetch(crm + '/contacts', { method: 'POST', headers: h, body: JSON.stringify({ firstName: 'Detail', lastName: String(stamp), email: `detail${stamp}@example.org`, emailOk: true, source: 'manual' }) })).json();
  const cid = ct.contact?.id ?? ct.id;
  await fetch(crm + '/opportunities', { method: 'POST', headers: h, body: JSON.stringify({ name: `Detail deal ${stamp}`, contactId: cid, valueCents: 250000 }) });
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/crm?q=${stamp}`);
    await p.getByTestId('contact-link').filter({ hasText: `Detail ${stamp}` }).click();
    await p.waitForURL(new RegExp(`contact=${cid}`));
    const page = p.getByTestId('crm-contact');
    assert.match(await page.innerText(), new RegExp(`Detail deal ${stamp}`));
    await page.getByLabel('Job title').fill('Office manager');
    await page.getByLabel('This person agreed to receive email').uncheck();
    await page.getByLabel('This person agreed to receive texts').check();
    await page.getByRole('button', { name: 'Save contact' }).click();
    await p.waitForURL(/ok=1/);
    const c1 = (await (await fetch(crm + `/contacts/${cid}`, { headers: h })).json()).contact;
    assert.equal(c1.title, 'Office manager'); assert.equal(c1.emailOk, false); assert.equal(c1.smsOk, true); assert.equal(c1.lastName, String(stamp));
    await page.getByLabel('Kind').selectOption('call');
    await page.getByLabel('What happened').fill(`Called about the quote ${stamp}`);
    await page.getByRole('button', { name: 'Log it' }).click();
    await p.waitForURL(/ok=1/);
    await p.getByTestId('contact-timeline').getByText(`Called about the quote ${stamp}`).waitFor();
    await p.getByLabel('Task', { exact: true }).fill(`Send revised quote ${stamp}`);
    await p.getByRole('button', { name: 'Add task' }).click();
    await p.waitForURL(/ok=1/);
    const row = p.getByTestId('contact-tasks').locator('.row', { hasText: `Send revised quote ${stamp}` });
    await row.getByRole('button', { name: 'Done' }).click();
    await p.waitForURL(/ok=1/);
    // The row's own Done button also reads "Done", so wait for the button to go, which happens once the task is done.
    await p.getByTestId('contact-tasks').locator('.row', { hasText: `Send revised quote ${stamp}` }).getByRole('button', { name: 'Done' }).waitFor({ state: 'detached' });
    const c2 = await (await fetch(crm + `/contacts/${cid}`, { headers: h })).json();
    assert.equal(c2.tasks.find(t => t.title === `Send revised quote ${stamp}`).status, 'done');
    // A contact link that is not complete says so.
    await p.goto(WEB + '/portal/crm?contact=abc');
    await p.getByText('This contact link is not complete.').waitFor();
  } finally { await b.close(); }
});
