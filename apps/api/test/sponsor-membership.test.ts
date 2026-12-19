// RR-223 (Steven, 19 December 2026 12:06 UTC, "Sponsorship includes membership"): a company that is not a member applies to sponsor,
// signs, accepts the terms, and when the office records payment and activates the agreement its membership becomes active, tied to the
// agreement. The membership ends with the agreement. A business already paying dues keeps its own membership.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeBusiness, register, type TestApp, type User } from './helpers.js';
import { endExpiredSponsorships } from '../src/routes/v1/sponsor-agreements.js';

let t: TestApp; let admin: User; let tier = ''; let dbToday = '';
const n = Math.random().toString(36).slice(2, 7);
const spn = (u: User, method: string, path: string, payload?: any) => t.app.inject({ method: method as any, url: '/v1/spotlight/sponsors' + path, headers: u.auth, payload });
const sp = (u: User, method: string, path: string, payload?: any) => t.app.inject({ method: method as any, url: '/v1/sponsorship' + path, headers: u.auth, payload });
const pdf = (s: string) => Buffer.from('%PDF-1.4\n% ' + s + '\n%%EOF').toString('base64');
const future = (d: number) => new Date(Date.parse(dbToday + 'T00:00:00Z') + d * 864e5).toISOString().slice(0, 10);
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  dbToday = (await sys("select (now() at time zone 'America/Chicago')::date::text d")).rows[0].d;
  const r = await spn(admin, 'POST', '/tiers', { key: 'pkg_' + n, name: 'Community ' + n, priceCents: 50000, interval: 'year', benefits: ['Recognition'], deliverablesTemplate: ['Logo on the sponsor page'] });
  expect(r.statusCode, r.body).toBe(201); tier = r.json().id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

async function sponsorThrough(u: User, biz: string, endsIn = 60) {
  const ap = await spn(u, 'POST', '/applications', { businessId: biz, tierId: tier, message: 'Our bank wants to support local owners' });
  expect(ap.statusCode, ap.body).toBe(201); const appId = ap.json().id;
  const up = await sp(admin, 'POST', `/applications/${appId}/agreement`, { title: 'Sponsorship agreement', fileName: 'agreement.pdf', contentBase64: pdf('agreement ' + appId) });
  expect(up.statusCode, up.body).toBe(201);
  const sg = await sp(u, 'POST', `/applications/${appId}/sign`, { fullName: 'Pat Banker', title: 'Vice President', agreementSha256: up.json().sha256, agree: true });
  expect(sg.statusCode, sg.body).toBe(200);
  expect((await sp(admin, 'POST', `/applications/${appId}/decision`, { decision: 'approved', note: 'Terms follow' })).statusCode).toBe(200);
  const of = await spn(admin, 'POST', '/agreements', { applicationId: appId, startsOn: dbToday, endsOn: future(endsIn), amountCents: 50000, slot: 'directory_footer', terms: 'Annual community sponsorship with membership included.' });
  expect(of.statusCode, of.body).toBe(201); const id = of.json().id;
  const ac = await spn(u, 'POST', `/agreements/${id}/respond`, { decision: 'accept', attest: true });
  expect(ac.statusCode, ac.body).toBe(200);
  expect((await spn(admin, 'POST', `/agreements/${id}/receipt`, { reference: 'Wire ' + id.slice(0, 6), amountCents: 50000, confirmed: true })).statusCode).toBe(200);
  return id;
}
const tools = async (u: User) => (await t.db.tx({ userId: u.id, mfa: false, associationId: (await sys("select id from associations where slug='the-net'")).rows[0].id }, s => s.query('select app.member_tools_ok() ok'))).rows[0].ok;

