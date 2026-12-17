// RR-79 (S25-0425): on a CRM contact page a document is uploaded, listed, downloaded byte for byte, logged on the timeline
// and removed; a file of a type that is not allowed is refused with a message. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a contact keeps documents: upload, download, remove', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const crm = API + `/v1/crm/${biz}`;
  const ct = await (await fetch(crm + '/contacts', { method: 'POST', headers: h, body: JSON.stringify({ firstName: 'Docs', lastName: String(stamp) }) })).json();
  const cid = ct.contact.id;
  const pdf = Buffer.from(`%PDF-1.4\n% quote ${stamp}\n%%EOF\n`, 'latin1');
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); const sess = cookie.replace(/^thenet_session=/, '').split(';')[0];
    await ctx.addCookies([{ name: 'thenet_session', value: sess, url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/crm?contact=${cid}`);
    const panel = p.getByTestId('contact-documents');
    await panel.getByText('No documents for this contact.').waitFor();
    await panel.getByLabel('Document file').setInputFiles({ name: 'bad.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') });
    await panel.getByRole('button', { name: 'Upload' }).click();
    await p.getByText('Use an allowed document, image, spreadsheet or archive file type.').waitFor();
    await panel.getByLabel('Document title').fill(`Signed quote ${stamp}`);
    await panel.getByLabel('Document file').setInputFiles({ name: 'quote.pdf', mimeType: 'application/pdf', buffer: pdf });
    await panel.getByRole('button', { name: 'Upload' }).click();
    const row = p.getByTestId('contact-document').filter({ hasText: `Signed quote ${stamp}` });
    await row.waitFor();
    assert.match(await row.innerText(), /quote\.pdf/);
    await p.getByTestId('contact-timeline').getByText(`Document added: Signed quote ${stamp}`).waitFor();
    const href = await row.getByRole('link').getAttribute('href');
    const dl = await fetch(WEB + href, { headers: { cookie: `thenet_session=${sess}` }, redirect: 'manual' });
    assert.equal(dl.status, 200); assert.equal(dl.headers.get('content-type'), 'application/pdf');
    assert.ok(Buffer.from(await dl.arrayBuffer()).equals(pdf));
    await row.getByRole('button', { name: 'Remove' }).click();
    await p.getByTestId('contact-document').filter({ hasText: `Signed quote ${stamp}` }).waitFor({ state: 'detached' });
    const left = (await (await fetch(crm + `/documents?contactId=${cid}`, { headers: h })).json()).documents;
    assert.equal(left.length, 0);
  } finally { await b.close(); }
});
