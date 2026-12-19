// RR-127 (S25-0346): sponsor analytics. A placement seen (half on screen for one second, sent by the website) counts once per visitor per
// day; bots and placements not running are skipped. A business's managers see, per placement, seen, clicks, click rate, questions asked
// through the placement and deals won in their CRM with a person who asked, with value. Other members cannot read them (seen records follow the same read rule as clicks).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, uniq, type TestApp, type User, TEST_ENV } from './helpers.js';

let t: TestApp; let admin: User; let s: Awaited<ReturnType<typeof makeActiveMember>>; let other: Awaited<ReturnType<typeof makeActiveMember>>; let slug: string; let ad: string;
const pdf = (x: string) => Buffer.from('%PDF-1.4\n% ' + x + '\n%%EOF').toString('base64');
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const UA = { 'user-agent': 'Mozilla/5.0 Analytics-Test' };
const seen = (ids: string[], ip: string, headers: Record<string, string> = UA) => t.app.inject({ method: 'POST', url: '/v1/governance/ads/impressions', headers, remoteAddress: ip, payload: { adIds: ids } });
const analytics = (u: User, biz: string) => t.app.inject({ method: 'GET', url: `/v1/governance/ads/analytics?businessId=${biz}`, headers: u.auth });

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  s = await makeActiveMember(t, admin, 'Analytics Sponsor Plumbing'); other = await makeActiveMember(t, admin, 'Analytics Other Co');
  slug = (await sys('select slug from businesses where id = $1', [s.business.id])).rows[0].slug;
  const tr = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/tiers', headers: admin.auth, payload: { key: uniq('anl').replace(/[^a-z0-9_]/g, '').slice(0, 30), name: 'Gold', priceCents: 10000, interval: 'year', benefits: ['Recognition'] } });
  const ap = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/applications', headers: s.user.auth, payload: { businessId: s.business.id, tierId: tr.json().id } });
  const id = ap.json().id;
  const up = await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/agreement`, headers: admin.auth, payload: { title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf(id) } });
  await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/sign`, headers: s.user.auth, payload: { fullName: 'Owner Name', title: 'Owner', agreementSha256: up.json().sha256, agree: true } });
  expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/decision`, headers: admin.auth, payload: { decision: 'approved', note: 'Approved' } })).statusCode).toBe(200);
  const target = `https://${new URL(process.env.PUBLIC_WEB_URL ?? TEST_ENV.PUBLIC_WEB_URL).host}/sponsors/${slug}`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }); const later = new Date(Date.now() + 20 * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const c = await t.app.inject({ method: 'POST', url: '/v1/governance/ads', headers: s.user.auth, payload: { sponsorName: 'Analytics Sponsor Plumbing', businessId: s.business.id, slot: 'products', headline: 'Water heater checkups', targetUrl: target, startsOn: today, endsOn: later } });
  expect(c.statusCode, c.body).toBe(201); ad = c.json().id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Sponsor analytics', () => {
  it('counts a placement seen only while it runs, once per visitor per day, and never for bots', async () => {
    expect((await seen([ad], '10.127.0.1')).statusCode).toBe(204);
    expect((await sys('select count(*)::int n from ad_impressions where ad_id = $1', [ad])).rows[0].n).toBe(0);
    expect((await t.app.inject({ method: 'POST', url: `/v1/governance/ads/${ad}/review`, headers: admin.auth, payload: { decision: 'approved' } })).statusCode).toBe(200);
    await seen([ad], '10.127.0.1'); await seen([ad, ad], '10.127.0.1'); await seen([ad], '10.127.0.2');
    await seen([ad], '10.127.0.3', { 'user-agent': 'Googlebot/2.1' }); await seen([ad], '10.127.0.4', { 'user-agent': '' });
    expect((await sys('select count(*)::int n from ad_impressions where ad_id = $1', [ad])).rows[0].n).toBe(2);
    expect((await t.app.inject({ method: 'POST', url: '/v1/governance/ads/impressions', headers: UA, payload: { adIds: [] } })).statusCode).toBe(400);
  });

  it('shows seen, clicks, questions and won deals to the business, and only to it', async () => {
    await t.app.inject({ method: 'GET', url: `/v1/governance/ads/${ad}/click`, headers: UA, remoteAddress: '10.127.0.1' });
    const member = await register(t, 'Analytics Prospect');
    const q = await t.app.inject({ method: 'POST', url: '/v1/pages/sponsor-inquiries', headers: member.auth, remoteAddress: '10.127.9.9', payload: { slug, adId: ad, name: 'Ana Prospect', email: 'ana.prospect@example.org', message: 'Can you check my water heater?', consent: true } });
    expect(q.statusCode, q.body).toBe(202);
    const contact = (await sys('select crm_contact_id c from page_inquiries where ad_id = $1', [ad])).rows[0].c;
    const o = await t.app.inject({ method: 'POST', url: `/v1/crm/${s.business.id}/opportunities`, headers: s.user.auth, payload: { name: 'Water heater replacement', contactId: contact, valueCents: 185000 } });
    expect(o.statusCode, o.body).toBe(201);
    const w = await t.app.inject({ method: 'PATCH', url: `/v1/crm/${s.business.id}/opportunities/${(o.json().opportunity?.id ?? o.json().id)}`, headers: s.user.auth, payload: { stage: 'won' } });
    expect(w.statusCode, w.body).toBe(200);
    // a won deal with someone who did not ask through the placement does not count
    const o2 = await t.app.inject({ method: 'POST', url: `/v1/crm/${s.business.id}/opportunities`, headers: s.user.auth, payload: { name: 'Unrelated job', valueCents: 50000 } });
    await t.app.inject({ method: 'PATCH', url: `/v1/crm/${s.business.id}/opportunities/${(o2.json().opportunity?.id ?? o2.json().id)}`, headers: s.user.auth, payload: { stage: 'won' } });

    const r = await analytics(s.user, s.business.id);
    expect(r.statusCode, r.body).toBe(200);
    const p = r.json().placements.find((x: { id: string }) => x.id === ad);
    expect(p).toMatchObject({ headline: 'Water heater checkups', slot: 'products', status: 'approved', impressions: 2, clicks: 1, clickRatePct: 50, inquiries: 1, conversions: 1, conversionValueCents: 185000 });
    expect(r.json().totals).toMatchObject({ impressions: 2, clicks: 1, inquiries: 1, conversions: 1, conversionValueCents: 185000 });
    expect(Object.keys(r.json().definitions)).toEqual(['impressions', 'clicks', 'inquiries', 'conversions']);
    expect((await analytics(other.user, s.business.id)).statusCode).toBe(403);
    expect((await analytics(admin, s.business.id)).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: `/v1/governance/ads/analytics?businessId=${s.business.id}` })).statusCode).toBe(401);
  });

});
