import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeBusiness, register, type TestApp, type User } from './helpers.js';

// Steven, 16 December 2026: the member who brings in the most new members is highlighted at events more than members who are not as active,
// tracked in the CRM, with a clear rule for how the member is chosen. He chose "New members brought in" as what counts.
let t: TestApp; let admin: User; let a: { user: User; business: { id: string; slug: string } }; let b: { user: User; business: { id: string; slug: string } };
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
const month = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' })).toISOString().slice(0, 7);

async function applicant(name: string, referredBy?: unknown) {
  const u = await register(t, name + ' Owner');
  const biz = await makeBusiness(t, u, name);
  const ap = await inj(u, 'POST', '/v1/membership/applications', { businessId: biz.id, attest: true, ...(referredBy ? { referredBy } : {}) });
  return { u, biz, ap };
}
const approve = async (applicationId: string) => (await inj(admin, 'POST', `/v1/admin/applications/${applicationId}/decision`, { decision: 'approve', payOutside: 'Pays the office by check' })).statusCode;

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t, 'membership_admin');
  await t.db.system(s => s.query(`delete from member_referral_credits`));
  await t.db.system(s => s.query(`delete from referral_highlights where month = date_trunc('month', now() at time zone 'America/Chicago')::date`));
  a = await makeActiveMember(t, admin, 'Referral Leader Co') as any;
  b = await makeActiveMember(t, admin, 'Second Referrer Co') as any;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('referral leader', () => {
  it('credits the member whose referral link a new member used, once the office approves', async () => {
    const x = await applicant('Linked Newcomer', { slug: a.business.slug, source: 'link' });
    expect(x.ap.statusCode, x.ap.body).toBe(201);
    expect((await inj(a.user, 'GET', `/v1/referral-leaders/credits?businessId=${a.business.id}`)).json().credits).toHaveLength(0);
    expect(await approve(x.ap.json().applicationId)).toBe(200);
    const cr = (await inj(a.user, 'GET', `/v1/referral-leaders/credits?businessId=${a.business.id}`)).json().credits;
    expect(cr).toHaveLength(1);
    expect(cr[0]).toMatchObject({ source: 'link', newMember: { name: 'Linked Newcomer' } });
  });

  it('credits a Bring Three invitation by the applicant\'s email and marks the invitation approved', async () => {
    const u = await register(t, 'Invited Owner');
    const inv = await inj(a.user, 'POST', `/v1/referrals/bring-three/${a.business.id}`, { businessName: 'Invited Newcomer', contactEmail: u.email });
    expect(inv.statusCode, inv.body).toBe(201);
    const biz = await makeBusiness(t, u, 'Invited Newcomer');
    const ap = await inj(u, 'POST', '/v1/membership/applications', { businessId: biz.id, attest: true });
    expect(await approve(ap.json().applicationId)).toBe(200);
    const b3 = (await inj(a.user, 'GET', `/v1/referrals/bring-three/${a.business.id}`)).json();
    expect(b3.invites.find((i: any) => i.businessName === 'Invited Newcomer')).toMatchObject({ status: 'approved', credited: true });
    expect((await inj(a.user, 'GET', `/v1/referral-leaders/credits?businessId=${a.business.id}`)).json().credits.map((c: any) => c.source).sort()).toEqual(['bring_three', 'link']);
  });

  it('refuses self referral and an unknown referrer, and never credits a rejected application', async () => {
    const u = await register(t, 'Self Ref Owner'); const biz = await makeBusiness(t, u, 'Self Ref Co');
    expect((await inj(u, 'POST', '/v1/membership/applications', { businessId: biz.id, attest: true, referredBy: { businessId: biz.id, source: 'chosen' } })).statusCode).toBe(400);
    expect((await inj(u, 'POST', '/v1/membership/applications', { businessId: biz.id, attest: true, referredBy: { slug: 'no-such-member-xyz', source: 'link' } })).json().error).toBe('referrer_not_found');
    const y = await applicant('Rejected Newcomer', { businessId: b.business.id, source: 'chosen' });
    expect((await inj(admin, 'POST', `/v1/admin/applications/${y.ap.json().applicationId}/decision`, { decision: 'reject' })).statusCode).toBe(200);
    expect((await inj(b.user, 'GET', `/v1/referral-leaders/credits?businessId=${b.business.id}`)).json().credits).toHaveLength(0);
  });

  it('ranks members by new members brought in this month and shows the rule', async () => {
    const z = await applicant('Chosen Newcomer', { businessId: b.business.id, source: 'chosen' });
    expect(await approve(z.ap.json().applicationId)).toBe(200);
    const l = (await inj(a.user, 'GET', `/v1/referral-leaders/leaders?month=${month()}`)).json();
    expect(l.rule).toMatch(/most new members approved during that calendar month/);
    expect(l.standings.slice(0, 2).map((s: any) => [s.name, s.newMembers])).toEqual([['Referral Leader Co', 2], ['Second Referrer Co', 1]]);
    expect(l.canChoose).toBe(false);
  });

  it('lets the office record the referral leader, notifies the member, and highlights them at chosen events', async () => {
    expect((await inj(a.user, 'POST', `/v1/referral-leaders/leaders/${month()}/choose`, {})).statusCode).toBe(403);
    const c = await inj(admin, 'POST', `/v1/referral-leaders/leaders/${month()}/choose`, { note: 'Monthly pick' });
    expect(c.statusCode, c.body).toBe(201);
    expect(c.json()).toMatchObject({ businessId: a.business.id, newMembers: 2 });
    expect((await inj(admin, 'POST', `/v1/referral-leaders/leaders/${month()}/choose`, {})).statusCode).toBe(409);
    const n = (await t.db.system(s => s.query(`select count(*)::int c from notifications where event_key = 'referral.highlight' and user_id = $1`, [a.user.id]))).rows[0].c;
    expect(n).toBe(1);
    const ev = (await t.db.system(s => s.query(`insert into events(organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, association_id, status, visibility)
      select $1, $2, 'networking', 'Referral leader mixer', now() + interval '7 days', now() + interval '7 days 2 hours', 'America/Chicago', association_id, 'published', 'public' from businesses where id = $1 returning id`, [b.business.id, b.user.id]))).rows[0].id;
    expect((await inj(admin, 'POST', `/v1/referral-leaders/highlights/${c.json().id}/events`, { eventId: ev })).statusCode).toBe(201);
    const byr = await t.app.inject({ method: 'GET', url: '/v1/referral-leaders/highlights/by-event', headers: { 'x-thenet-association': 'the-net' } });
    expect(byr.statusCode, byr.body).toBe(200);
    const by = byr.json().events;
    expect(by[ev]).toMatchObject({ name: 'Referral Leader Co', month: month() });
    const l = (await inj(a.user, 'GET', `/v1/referral-leaders/leaders?month=${month()}`)).json();
    expect(l.highlight).toMatchObject({ name: 'Referral Leader Co', newMembers: 2, events: [{ title: 'Referral leader mixer' }] });
  });

  it('lets the office revoke a credit with a reason', async () => {
    const cr = (await inj(admin, 'GET', `/v1/referral-leaders/credits?businessId=${b.business.id}`)).json().credits[0];
    expect((await inj(b.user, 'POST', `/v1/referral-leaders/credits/${cr.id}/revoke`, { reason: 'Duplicate business' })).statusCode).toBe(403);
    expect((await inj(admin, 'POST', `/v1/referral-leaders/credits/${cr.id}/revoke`, { reason: 'Duplicate business' })).statusCode).toBe(200);
    const l = (await inj(admin, 'GET', `/v1/referral-leaders/leaders?month=${month()}`)).json();
    expect(l.standings.find((s: any) => s.name === 'Second Referrer Co')).toBeUndefined();
  });
});
