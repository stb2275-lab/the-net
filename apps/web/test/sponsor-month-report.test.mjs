// RR-145 (EIE-0467, EIE-0469, EIE-0475, EIE-0478, EIE-0481, EIE-0482): a visit to a current sponsor's profile page is counted; the office opens the
// sponsor's monthly report from the sponsor pipeline (Results) and picks another month; the sponsor business sees its own report on the
// Advertising tab. Counts only, Central months. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const pdf = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64');
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `${label} ${stamp}`; const email = `sp-month-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Report Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Commercial roofing and repair', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Monthly sponsor report test' }) })).status < 300);
  const lr = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(lr.status, 200, `member login: ${lr.status}`);
  const login = await lr.json();
  return { name, token: login.token, h: { ...base, authorization: `Bearer ${login.token}` }, biz: ap.business.id };
}

test('monthly sponsor report: sponsor page visits, office Results link, month picker, own report', async () => {
  const { h, cookie } = await adminSession();
  const sp = await memberBusiness(h, 'Month Report Roofing');
  const stamp = Date.now();
  const tier = await (await fetch(API + '/v1/spotlight/sponsors/tiers', { method: 'POST', headers: h, body: JSON.stringify({ key: `m${stamp}`.slice(0, 20), name: 'Report Gold', rank: 61, benefits: ['Recognition'] }) })).json();
  let appId = null; let adId = null;
  const b = await chromium.launch();
  try {
    const ap = await fetch(API + '/v1/spotlight/sponsors/applications', { method: 'POST', headers: sp.h, body: JSON.stringify({ businessId: sp.biz, tierId: tier.id }) });
    assert.equal(ap.status, 201, await ap.clone().text()); appId = (await ap.json()).id;
    const up = await (await fetch(API + `/v1/sponsorship/applications/${appId}/agreement`, { method: 'POST', headers: h, body: JSON.stringify({ title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf(appId) }) })).json();
    assert.equal((await fetch(API + `/v1/sponsorship/applications/${appId}/sign`, { method: 'POST', headers: sp.h, body: JSON.stringify({ fullName: 'Report Owner', title: 'Owner', agreementSha256: up.sha256, agree: true }) })).status, 200);
    assert.equal((await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approved', note: 'Approved' }) })).status, 200);
    const cur = await (await fetch(API + '/v1/spotlight/sponsors/current', { headers: base })).json();
    const slug = cur.sponsors.find(s => s.name === sp.name)?.slug;
    assert.ok(slug, 'the new sponsor is current');
    const tag = 'RR145 ' + stamp.toString(36);
    const ad = await fetch(API + '/v1/governance/ads', { method: 'POST', headers: sp.h, body: JSON.stringify({ sponsorName: sp.name, businessId: sp.biz, slot: 'products', headline: tag, targetUrl: 'https://example.org/rr145', startsOn: day(0), endsOn: day(3) }) });
    assert.equal(ad.status, 201, await ad.clone().text()); adId = (await ad.json()).id;
    assert.equal((await fetch(API + `/v1/governance/ads/${adId}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approved' }) })).status, 200);

    // A guest opens the sponsor profile page: one visit.
    const report = async () => (await (await fetch(API + `/v1/governance/ads/report?businessId=${sp.biz}`, { headers: h })).json());
    assert.equal((await report()).totals.sponsorPageVisits, 0);
    const g = await (await b.newContext()).newPage();
    await g.goto(WEB + `/sponsors/${slug}`);
    await g.getByTestId('sponsor-profile').waitFor();
    let n = 0; for (let i = 0; i < 20 && n === 0; i++) { await g.waitForTimeout(300); n = (await report()).totals.sponsorPageVisits; }
    assert.equal(n, 1, 'the guest visit is counted');
    await g.reload(); await g.waitForTimeout(1500);
    assert.equal((await report()).totals.sponsorPageVisits, 1, 'the same visitor counts once a day');

    // The office opens the report from the sponsor pipeline.
    const ac = await b.newContext(); await ac.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const a = await ac.newPage();
    await a.goto(WEB + '/portal/sponsors?view=office');
    const link = a.locator(`a[data-testid="sponsor-results-link"][href$="report=${sp.biz}"]`);
    assert.equal(await link.count(), 1, 'Results link in the pipeline');
    await link.click();
    await a.waitForURL(/tab=ads&report=/);
    const panel = a.getByTestId('sponsor-month-report');
    const text = await panel.innerText();
    assert.match(text, new RegExp(`Monthly sponsor report: ${sp.name}`));
    assert.match(text, /month to date/);
    assert.match(await panel.locator('[data-fig="Sponsor page visits"]').innerText(), /\b1\b/);
    assert.match(await panel.locator(`[data-testid="sponsor-month-placement"][data-ad="${adId}"]`).innerText(), new RegExp(`${tag}[\\s\\S]*0 seen · 0 clicks · 0 questions · 0 won deals`));
    assert.match(text, /Each deal counts once, for the placement they first asked through/);
    assert.match(text, /Only counts are shown, never names or email addresses/);
    const months = await panel.locator('select[name=month] option').evaluateAll(o => o.map(x => x.value));
    assert.equal(months.length, 12);
    await panel.locator('select[name=month]').selectOption(months[1]);
    await panel.getByRole('button', { name: 'Show' }).click();
    await a.waitForURL(new RegExp(`month=${months[1]}`));
    const prev = await a.getByTestId('sponsor-month-report').innerText();
    assert.doesNotMatch(prev, /month to date/);
    assert.match(prev, /No placements ran this month/);
    assert.match(await a.getByTestId('sponsor-month-report').locator('[data-fig="Sponsor page visits"]').innerText(), /\b0\b/);

    // The sponsor business sees its own report on the Advertising tab.
    const sc = await b.newContext(); await sc.addCookies([{ name: 'thenet_session', value: sp.token, url: WEB }]); const s = await sc.newPage();
    await s.goto(WEB + '/portal/governance?tab=ads');
    assert.match(await s.getByTestId('sponsor-month-report').innerText(), new RegExp(`Monthly sponsor report: ${sp.name}[\\s\\S]*${tag}`));
    // Another business's report is refused for a member.
    const other = await fetch(API + `/v1/governance/ads/report?businessId=${(await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id}`, { headers: sp.h });
    assert.equal(other.status, 403);
  } finally {
    await b.close();
    if (adId) await fetch(API + `/v1/governance/ads/${adId}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended' }) });
    if (appId) await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended', note: 'Report test cleanup' }) });
    await fetch(API + `/v1/admin/membership/complimentary/${sp.biz}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Report test cleanup' }) });
  }
});
