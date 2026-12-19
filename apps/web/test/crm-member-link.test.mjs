// RR-218 (V30 0054): link a CRM contact to a member business by hand and start a Spotlight from it. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const ym = n => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now() + Math.floor(Math.random() * 1000); const name = `${label} ${stamp}`; const email = `spot-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Spotlight test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'CRM member link website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const iv = (await (await fetch(API + '/v1/spotlight/interviews', { method: 'POST', headers: u, body: JSON.stringify({ businessId: ap.business.id, preferredMonth: ym(2), topics: 'Our story in Dallas' }) })).json()).id;
  await fetch(API + `/v1/spotlight/interviews/${iv}`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' }) });
  await fetch(API + `/v1/spotlight/interviews/${iv}`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'recorded' }) });
  assert.equal((await fetch(API + `/v1/spotlight/interviews/${iv}`, { method: 'POST', headers: u, body: JSON.stringify({ action: 'consent' }) })).status, 200);
  const l = await (await fetch(API + '/v1/listings', { method: 'POST', headers: u, body: JSON.stringify({ businessId: ap.business.id, kind: 'service', name: 'Spotlight roof inspection', category: 'Roofing', description: 'Full roof inspection with a written report.', pricingMode: 'fixed', priceCents: 25000, primaryAction: 'request_quote' }) })).json();
  await fetch(API + `/v1/listings/${l.id}/publish`, { method: 'POST', headers: u, body: JSON.stringify({ publish: true }) });
  return { name, businessId: ap.business.id, u, tok };
}

test('a contact is linked by hand to a member business and a Spotlight is started from it, with the source kept for the office', async () => {
  const { h, cookie } = await adminSession();
  const m = await memberBusiness(h, 'Linked Roofing');
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const office = me.businesses[0];
  const c = await (await fetch(API + `/v1/crm/${office.id}/contacts`, { method: 'POST', headers: h, body: JSON.stringify({ firstName: 'Lee', lastName: `Linked ${Date.now()}`, allowDuplicate: true }) })).json();
  const contactId = c.contact.id;
  const b = await chromium.launch();
  let fid = null; const HEAD = `${m.name} from the CRM`;
  try {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); await ctx.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/crm?contact=${contactId}`);
    const panel = p.getByTestId('contact-member-link');
    assert.match(await panel.innerText(), /never guesses this from a name or email/);
    await panel.getByLabel('Find the member business').fill(m.name);
    await panel.getByRole('button', { name: 'Find' }).click();
    await p.getByTestId('member-link-option').filter({ hasText: m.name }).getByRole('button', { name: 'Link' }).click();
    await p.getByText('Linked to the member business.').waitFor();
    assert.match(await p.getByTestId('contact-member-link').innerText(), /Your team linked it by hand\./);
    await p.getByTestId('contact-start-spotlight').click();
    await p.waitForURL(/tab=spotlight/);
    assert.match(await p.getByTestId('spotlight-from-crm').innerText(), /never shown publicly/);
    const form = p.locator('form:has([data-testid="spotlight-panel"])');
    const held = new Set((await (await fetch(API + '/v1/spotlight/features/admin', { headers: h })).json()).features.filter(x => x.status !== 'withdrawn').map(x => x.month.slice(0, 7)));
    const month = [24, 23, 22, 21, 20, 19, 18, 17, 16].map(ym).find(x => !held.has(x));
    await form.locator('input[name="month"]').fill(month);
    await form.locator('select[name="interviewId"]').selectOption({ index: 1 }).catch(async () => form.locator('select[name="interviewId"]').selectOption({ index: 0 }));
    await form.locator('input[name="headline"]').fill(HEAD);
    await form.locator('textarea[name="story"]').fill('A family business that has roofed Dallas homes and offices for three decades.');
    await form.getByRole('button', { name: 'Save spotlight' }).click();
    await p.waitForURL(/ok=1/);
    const row = p.getByTestId('spotlight-row').filter({ hasText: HEAD });
    assert.match(await row.innerText(), new RegExp(`From the CRM of ${office.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.`));
    fid = (await (await fetch(API + '/v1/spotlight/features/admin', { headers: h })).json()).features.find(x => x.headline === HEAD)?.id ?? null;
    await p.goto(WEB + `/portal/crm?contact=${contactId}`);
    await p.getByTestId('contact-member-link').getByRole('button', { name: 'Remove this link' }).click();
    await p.getByText('Link removed.').waitFor();
    assert.match(await p.getByTestId('contact-member-link').innerText(), /Find the member business/i);
  } finally {
    await b.close();
    if (fid) await fetch(API + `/v1/spotlight/features/${fid}/status`, { method: 'POST', headers: h, body: JSON.stringify({ action: 'withdraw' }) });
    await fetch(API + `/v1/admin/membership/complimentary/${m.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
  }
});
