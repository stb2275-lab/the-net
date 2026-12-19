// RR-145 (EIE-0467, EIE-0469, EIE-0475, EIE-0478, EIE-0481, EIE-0482): monthly sponsor performance report. Sponsor profile page visits count once
// per visitor per Central day (own people and bots skipped); the month report adds placements seen, clicks and questions, sponsor page visits and
// questions, product views and product inquiries, and won deals credited once to the placement the person first asked through. Counts only.
// The business's owner reads its own; the office (ads.manage) reads any; other members cannot.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, uniq, type TestApp, type User, TEST_ENV } from './helpers.js';

let t: TestApp; let admin: User; let s: Awaited<ReturnType<typeof makeActiveMember>>; let other: Awaited<ReturnType<typeof makeActiveMember>>; let slug: string; let ad: string; let ad2: string;
const pdf = (x: string) => Buffer.from('%PDF-1.4\n% ' + x + '\n%%EOF').toString('base64');
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const UA = { 'user-agent': 'Mozilla/5.0 Analytics-Test' };
const seen = (ids: string[], ip: string, headers: Record<string, string> = UA) => t.app.inject({ method: 'POST', url: '/v1/governance/ads/impressions', headers, remoteAddress: ip, payload: { adIds: ids } });
const analytics = (u: User, biz: string) => t.app.inject({ method: 'GET', url: `/v1/governance/ads/analytics?businessId=${biz}`, headers: u.auth });

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  s = await makeActiveMember(t, admin, 'Monthly Sponsor Roofing'); other = await makeActiveMember(t, admin, 'Monthly Other Co');
  slug = (await sys('select slug from businesses where id = $1', [s.business.id])).rows[0].slug;
  const tr = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/tiers', headers: admin.auth, payload: { key: uniq('msr').replace(/[^a-z0-9_]/g, '').slice(0, 30), name: 'Gold', priceCents: 10000, interval: 'year', benefits: ['Recognition'] } });
  const ap = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/applications', headers: s.user.auth, payload: { businessId: s.business.id, tierId: tr.json().id } });
  const id = ap.json().id;
  const up = await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/agreement`, headers: admin.auth, payload: { title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf(id) } });
  await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/sign`, headers: s.user.auth, payload: { fullName: 'Owner Name', title: 'Owner', agreementSha256: up.json().sha256, agree: true } });
  expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/decision`, headers: admin.auth, payload: { decision: 'approved', note: 'Approved' } })).statusCode).toBe(200);
  const target = `https://${new URL(process.env.PUBLIC_WEB_URL ?? TEST_ENV.PUBLIC_WEB_URL).host}/sponsors/${slug}`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }); const later = new Date(Date.now() + 20 * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const c = await t.app.inject({ method: 'POST', url: '/v1/governance/ads', headers: s.user.auth, payload: { sponsorName: 'Monthly Sponsor Roofing', businessId: s.business.id, slot: 'products', headline: 'Roof checkups', targetUrl: target, startsOn: today, endsOn: later } });
  expect(c.statusCode, c.body).toBe(201); ad = c.json().id;
  const c2 = await t.app.inject({ method: 'POST', url: '/v1/governance/ads', headers: s.user.auth, payload: { sponsorName: 'Monthly Sponsor Roofing', businessId: s.business.id, slot: 'home', headline: 'Gutter cleaning', targetUrl: target, startsOn: today, endsOn: later } });
  expect(c2.statusCode, c2.body).toBe(201); ad2 = c2.json().id;
  for (const x of [ad, ad2]) expect((await t.app.inject({ method: 'POST', url: `/v1/governance/ads/${x}/review`, headers: admin.auth, payload: { decision: 'approved' } })).statusCode).toBe(200);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

const visit = (sl: string, ip: string, headers: Record<string, string> = UA) => t.app.inject({ method: 'POST', url: '/v1/pages/views', headers, remoteAddress: ip, payload: { kind: 'sponsor', slug: sl } });
const report = (u: User | null, biz: string, month?: string) => t.app.inject({ method: 'GET', url: `/v1/governance/ads/report?businessId=${biz}${month ? `&month=${month}` : ''}`, headers: u ? u.auth : {} });

