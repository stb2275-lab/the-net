// RR-223 (Steven, 19 December 2026 12:06 UTC, "Sponsorship includes membership"): a company that is not a member signs up, skips the dues
// step, applies to sponsor, and when the office activates its agreement the member tools open for it. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const pdf = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64');

test('a company joins through a sponsor package without paying dues and gets the member tools when the office activates it', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  let tiers = (await (await fetch(API + '/v1/spotlight/sponsors/tiers', { headers: h })).json()).tiers;
  if (!tiers.length) {
    assert.equal((await fetch(API + '/v1/spotlight/sponsors/tiers', { method: 'POST', headers: h, body: JSON.stringify({ key: `m${stamp}`.slice(0, 20), name: 'Community sponsor', rank: 50, benefits: ['Recognition at events'] }) })).status, 201);
    tiers = (await (await fetch(API + '/v1/spotlight/sponsors/tiers', { headers: h })).json()).tiers;
  }
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const name = `Sponsor Bank ${stamp}`; const email = `spm-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Pat Banker', business: name, city: 'Dallas', industry: String(ind), services: 'Community banking', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const token = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const sh = { ...base, authorization: `Bearer ${token}` };
  const bizId = (await (await fetch(API + '/v1/auth/me', { headers: sh })).json()).businesses[0].id;
  const terms = `Sponsor membership terms ${stamp}: recognition at events, membership included for the term.`;
  let agreementId = ''; let appId = '';
  const b = await chromium.launch();
  try {
    const sc = await b.newContext(); await sc.addCookies([{ name: 'thenet_session', value: token, url: WEB }]); const s = await sc.newPage();
    const oc = await b.newContext(); await oc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const o = await oc.newPage();

    // The public sponsor page and the payment step both say the package includes membership.
    await s.goto(WEB + '/sponsors');
    assert.match(await s.getByTestId('sp-membership-included').innerText(), /Every sponsor package includes a paid membership/);
    await s.goto(WEB + '/join/pay');
    const instead = s.getByTestId('pay-sponsor-instead');
    assert.match(await instead.innerText(), /skip this step and apply to sponsor instead/);
    assert.equal(await instead.getByRole('link').getAttribute('href'), '/portal/sponsors');

    // Before activation the member tools stay closed, but the sponsor page is open and in the menu.
    await s.goto(WEB + '/portal/crm');
    assert.equal(await s.getByTestId('member-tool-closed').count(), 1);
    await s.goto(WEB + '/portal/sponsors');
    assert.equal(await s.getByTestId('member-tool-closed').count(), 0);
    assert.equal(await s.locator('#portal-nav').getByRole('link', { name: /^Sponsor/ }).count() > 0, true);

    // Application, signed agreement, approval and terms (the office side runs through the API).
    const ap = await (await fetch(API + '/v1/spotlight/sponsors/applications', { method: 'POST', headers: sh, body: JSON.stringify({ businessId: bizId, tierId: tiers[0].id, message: 'Our bank wants to support local owners' }) })).json();
    appId = ap.id; assert.ok(appId, JSON.stringify(ap));
    const up = await (await fetch(API + `/v1/sponsorship/applications/${appId}/agreement`, { method: 'POST', headers: h, body: JSON.stringify({ title: 'Sponsorship agreement', fileName: 'agreement.pdf', contentBase64: pdf('spm ' + stamp) }) })).json();
    assert.ok((await fetch(API + `/v1/sponsorship/applications/${appId}/sign`, { method: 'POST', headers: sh, body: JSON.stringify({ fullName: 'Pat Banker', title: 'Vice President', agreementSha256: up.sha256, agree: true }) })).status < 300);
    assert.ok((await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approved', note: 'Terms follow' }) })).status < 300);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
    const end = new Date(Date.parse(today + 'T00:00:00Z') + 90 * 864e5).toISOString().slice(0, 10);
    const of = await fetch(API + '/v1/spotlight/sponsors/agreements', { method: 'POST', headers: h, body: JSON.stringify({ applicationId: appId, startsOn: today, endsOn: end, amountCents: 0, slot: 'events', terms }) });
    assert.equal(of.status, 201, await of.clone().text()); agreementId = (await of.json()).id;
    assert.ok((await fetch(API + `/v1/spotlight/sponsors/agreements/${agreementId}/respond`, { method: 'POST', headers: sh, body: JSON.stringify({ decision: 'accept', attest: true }) })).status < 300);

    // The office activates from the desk and is told the membership came with it.
    await o.goto(WEB + `/portal/sponsors?view=office&v=${stamp}`);
    const card = o.locator('article', { hasText: terms });
    assert.match(await card.getByTestId('sp-activate-membership').innerText(), /activating starts one that runs through the last day of the agreement/);
    await card.locator('input[name="confirmed:b"]').check();
    await card.getByRole('button', { name: 'Activate sponsorship' }).click();
    await o.waitForURL(/ok=/);
    assert.match(await o.locator('body').innerText(), /Sponsorship activated\. The business has membership through the end of the agreement/);

    // The company now has the member tools, with no dues paid.
    await s.goto(WEB + `/portal/crm?v=${stamp}`);
    assert.equal(await s.getByTestId('member-tool-closed').count(), 0);
    await s.goto(WEB + `/portal?v=${stamp}`);
    assert.equal(await s.getByTestId('finish-joining').count(), 0);
    // Click test P4-W06: Membership and Settings says the membership comes with the sponsorship, with no dues or cancel controls.
    await s.goto(WEB + `/portal/settings?v=${stamp}`);
    assert.match(await s.getByTestId('membership-sponsored').innerText(), /Included with your .+ sponsorship through [A-Z][a-z]+ \d+, \d{4}/);
    assert.match(await s.getByTestId('membership-sponsored-change').innerText(), /comes with your sponsorship and ends with it/);
    assert.equal(await s.getByRole('button', { name: 'Cancel at period end' }).count(), 0);
    assert.equal(await s.getByRole('button', { name: 'Save membership type' }).count(), 0);
  } finally {
    await b.close();
    if (agreementId) await fetch(API + `/v1/spotlight/sponsors/agreements/${agreementId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Sponsor membership test cleanup' }) });
    if (appId) await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended', note: 'Sponsor membership test cleanup' }) });
  }
});
