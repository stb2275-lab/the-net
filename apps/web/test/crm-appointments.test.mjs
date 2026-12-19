// RR-114 (C21-0286, 0292, 0299, 0301, 0302; matching member app R-119): a member who sends an inquiry becomes a linked CRM contact. On that
// contact's page the owner sees the member record, adds an appointment in Central time, downloads its calendar file, marks it held, and
// finds it under Past and closed on the Appointments tab. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('an appointment with a member contact, its calendar file and the member record', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const person = `Appt Member ${stamp}`; const email = `appt-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: person, business: `Appt Fencing ${stamp}`, city: 'Dallas', industry: String(ind), services: 'Fencing', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === `Appt Fencing ${stamp}`);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Appointments website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const lname = `Fence quote service ${stamp}`;
  const l = await (await fetch(API + '/v1/listings', { method: 'POST', headers: h, body: JSON.stringify({ kind: 'service', name: lname, category: 'Consulting',
    description: 'A service used by the appointments test.', pricingMode: 'request', primaryAction: 'request_quote', businessId: biz }) })).json();
  assert.ok(l.id, JSON.stringify(l));
  try {
    assert.equal((await (await fetch(API + `/v1/listings/${l.id}/publish`, { method: 'POST', headers: h, body: JSON.stringify({ publish: true }) })).json()).status, 'published');
    const inq = await fetch(API + `/v1/ecosystem/listings/${l.id}/inquiries`, { method: 'POST', headers: u, body: JSON.stringify({ kind: 'inquiry', message: 'Could you quote a cedar fence?', fromBusinessId: ap.business.id, consent: true }) });
    assert.ok(inq.status < 300, await inq.clone().text());
    const contacts = (await (await fetch(API + `/v1/crm/${biz}/contacts?q=${encodeURIComponent(person)}`, { headers: h })).json()).contacts;
    const contact = contacts.find(c => c.linkedBusinessId === ap.business.id);
    assert.ok(contact, JSON.stringify(contacts.map(c => c.firstName)));
    const b = await chromium.launch();
    try {
      const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
      await p.goto(WEB + `/portal/crm?contact=${contact.id}`);
      const rec = p.getByTestId('member-record');
      assert.match(await rec.innerText(), /Membership: In good standing/);
      assert.match(await rec.innerText(), new RegExp(`${lname} \\(Inquiry, New,`));
      const form = p.locator('form', { has: p.getByRole('heading', { name: 'New appointment' }) });
      const title = `Site visit ${stamp}`;
      await form.getByLabel('Title').fill(title);
      await form.getByLabel('Date and time, Central').fill('2031-08-12T09:15');
      await form.getByLabel('Length in minutes').fill('45');
      await form.locator('select[name=mode]').selectOption('in_person');
      await form.getByLabel('Address or phone').fill('200 Elm St, Dallas');
      await form.getByRole('button', { name: 'Add appointment' }).click();
      const row = p.getByTestId('contact-appointments').getByTestId('appointment').filter({ hasText: title });
      await row.waitFor();
      assert.match(await row.innerText(), /August 12, 2031 at 9:15 AM Central · 45 minutes · In person · 200 Elm St, Dallas/);
      assert.match(await row.innerText(), /Scheduled/i);
      assert.match(await p.getByTestId('contact-timeline').innerText(), new RegExp(`Appointment scheduled: ${title}, August 12, 2031 at 9:15 AM Central, 45 minutes, in person, 200 Elm St, Dallas`));
      const href = await row.getByRole('link', { name: 'Calendar file' }).getAttribute('href');
      const ics = await (await c.request.get(WEB + href)).text();
      assert.match(ics, /DTSTART;TZID=America\/Chicago:20310812T091500/);
      assert.match(ics, /DTEND;TZID=America\/Chicago:20310812T100000/);
      await row.getByRole('button', { name: 'Mark Held' }).click();
      await p.getByTestId('contact-appointments').getByTestId('appointment').filter({ hasText: title }).getByRole('button', { name: 'Mark Held' }).waitFor({ state: 'detached' });
      assert.match(await p.getByTestId('contact-timeline').innerText(), new RegExp(`Appointment marked Held: ${title}`));
      await p.goto(WEB + '/portal/crm?tab=appointments');
      assert.equal(await p.getByTestId('appointment').filter({ hasText: title }).count(), 0);
      await p.getByRole('link', { name: 'Past and closed' }).click();
      await p.waitForURL(/when=past/);
      const past = p.getByTestId('appointment').filter({ hasText: title });
      assert.equal(await past.count(), 1);
      assert.match(await past.innerText(), new RegExp(person));
      assert.equal(await past.getByRole('button', { name: 'Mark Held' }).count(), 0);
    } finally {
      await b.close();
    }
  } finally {
    await fetch(API + `/v1/listings/${l.id}/publish`, { method: 'POST', headers: h, body: JSON.stringify({ publish: false }) });
    // Leave nothing that other tests could pick up: archive the linked contact and take the test business off the directory.
    for (const c of (await (await fetch(API + `/v1/crm/${biz}/contacts?source=storefront&limit=200`, { headers: h })).json()).contacts.filter(c => c.linkedBusinessId === ap.business.id))
      await fetch(API + `/v1/crm/${biz}/contacts/${c.id}/archive`, { method: 'POST', headers: h, body: JSON.stringify({ archived: true }) });
    await fetch(API + `/v1/admin/memberships/${ap.business.id}/suspend`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Appointments website test finished' }) });
  }
});
