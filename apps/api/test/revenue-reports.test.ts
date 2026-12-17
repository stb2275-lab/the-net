// Member-to-Member Revenue, simple form (Steven 2026-12-17: "members are just reporting revenue. They generated from the relationship by meeting
// members in the network"; "just add up what they say and let it calculate on its own ... This is information only.")
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let d: M; let visitor: User;
const rr = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/revenue-reports' + url, headers: u ? u.auth : { 'x-thenet-association': 'the-net' }, payload: payload as any });
const today = new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Rev Alpha Roofing'); b = await makeActiveMember(t, admin, 'Rev Beta Bookkeeping');
  c = await makeActiveMember(t, admin, 'Rev Gamma Printing'); d = await makeActiveMember(t, admin, 'Rev Delta Catering');
  visitor = await register(t, 'Rev Visitor');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Member-to-Member Revenue reports', () => {
  it('a member reports revenue from a member it met in THE NET; only active members of other businesses can be named', async () => {
    expect((await rr(a.user, 'POST', '', { businessId: a.business.id, fromBusinessId: b.business.id, amountCents: 250000, earnedOn: today, note: 'Roof job from Beta referral' })).statusCode).toBe(201);
    expect((await rr(a.user, 'POST', '', { businessId: a.business.id, fromBusinessId: a.business.id, amountCents: 100, earnedOn: today })).statusCode).toBe(400);
    expect((await rr(a.user, 'POST', '', { businessId: b.business.id, fromBusinessId: c.business.id, amountCents: 100, earnedOn: today })).statusCode).toBe(403);
    expect((await rr(visitor, 'POST', '', { businessId: a.business.id, fromBusinessId: b.business.id, amountCents: 100, earnedOn: today })).statusCode).toBe(403);
    expect((await rr(a.user, 'POST', '', { businessId: a.business.id, fromBusinessId: b.business.id, amountCents: 0, earnedOn: today })).statusCode).toBe(400);
    expect((await rr(a.user, 'POST', '', { businessId: a.business.id, fromBusinessId: b.business.id, amountCents: 100, earnedOn: '2099-01-01' })).statusCode).toBe(400);
  });

  it('adds up what members say as entered, with no matching or confirmation, and hides the network total under three businesses', async () => {
    // Beta reports a different figure for the same relationship; both simply count.
    await rr(b.user, 'POST', '', { businessId: b.business.id, fromBusinessId: a.business.id, amountCents: 40000, earnedOn: today });
    let n = (await rr(null, 'GET', '/network')).json().network;
    expect(n).toMatchObject({ amountCents: null, reports: 2, businesses: 2 });
    await rr(c.user, 'POST', '', { businessId: c.business.id, fromBusinessId: a.business.id, amountCents: 10000, earnedOn: today });
    n = (await rr(null, 'GET', '/network')).json().network;
    expect(n.businesses).toBe(3); expect(n.reports).toBe(3);
    const all = (await t.db.system(s => s.query('select coalesce(sum(amount_cents),0)::bigint n from revenue_reports'))).rows[0].n;
    expect(n.amountCents).toBe(Number(all));
    const mine = (await rr(a.user, 'GET', `?businessId=${a.business.id}`)).json();
    expect(mine.generated).toEqual({ amountCents: 250000, reports: 1, businesses: 1 });
    expect(mine.given).toEqual({ amountCents: 50000, reports: 2, businesses: 2 });
    expect(mine.reports[0]).toMatchObject({ fromBusiness: { name: 'Rev Beta Bookkeeping' }, amountCents: 250000, note: 'Roof job from Beta referral' });
    expect(mine.rule).toMatch(/information only/);
  });

  it('each business sees only its own reports; others see totals only', async () => {
    const assoc = (await t.db.system(s => s.query('select association_id x from revenue_reports limit 1'))).rows[0].x;
    const seen = (await t.db.tx({ userId: d.user.id, mfa: false, associationId: assoc }, s => s.query('select count(*)::int n from revenue_reports'))).rows[0].n;
    expect(seen).toBe(0);
    expect((await rr(d.user, 'GET', `?businessId=${a.business.id}`)).statusCode).toBe(403);
    const given = (await t.db.tx({ userId: d.user.id, mfa: false, associationId: assoc }, s => s.query('select * from app.revenue_given($1)', [a.business.id]))).rows[0];
    expect(Number(given.amount_cents)).toBe(0);
  });

  it('a member deletes its own report and the totals follow', async () => {
    const id = (await rr(c.user, 'GET', `?businessId=${c.business.id}`)).json().reports[0].id;
    expect((await rr(a.user, 'POST', `/${id}/delete`)).statusCode).toBe(404);
    const before = (await rr(null, 'GET', '/network')).json().network.reports;
    expect((await rr(c.user, 'POST', `/${id}/delete`)).statusCode).toBe(200);
    const after = (await rr(null, 'GET', '/network')).json().network;
    expect(after.reports).toBe(before - 1);
  });
});
