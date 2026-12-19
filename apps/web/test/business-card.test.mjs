// B-08 Digital business card in the browser: the owner sets the card and its audiences, a guest and a member scan it and neither sees hidden fields,
// the contact file holds only what the viewer may see, a member asks to exchange contacts, the owner approves and both CRMs get the contact, and
// turning off the link makes the card unreachable for everyone. Needs ADMIN_CRED (the preview member's business owns the card).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function memberBusiness(h) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Card Scanner Co ${stamp}`; const email = `card-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Card Scanner', business: name, city: 'Dallas', industry: String(ind), services: 'Card test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  // Contact exchange is for businesses in good standing: the office grants a free membership for the test and ends it afterwards.
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Business card website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}

test('a member business card shows each audience only its fields, exchanges contacts with approval, and turns off with its link', async () => {
  const { h, cookie } = await adminSession();
  const scanner = await memberBusiness(h);
  const stamp = Date.now(); const phone = `214-555-${String(stamp).slice(-4)}`; const email = `card-owner-${stamp}@example.org`; const address = `${stamp % 900 + 100} Elm St, Dallas TX`;
  const b = await chromium.launch();
  const ownerBiz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0];
  try {
    const oc = await b.newContext(); await oc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const o = await oc.newPage();
    const sc = await b.newContext(); await sc.addCookies([{ name: 'thenet_session', value: scanner.token, url: WEB }]); const s = await sc.newPage();
    const gc = await b.newContext({ acceptDownloads: true }); const g = await gc.newPage();

    // The owner reaches the card from the sidebar and sets the fields and audiences. A fresh link starts each run.
    await o.goto(WEB + '/portal');
    await o.getByRole('link', { name: 'Business Card' }).first().click();
    await o.waitForURL(/\/portal\/card/);
    const form = o.locator('form:has(input[name=personName])');
    await form.locator('input[name=personName]').fill('Preview Owner');
    await form.locator('input[name=personTitle]').fill('Founder');
    await form.locator('input[name=phone]').fill(phone);
    await form.locator('input[name=email]').fill(email);
    await form.locator('input[name=address]').fill(address);
    await form.locator('select[name=nameLevel]').selectOption('public');
    await form.locator('select[name=phoneLevel]').selectOption('members');
    await form.locator('select[name=emailLevel]').selectOption('exchange');
    await form.locator('select[name=addressLevel]').selectOption('hidden');
    await form.getByRole('button', { name: /Save card|Make my card/ }).click();
    await o.waitForURL(/ok=1/);
    await o.goto(WEB + '/portal/card');
    await o.locator('form:has(input[value=new])').getByRole('button', { name: 'Make a new link' }).click();
    await o.waitForURL(/ok=1/);
    const link = await o.locator('a[href^="/c/"]').first().getAttribute('href');
    assert.match(link, /^\/c\/[A-Za-z0-9_-]{24}$/);
    const preview = await o.locator('.grid.g3').textContent();
    assert.ok(preview.includes(phone) && preview.includes(email), 'preview shows member and exchange fields in their columns');
    const qr = await oc.request.get(WEB + `/api/card-qr?businessId=${ownerBiz.id}`);
    assert.equal(qr.status(), 200); assert.equal(qr.headers()['content-type'], 'image/png');

    // A guest scan: public fields only, and the contact file matches.
    await g.goto(WEB + link);
    const gt = await g.locator('.bcard').textContent();
    assert.ok(gt.includes('Preview Owner'));
    assert.ok(!gt.includes(phone) && !gt.includes(email) && !gt.includes(address), 'guest sees no hidden, member or exchange fields');
    const dl = g.waitForEvent('download'); await g.getByRole('link', { name: 'Save contact' }).click();
    const file = await (await dl).path(); const vcf = (await import('node:fs')).readFileSync(file, 'utf8');
    assert.ok(vcf.includes('FN:Preview Owner') && !vcf.includes(phone) && !vcf.includes(email));

    // A member scan: member fields, not exchange or hidden ones. Then the member asks to exchange contacts.
    await s.goto(WEB + link);
    const st = await s.locator('.bcard').textContent();
    assert.ok(st.includes(phone), 'member sees the members field');
    assert.ok(!st.includes(email) && !st.includes(address), 'member does not see exchange or hidden fields');
    const ex = s.locator('form:has(h2:text("Exchange contacts"))');
    await ex.locator('input[name=metAt]').fill('THE NET December mixer');
    await ex.getByRole('button', { name: 'Ask to exchange contacts' }).click();
    await s.waitForURL(/ok=1/);

    // The owner approves; the member then sees the exchange field, and both CRMs hold the contact.
    await o.goto(WEB + '/portal/card#exchanges');
    const row = o.locator(`tr:has-text("${scanner.name}")`);
    await row.getByRole('button', { name: 'Approve' }).click();
    await o.waitForURL(/ok=1/);
    await o.locator(`tr:has-text("${scanner.name}")`).getByText('saved in CRM').waitFor();
    await s.goto(WEB + link);
    const after = await s.locator('.bcard').textContent();
    assert.ok(after.includes(email) && !after.includes(address), 'after the exchange the member sees exchange fields, never the hidden address');
    const crm = await (await fetch(API + `/v1/crm/${scanner.businessId}/contacts?q=${encodeURIComponent('Preview Owner')}`, { headers: { ...base, authorization: `Bearer ${scanner.token}` } })).json();
    assert.ok(JSON.stringify(crm).includes(email), 'the card owner is saved in the member CRM');

    // Once the member's business is no longer in good standing, the exchange list names it without linking to a member page that would not open.
    const ended = await fetch(API + `/v1/admin/membership/complimentary/${scanner.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Business card website test, standing check' }) });
    assert.ok(ended.status < 300, await ended.text());
    await o.goto(WEB + '/portal/card?check=standing');
    const named = o.locator(`tr:has-text("${scanner.name}")`);
    assert.equal(await named.locator('a[href^="/m/"]').count(), 0, 'no link to a member page that is not live');

    // Turning off the link makes the card unreachable for guests and members.
    await o.goto(WEB + '/portal/card');
    await o.getByRole('button', { name: 'Turn off this link' }).click();
    await o.waitForURL(/ok=1/);
    for (const page of [g, s]) { const r = await page.goto(WEB + link); assert.equal(r.status(), 404); }
    assert.equal((await gc.request.get(WEB + `/api/card/${link.slice(3)}`)).status(), 404);
  } finally {
    await b.close();
    await fetch(API + '/v1/cards/mine/link', { method: 'POST', headers: h, body: JSON.stringify({ businessId: ownerBiz.id, action: 'new' }) });
    await fetch(API + `/v1/admin/membership/complimentary/${scanner.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Business card website test finished' }) }).catch(() => {});
  }
});
