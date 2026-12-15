import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, makeBusiness, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let a: { user: User; business: { id: string } }; let b: { user: User; business: { id: string } }; let applicant: User; let applicantBiz: { id: string };
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Referrer Roofing');
  b = await makeActiveMember(t, admin, 'Receiver Insurance');
  applicant = await register(t, 'Applicant');
  applicantBiz = await makeBusiness(t, applicant, 'Applicant Co');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('referrals', () => {
  let id = '';
  it('an active member sends a referral and the receiver is notified', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/v1/referrals', headers: a.user.auth, payload: { fromBusinessId: a.business.id, toBusinessId: b.business.id,
      prospectLabel: 'Lone Star Bakery', prospectContact: 'Maria, maria@lonestar.example.org, 214 555 0199', prospectPermission: true, summary: 'Needs a commercial policy review', estimatedValueCents: 250000 } });
    expect(r.statusCode).toBe(201);
    id = r.json().id;
    expect(r.json().number).toMatch(/^REF-\d{4}-\d{6}$/);
    expect((await q(`select count(*)::int n from notifications where user_id = $1 and event_key = 'referral.received'`, [b.user.id]))[0].n).toBe(1);
  });

  it('refuses contact details without recorded permission, duplicates the same day, and applicants', async () => {
    const p = { fromBusinessId: a.business.id, toBusinessId: b.business.id, prospectLabel: 'Other Co', prospectContact: 'x@example.org', summary: 'Needs coverage' };
    expect((await t.app.inject({ method: 'POST', url: '/v1/referrals', headers: a.user.auth, payload: p })).statusCode).toBe(400);
    const dup = await t.app.inject({ method: 'POST', url: '/v1/referrals', headers: a.user.auth, payload: { fromBusinessId: a.business.id, toBusinessId: b.business.id, prospectLabel: 'lone star bakery', summary: 'Same prospect again' } });
    expect(dup.json().error).toBe('duplicate_referral');
    const ap = await t.app.inject({ method: 'POST', url: '/v1/referrals', headers: applicant.auth, payload: { fromBusinessId: applicantBiz.id, toBusinessId: b.business.id, prospectLabel: 'Z', summary: 'Needs help' } });
    expect(ap.statusCode).toBe(403);
  });

  it('hides the prospect contact from the receiver until acceptance, then adds the prospect to the receiver CRM', async () => {
    const before = (await t.app.inject({ method: 'GET', url: `/v1/referrals/${id}`, headers: b.user.auth })).json();
    expect(before.referral.party).toBe('receiver');
    expect(before.referral.prospectContact).toBeNull();
    const acc = await t.app.inject({ method: 'POST', url: `/v1/referrals/${id}/stage`, headers: b.user.auth, payload: { stage: 'accepted' } });
    expect(acc.statusCode).toBe(200);
    const after = (await t.app.inject({ method: 'GET', url: `/v1/referrals/${id}`, headers: b.user.auth })).json();
    expect(after.referral.prospectContact).toContain('maria@lonestar.example.org');
    const c = await q(`select email, phone, source from crm_contacts where business_id = $1`, [b.business.id]);
    expect(c[0]).toMatchObject({ email: 'maria@lonestar.example.org', source: 'referral' });
    expect(after.history.map((h: any) => h.to)).toEqual(['submitted', 'accepted']);
  });

  it('only the receiver moves stages, only forward, and only the referrer withdraws', async () => {
    expect((await t.app.inject({ method: 'POST', url: `/v1/referrals/${id}/stage`, headers: a.user.auth, payload: { stage: 'meeting_scheduled' } })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'POST', url: `/v1/referrals/${id}/stage`, headers: b.user.auth, payload: { stage: 'meeting_scheduled' } })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'POST', url: `/v1/referrals/${id}/stage`, headers: b.user.auth, payload: { stage: 'contact_established' } })).json().error).toBe('stage_backwards');
    expect((await t.app.inject({ method: 'POST', url: `/v1/referrals/${id}/stage`, headers: b.user.auth, payload: { stage: 'withdrawn' } })).statusCode).toBe(403);
    const list = (await t.app.inject({ method: 'GET', url: `/v1/referrals?businessId=${a.business.id}&box=sent`, headers: a.user.auth })).json();
    expect(list.counts.sent).toBe(1);
  });

  it('keeps referrals away from businesses outside them', async () => {
    expect((await t.app.inject({ method: 'GET', url: `/v1/referrals/${id}`, headers: applicant.auth })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: `/v1/referrals?businessId=${a.business.id}`, headers: applicant.auth })).statusCode).toBe(403);
  });
});

describe('Bring Three Businesses', () => {
  it('tracks invitations; the sponsor can only set the early statuses', async () => {
    const base = `/v1/referrals/bring-three/${a.business.id}`;
    const r = await t.app.inject({ method: 'POST', url: base, headers: a.user.auth, payload: { businessName: 'Cedar Plumbing', contactName: 'Joe', relationship: 'Neighbor' } });
    expect(r.statusCode).toBe(201);
    const inv = r.json().invite.id;
    expect((await t.app.inject({ method: 'POST', url: `${base}/${inv}/status`, headers: a.user.auth, payload: { status: 'invited' } })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'POST', url: `${base}/${inv}/status`, headers: a.user.auth, payload: { status: 'active' } })).statusCode).toBe(400);
    const list = (await t.app.inject({ method: 'GET', url: base, headers: a.user.auth })).json();
    expect(list).toMatchObject({ goal: 3, credited: 0 });
    expect(list.invites[0]).toMatchObject({ businessName: 'Cedar Plumbing', status: 'invited' });
    expect((await t.app.inject({ method: 'GET', url: base, headers: b.user.auth })).statusCode).toBe(403);
  });
});
