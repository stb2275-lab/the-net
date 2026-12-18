// RR-172 (LP-0052): each current sponsor tells members what it buys, how to get on its vendor list, its contact (name, title, direct line)
// and its programs link. Members read it only while the business is a current sponsor; only the owner and managers of that business write it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let s: Awaited<ReturnType<typeof makeActiveMember>>; let other: Awaited<ReturnType<typeof makeActiveMember>>;
const pdf = (x: string) => Buffer.from('%PDF-1.4\n% ' + x + '\n%%EOF').toString('base64');
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); s = await makeActiveMember(t, admin, 'Vendor Sponsor Co'); other = await makeActiveMember(t, admin, 'Vendor Seller Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

async function makeSponsor() {
  const tr = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/tiers', headers: admin.auth, payload: { key: 'vendor_test', name: 'Silver', priceCents: 5000, interval: 'year', benefits: [] } });
  expect(tr.statusCode, tr.body).toBe(201);
  const ap = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/applications', headers: s.user.auth, payload: { businessId: s.business.id, tierId: tr.json().id } });
  expect(ap.statusCode, ap.body).toBe(201); const id = ap.json().id;
  const up = await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/agreement`, headers: admin.auth, payload: { title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf(id) } });
  expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/sign`, headers: s.user.auth, payload: { fullName: 'Owner Name', title: 'Owner', agreementSha256: up.json().sha256, agree: true } })).statusCode).toBe(200);
  expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/decision`, headers: admin.auth, payload: { decision: 'approved', note: 'Approved' } })).statusCode).toBe(200);
  return id;
}
const body = { buys: 'Office supplies, catering and commercial cleaning.', vendorSteps: 'Register on our supplier portal and send a W-9.', contactName: 'Dana Buyer', contactTitle: 'Procurement Manager', contactPhone: '214-555-0142', programsUrl: 'https://example.org/suppliers' };

describe('sponsor vendor details', () => {
  it('only the business sets its own, members read it while it is a current sponsor, and a blank field clears', async () => {
    const put = (h: any, p: any) => t.app.inject({ method: 'PUT', url: `/v1/spotlight/sponsors/vendor-info/${s.business.id}`, headers: h, payload: p });
    expect((await put(other.user.auth, body)).statusCode).toBe(403);
    expect((await put(s.user.auth, { ...body, programsUrl: 'http://example.org' })).statusCode).toBe(400);
    expect((await put(s.user.auth, body)).statusCode).toBe(200);
    const mine = (await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/vendor-info/${s.business.id}`, headers: s.user.auth })).json();
    expect(mine.currentSponsor).toBe(false); expect(mine.vendor).toMatchObject(body);
    const list0 = (await t.app.inject({ method: 'GET', url: '/v1/spotlight/sponsors/vendor-list', headers: other.user.auth })).json();
    expect(list0.sponsors.find((x: any) => x.businessId === s.business.id)).toBeUndefined();
    // Row-level rule: not a current sponsor, so another member cannot read the row directly either.
    const assoc = (await t.db.system(q => q.query("select id from associations where slug = 'the-net'"))).rows[0].id;
    const direct = () => t.db.tx({ associationId: assoc, userId: other.user.id, mfa: false }, q => q.query('select count(*)::int n from sponsor_vendor_info where business_id = $1', [s.business.id]));
    expect((await direct()).rows[0].n).toBe(0);

    const appId = await makeSponsor();
    const list = (await t.app.inject({ method: 'GET', url: '/v1/spotlight/sponsors/vendor-list', headers: other.user.auth })).json();
    expect(list.sponsors.find((x: any) => x.businessId === s.business.id)).toMatchObject({ name: 'Vendor Sponsor Co', tier: 'Silver', vendor: body });
    expect((await direct()).rows[0].n).toBe(1);
    expect((await t.app.inject({ method: 'GET', url: '/v1/spotlight/sponsors/vendor-list' })).statusCode).toBe(401);

    const { programsUrl, ...rest } = body;
    expect((await put(s.user.auth, rest)).json().vendor.programsUrl).toBeNull();

    expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${appId}/decision`, headers: admin.auth, payload: { decision: 'ended', note: 'Term over' } })).statusCode).toBe(200);
    expect((await direct()).rows[0].n).toBe(0);
  });
});
