// RR-81 (S25-0408): Add to my CRM on a Find me someone like this match opens the new CRM contact, linked to the business,
// with the matchmaker note on its timeline. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a match is added to the CRM from the matches page', async () => {
  const { h, cookie } = await adminSession();
  const me = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const list = (await (await fetch(API + '/v1/businesses?limit=50')).json()).businesses.filter(b => b.id !== me);
  let seed = null, match = null;
  for (const b of list) {
    const r = await (await fetch(API + `/v1/matchmaker/like-this?kind=business&id=${b.id}`, { headers: h })).json();
    const m = (r.matches ?? []).find(x => x.businessId !== me && x.actions.addToCrm);
    if (m) { seed = b; match = m; break; }
  }
  assert.ok(match, 'a member business with at least one match');
  const crm = API + `/v1/crm/${me}`;
  // Start clean so the button makes a new contact.
  // Other tests can link the same business by an inquiry or event sign-up, so clear those sources too.
  for (const src of ['matchmaker', 'storefront', 'event'])
    for (const c of (await (await fetch(crm + `/contacts?source=${src}&limit=200`, { headers: h })).json()).contacts.filter(c => c.linkedBusinessId === match.businessId))
      await fetch(crm + `/contacts/${c.id}/archive`, { method: 'POST', headers: h, body: JSON.stringify({ archived: true }) });
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/like-this?kind=business&id=${seed.id}`);
    const card = p.locator('article', { hasText: match.name });
    await card.getByTestId('add-to-crm').click();
    await p.waitForURL(/\/portal\/crm\?contact=[0-9a-f-]{36}/);
    const cid = new URL(p.url()).searchParams.get('contact');
    await p.getByTestId('contact-timeline').getByText(`Added from Find me someone like this: ${match.name}`).waitFor();
    const c = (await (await fetch(crm + `/contacts/${cid}`, { headers: h })).json()).contact;
    assert.equal(c.source, 'matchmaker'); assert.equal(c.linkedBusinessId, match.businessId);
  } finally { await b.close(); }
});
