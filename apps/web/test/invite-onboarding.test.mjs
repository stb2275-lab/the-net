// RR-117 (C21-0134, C21-0139; matching member app R-122): a member's invitation link and QR code with applications from the link and how
// many were approved; the office sees who invited the applicant and follows new members on the Onboarding tab; and a new member works
// through the getting started checklist on Home. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('invitation link and QR, invited by on the application, onboarding tab and the getting started checklist', async () => {
  const { h, cookie } = await adminSession();
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const biz = me.businesses[0];
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const before = await (await fetch(API + `/v1/onboarding/invite-link?businessId=${biz.id}`, { headers: h })).json();
  const stamp = Date.now(); const name = `Invited Pavers ${stamp}`; const email = `invited-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const b = await chromium.launch();
  let newBiz = null;
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/crm?tab=referral');
    const panel = p.getByTestId('invite-link');
    assert.match(await panel.innerText(), new RegExp(`/join\\?ref=${biz.slug}`));
    assert.equal(await panel.getByRole('button', { name: 'Copy link' }).count(), 1);
    const qr = await c.request.get(WEB + await panel.getByRole('link', { name: 'Download QR code (SVG)' }).getAttribute('href'));
    assert.equal(qr.status(), 200); assert.match(qr.headers()['content-type'], /image\/svg\+xml/); assert.match(await qr.text(), /^<svg/);
    assert.equal(await panel.getByTestId('invite-link-counts').innerText(), `${before.applications} ${before.applications === 1 ? 'application' : 'applications'} from your link, ${before.approved} approved`);

    const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: `Pat ${stamp}`, business: name, city: 'Dallas', industry: String(ind), services: 'Pavers and patios', attest: 'yes', ref: biz.slug }) });
    assert.equal(j.status, 201, await j.clone().text());
    await p.reload();
    assert.match(await p.getByTestId('invite-link-counts').innerText(), new RegExp(`^${before.applications + 1} applications? from your link, ${before.approved} approved$`));

    await p.goto(WEB + '/portal/admin?tab=applications');
    const card = p.locator('.panel', { has: p.getByRole('heading', { name: new RegExp(name) }) });
    assert.match(await card.getByTestId('invited-by').innerText(), new RegExp(`Invited by ${biz.name} \\(invitation link\\)`));
    const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
    newBiz = ap.business;
    assert.match(await card.getByTestId('app-unpaid').innerText(), /Not paid yet/);
    await card.getByLabel('Why it is free').selectOption('incubator');
    await card.getByLabel('Written reason').fill('Onboarding website test');
    await card.getByRole('button', { name: 'Approve as a free membership' }).click();
    await p.locator('.panel', { has: p.getByRole('heading', { name: new RegExp(name) }) }).waitFor({ state: 'detached' });
    await p.goto(WEB + '/portal/crm?tab=referral');
    assert.match(await p.getByTestId('invite-link-counts').innerText(), new RegExp(`, ${before.approved + 1} approved$`));

    await p.goto(WEB + '/portal/admin?tab=onboarding');
    const row = p.getByTestId('onboarding-row').filter({ hasText: name });
    assert.equal(await row.count(), 1);
    const cells = await row.locator('td').allInnerTexts();
    assert.deepEqual(cells.slice(2), ['Yes', 'No', 'No', 'No', 'No', '1 of 5', biz.name]);

    const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const mp = await mc.newPage();
    await mp.goto(WEB + '/portal');
    const gs = mp.getByTestId('dash-getting-started');
    assert.match(await gs.innerText(), /1 of 8 done \(13%\)/);
    assert.match(await mp.getByTestId('gs-profile').innerText(), /Done/i);
    assert.equal(await mp.getByTestId('gs-social').getByRole('link', { name: 'Do this' }).getAttribute('href'), '/portal/profile');
    await mp.goto(WEB + '/portal/profile');
    const form = mp.locator('form', { has: mp.getByTestId('social-links-form') });
    await form.getByLabel('Social links').fill(`https://www.linkedin.com/company/pavers-${stamp}, https://www.instagram.com/pavers${stamp}`);
    await form.getByRole('button', { name: 'Save social links' }).click();
    await mp.waitForURL(/ok=1/);
    await mp.goto(WEB + '/portal');
    assert.match(await mp.getByTestId('dash-getting-started').innerText(), /2 of 8 done \(25%\)/);
    assert.match(await mp.getByTestId('gs-social').innerText(), /Done/i);
    await mp.goto(WEB + `/m/${newBiz.slug}`);
    assert.equal(await mp.getByTestId('social-links').innerText(), 'linkedin.com · instagram.com');
  } finally {
    await b.close();
    if (newBiz) await fetch(API + `/v1/admin/memberships/${newBiz.id}/suspend`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Onboarding website test finished' }) });
  }
});