describe('Sponsorship includes membership', () => {
  it('a company with a waiting application becomes a member when its agreement is activated, and stops when it ends', async () => {
    const u = await register(t, 'Bank Contact ' + n); const b = await makeBusiness(t, u, 'Lone Star Bank ' + n);
    const appl = await t.app.inject({ method: 'POST', url: '/v1/membership/applications', headers: u.auth, payload: { businessId: b.id, attest: true } });
    expect(appl.statusCode, appl.body).toBe(201);
    expect(await tools(u)).toBe(false);
    const id = await sponsorThrough(u, b.id);
    const act = await spn(admin, 'POST', `/agreements/${id}/activate`, { confirmed: true });
    expect(act.statusCode, act.body).toBe(200); expect(act.json().membership).toBe('covered');
    const m = (await sys('select status, sponsor_agreement_id, paid_through::text pt from memberships where business_id = $1', [b.id])).rows[0];
    expect(m).toMatchObject({ status: 'active', sponsor_agreement_id: id, pt: future(60) });
    const a = (await sys('select status, pay_outside_note from membership_applications where id = $1', [appl.json().applicationId])).rows[0];
    expect(a).toMatchObject({ status: 'approved', pay_outside_note: 'Dues are included in the sponsorship package' });
    expect(await tools(u)).toBe(true);
    // Click test P4-W06: the member's own status says the membership comes with the sponsorship.
    const st = (await t.app.inject({ method: 'GET', url: `/v1/membership/status?businessId=${b.id}`, headers: u.auth })).json().membership;
    expect(st.sponsorship).toEqual({ tier: expect.any(String), endsOn: future(60) });
    const note = (await sys(`select title from notifications where user_id = $1 and title like 'Your sponsorship has been activated%'`, [u.id])).rows[0];
    expect(note.title).toBe('Your sponsorship has been activated, and your membership with it');
    expect((await spn(admin, 'POST', `/agreements/${id}/end`, { reason: 'Sponsor asked to stop early' })).statusCode).toBe(200);
    expect((await sys('select status, sponsor_agreement_id from memberships where business_id = $1', [b.id])).rows[0]).toMatchObject({ status: 'expired', sponsor_agreement_id: null });
    expect(await tools(u)).toBe(false);
    expect((await sys(`select count(*)::int c from notifications where user_id = $1 and title = 'The membership that came with your sponsorship has ended'`, [u.id])).rows[0].c).toBe(1);
  });
  it('a company with no application at all is approved and covered; the membership ends with the term', async () => {
    const u = await register(t, 'Utility Contact ' + n); const b = await makeBusiness(t, u, 'North Texas Power ' + n);
    const id = await sponsorThrough(u, b.id, 5);
    expect((await spn(admin, 'POST', `/agreements/${id}/activate`, { confirmed: true })).json().membership).toBe('covered');
    expect((await sys(`select count(*)::int c from membership_applications where business_id = $1 and status = 'approved'`, [b.id])).rows[0].c).toBe(1);
    // Move the term into the past in one transaction (the terms trigger is off only inside it), then run the hourly job.
    await t.db.system(async s => { await s.query('alter table sponsor_agreements disable trigger sponsor_terms_immutable');
      await s.query('update sponsor_agreements set starts_on = starts_on - 10, ends_on = ends_on - 10 where id = $1', [id]);
      await s.query('alter table sponsor_agreements enable trigger sponsor_terms_immutable'); });
    await t.db.system(s => endExpiredSponsorships(s));
    expect((await sys('select status from memberships where business_id = $1', [b.id])).rows[0].status).toBe('expired');
  });
  it('a member already paying dues keeps its own membership', async () => {
    const m = await makeActiveMember(t, admin, 'Paying Sponsor ' + n);
    const before = (await sys('select paid_through::text pt from memberships where business_id = $1', [m.business.id])).rows[0].pt;
    const id = await sponsorThrough(m.user, m.business.id);
    expect((await spn(admin, 'POST', `/agreements/${id}/activate`, { confirmed: true })).json().membership).toBe('own_membership');
    expect((await sys('select status, sponsor_agreement_id, paid_through::text pt from memberships where business_id = $1', [m.business.id])).rows[0]).toMatchObject({ status: 'active', sponsor_agreement_id: null, pt: before });
    expect((await spn(admin, 'POST', `/agreements/${id}/end`, { reason: 'Term closed by the office' })).statusCode).toBe(200);
    expect((await sys('select status from memberships where business_id = $1', [m.business.id])).rows[0].status).toBe('active');
  });
});
