// RR-227 (C21-0186): Spotlight results. A visitor reading a Spotlight story on /spotlight counts as a visit; a question sent from the
// Spotlight page counts as a question; the featured business sees both on its Interviews page and the office sees them on the Spotlight tab.
// Needs ADMIN_CRED and the development database (DEV_OWNER_DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const ym = n => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now() + Math.floor(Math.random() * 1000); const name = `${label} ${stamp}`; const email = `spotres-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: label, business: name, city: 'Dallas', industry: String(ind), services: 'Spotlight results test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Spotlight website test' }) })).status < 300);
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

test('a Spotlight story visit and question show as results for the business and the office', async () => {
  const { h, cookie } = await adminSession();
  const m = await memberBusiness(h, 'Spotlight Results');
  const held = new Set((await (await fetch(API + '/v1/spotlight/features/admin', { headers: h })).json()).features.filter(x => x.status !== 'withdrawn').map(x => x.month.slice(0, 7)));
  const month = [24, 23, 22, 21, 20, 19, 18, 17, 16].map(ym).find(x => !held.has(x)) ?? ym(24);
  const iv = (await (await fetch(API + `/v1/spotlight/interviews?businessId=${m.businessId}`, { headers: m.u })).json()).interviews[0].id;
  const HEAD = `${m.name} counts its readers`;
  const fr = await fetch(API + '/v1/spotlight/features', { method: 'POST', headers: h, body: JSON.stringify({ month, businessId: m.businessId, interviewId: iv, headline: HEAD, story: 'A family business that has roofed Dallas homes and offices for three decades.', allowMultiple: true }) });
  assert.equal(fr.status, 201, await fr.clone().text()); const fid = (await fr.json()).id;
  const db = new Client({ connectionString: DB }); await db.connect();
  const b = await chromium.launch();
  try {
    await db.query(`update spotlight_features set status = 'published', show_web = true, publish_at = now() where id = $1`, [fid]);
    const v = await b.newContext(); const vp = await v.newPage();
    await vp.goto(WEB + '/spotlight');
    const card = vp.getByTestId('spotlight-feature').filter({ hasText: HEAD });
    await card.waitFor();
    let views = 0;
    for (let i = 0; i < 20 && !views; i++) { await vp.waitForTimeout(300); views = (await db.query(`select count(*)::int n from page_views where kind = 'spotlight' and ref_id = $1`, [fid])).rows[0].n; }
    assert.equal(views, 1);
    const q = await fetch(API + '/v1/pages/inquiries', { method: 'POST', headers: { ...base, 'x-forwarded-for': '198.51.100.71' }, body: JSON.stringify({ featureId: fid, name: 'Results Guest', email: `results-${Date.now()}@example.org`, message: 'Do you inspect flat roofs in Plano?', consent: true }) });
    assert.equal(q.status, 202, await q.clone().text());

    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: m.tok, url: WEB }]); const p = await mc.newPage();
    await p.goto(WEB + '/portal/interviews');
    const row = p.getByTestId('spotlight-result').filter({ hasText: HEAD });
    await row.waitFor();
    assert.match(await row.innerText(), /1 visit \(1 in the last 7 days\) · 1 question · 0 deals won/);
    assert.match(await p.getByTestId('spotlight-results').innerText(), /Your own team is not counted/);
    // The business's own visit to its story is not counted.
    await p.goto(WEB + '/spotlight'); await p.getByTestId('spotlight-feature').filter({ hasText: HEAD }).waitFor(); await p.waitForTimeout(1500);
    assert.equal((await db.query(`select count(*)::int n from page_views where kind = 'spotlight' and ref_id = $1`, [fid])).rows[0].n, 1);

    const ac = await b.newContext(); await ac.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const ap = await ac.newPage();
    await ap.goto(WEB + '/portal/admin?tab=spotlight');
    const ar = ap.locator('.row').filter({ hasText: HEAD }).getByTestId('spotlight-admin-results');
    assert.match(await ar.innerText(), /1 visit, 1 question, 0 deals won/);
  } finally {
    await db.query(`update spotlight_features set status = 'withdrawn' where id = $1`, [fid]).catch(() => {});
    await db.end(); await b.close();
  }
});