describe('Monthly sponsor report', () => {
  it('counts sponsor page visits once per visitor per day, skipping bots, own people and pages that are not current sponsors', async () => {
    expect((await visit(slug, '10.145.0.1')).statusCode).toBe(204);
    await visit(slug, '10.145.0.1'); await visit(slug, '10.145.0.2');
    await visit(slug, '10.145.0.3', { 'user-agent': 'Googlebot/2.1' });
    expect((await t.app.inject({ method: 'POST', url: '/v1/pages/views', headers: { ...UA, ...s.user.auth }, remoteAddress: '10.145.0.4', payload: { kind: 'sponsor', slug } })).statusCode).toBe(204);
    const otherSlug = (await sys('select slug from businesses where id = $1', [other.business.id])).rows[0].slug;
    expect((await visit(otherSlug, '10.145.0.5')).statusCode).toBe(404);
    expect((await sys(`select count(*)::int n from page_views where business_id = $1 and kind = 'sponsor'`, [s.business.id])).rows[0].n).toBe(2);
  });

  it('gives the month figures, credits a won deal once, and is read by the business and the office only', async () => {
    await seen([ad, ad2], '10.145.1.1'); await seen([ad], '10.145.1.2');
    await t.app.inject({ method: 'GET', url: `/v1/governance/ads/${ad}/click`, headers: UA, remoteAddress: '10.145.1.1' });
    const member = await register(t, 'Monthly Prospect');
    const ask = (adId: string, ip: string, message: string) => t.app.inject({ method: 'POST', url: '/v1/pages/sponsor-inquiries', headers: member.auth, remoteAddress: ip,
      payload: { slug, adId, name: 'Rosa Prospect', email: 'rosa.prospect@example.org', message, consent: true } });
    expect((await ask(ad, '10.145.2.1', 'Can you check my roof after the hail?')).statusCode).toBe(202);
    expect((await ask(ad2, '10.145.2.2', 'Do you also clean gutters on two story homes?')).statusCode).toBe(202);
    const contact = (await sys('select crm_contact_id c from page_inquiries where ad_id = $1', [ad])).rows[0].c;
    const o = await t.app.inject({ method: 'POST', url: `/v1/crm/${s.business.id}/opportunities`, headers: s.user.auth, payload: { name: 'Roof repair', contactId: contact, valueCents: 420000 } });
    expect(o.statusCode, o.body).toBe(201);
    expect((await t.app.inject({ method: 'PATCH', url: `/v1/crm/${s.business.id}/opportunities/${(o.json().opportunity?.id ?? o.json().id)}`, headers: s.user.auth, payload: { stage: 'won' } })).statusCode).toBe(200);
    const l = await t.app.inject({ method: 'POST', url: '/v1/listings', headers: s.user.auth, payload: { kind: 'service', name: 'Hail roof check', category: 'Roofing',
      description: 'Roof check after hail with photos and a written report.', pricingMode: 'request', primaryAction: 'request_quote', businessId: s.business.id } });
    expect(l.statusCode, l.body).toBe(201);
    await t.app.inject({ method: 'POST', url: `/v1/listings/${l.json().id}/publish`, headers: s.user.auth, payload: { publish: true } });
    expect((await t.app.inject({ method: 'POST', url: `/v1/ecosystem/listings/${l.json().id}/guest-inquiries`, remoteAddress: '10.145.3.1',
      payload: { name: 'Guest Person', email: 'guest.person@example.org', message: 'Please quote a hail roof check.', consent: true } })).statusCode).toBe(202);

    const r = await report(s.user, s.business.id);
    expect(r.statusCode, r.body).toBe(200);
    const j = r.json();
    expect(j.months).toHaveLength(12); expect(j.month).toBe(j.months[0]); expect(j.partial).toBe(true);
    expect(j.from).toBe(`${j.month}-01`);
    expect(j.totals).toMatchObject({ impressions: 3, clicks: 1, inquiries: 2, sponsorPageVisits: 2, sponsorPageQuestions: 2, productInquiries: 1, conversions: 1, conversionValueCents: 420000 });
    const p1 = j.placements.find((x: { id: string }) => x.id === ad); const p2 = j.placements.find((x: { id: string }) => x.id === ad2);
    expect(p1).toMatchObject({ impressions: 2, clicks: 1, clickRatePct: 50, inquiries: 1, conversions: 1, conversionValueCents: 420000 });
    expect(p2).toMatchObject({ impressions: 1, clicks: 0, inquiries: 1, conversions: 0, conversionValueCents: 0 });
    expect(JSON.stringify(j)).not.toMatch(/rosa|guest\.person|example\.org/i);

    const prev = await report(s.user, s.business.id, j.months[1]);
    expect(prev.statusCode).toBe(200);
    expect(prev.json()).toMatchObject({ partial: false, totals: { impressions: 0, clicks: 0, sponsorPageVisits: 0, conversions: 0 } });
    expect((await report(s.user, s.business.id, '2001-01')).statusCode).toBe(400);
    expect((await report(other.user, s.business.id)).statusCode).toBe(403);
    expect((await report(admin, s.business.id)).statusCode).toBe(200);
    expect((await report(null, s.business.id)).statusCode).toBe(401);
  });
});
