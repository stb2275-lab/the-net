import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let admin2: User; let a: M; let b: M; let c: M; let d: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/economic' + url, headers: u ? u.auth : {}, payload: payload as any });
const today = () => new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t); admin2 = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Alpha Roofing');
  b = await makeActiveMember(t, admin, 'Beta Insurance');
  c = await makeActiveMember(t, admin, 'Gamma Plumbing');
  d = await makeActiveMember(t, admin, 'Delta Electric');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Economic Impact Engine', () => {
  let tx = '';
  it('reports start self-reported, duplicates are refused, and estimates are never revenue', async () => {
    const r = await inj(a.user, 'POST', '/transactions', { businessId: a.business.id, counterpartyBusinessId: b.business.id, source: 'referral', class: 'services', lifecycle: 'contract',
      description: 'Roof replacement for the Beta office', occurredOn: today(), contractCents: 1200000 });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json()).toMatchObject({ verification: 'self' });
    tx = r.json().id;
    const dup = await inj(b.user, 'POST', '/transactions', { businessId: b.business.id, counterpartyBusinessId: a.business.id, source: 'referral', class: 'services', description: 'Same roof job from our side', occurredOn: today(), contractCents: 1200000 });
    expect(dup.json().error).toBe('duplicate_transaction');
    await inj(a.user, 'POST', '/transactions', { businessId: a.business.id, counterpartyName: 'Outside Diner LLC', source: 'feed', class: 'services', description: 'Patch repair quote', occurredOn: today(), contractCents: 90000 });
    const mn = await inj(a.user, 'GET', `/my-numbers?businessId=${a.business.id}`);
    expect(mn.statusCode, mn.body).toBe(200);
    const n = mn.json().totals[0];
    expect(n).toMatchObject({ pipelineEstimateCents: 90000, contractedCents: 1200000, collectedCents: 0, confirmedCollectedCents: 0 });
  });

  it('payments make collected revenue; refunds cannot exceed it; the history hash chain verifies', async () => {
    expect((await inj(a.user, 'POST', `/transactions/${tx}/payments`, { kind: 'payment', amountCents: 600000, paidOn: today() })).json()).toMatchObject({ collectedCents: 600000, lifecycle: 'partial' });
    expect((await inj(a.user, 'POST', `/transactions/${tx}/payments`, { kind: 'payment', amountCents: 600000, paidOn: today() })).json()).toMatchObject({ collectedCents: 1200000, lifecycle: 'collected' });
    expect((await inj(a.user, 'POST', `/transactions/${tx}/payments`, { kind: 'refund', amountCents: 1300000, paidOn: today() })).json().error).toBe('refund_exceeds');
    expect((await inj(a.user, 'GET', `/transactions/${tx}/verify`)).json()).toMatchObject({ intact: true, events: 3 });
    expect((await inj(a.user, 'POST', `/transactions/${tx}/update`, { contractCents: 1300000 })).json().error).toBe('reason_required');
  });

  it('the other business confirms with minimal disclosure; a correction counts the lower amount; disputes drop out', async () => {
    expect((await inj(a.user, 'POST', `/transactions/${tx}/request-confirmation`)).statusCode).toBe(200);
    const req = (await inj(b.user, 'GET', `/confirmations?businessId=${b.business.id}`)).json().requests[0];
    expect(req).toMatchObject({ reporter: 'Alpha Roofing', collectedCents: 1200000 });
    expect(Object.keys(req)).not.toContain('referringBusinessId');
    expect((await inj(c.user, 'GET', `/transactions/${tx}`)).statusCode).toBe(404);
    expect((await inj(b.user, 'POST', `/confirmations/${req.id}/respond`, { action: 'correct', amountCents: 1100000, note: 'Our records show 11,000' })).json().verification).toBe('corrected');
    const n = (await inj(a.user, 'GET', `/my-numbers?businessId=${a.business.id}`)).json().totals[0];
    expect(n).toMatchObject({ collectedCents: 1200000, confirmedCollectedCents: 1100000 });
    expect((await inj(a.user, 'POST', `/transactions/${tx}/request-confirmation`)).json().error).toBe('already_confirmed');
  });

  it('a reminder is limited to one a week', async () => {
    const r = await inj(c.user, 'POST', '/transactions', { businessId: c.business.id, counterpartyBusinessId: d.business.id, source: 'event', class: 'goods', description: 'Fixtures sold to Delta', occurredOn: today(), contractCents: 50000 });
    await inj(c.user, 'POST', `/transactions/${r.json().id}/request-confirmation`);
    expect((await inj(c.user, 'POST', `/transactions/${r.json().id}/request-confirmation`)).statusCode).toBe(200);
    expect((await inj(c.user, 'POST', `/transactions/${r.json().id}/request-confirmation`)).json().error).toBe('reminder_too_soon');
    const q = (await inj(d.user, 'GET', `/confirmations?businessId=${d.business.id}`)).json().requests[0];
    expect((await inj(d.user, 'POST', `/confirmations/${q.id}/respond`, { action: 'dispute' })).json().error).toBe('note_required');
    expect((await inj(d.user, 'POST', `/confirmations/${q.id}/respond`, { action: 'dispute', note: 'We never bought fixtures' })).statusCode).toBe(200);
  });

  it('the Economic Intelligence Center needs a finance reviewer; public statistics suppress small groups and need a second approver', async () => {
    expect((await inj(a.user, 'GET', '/center')).statusCode).toBe(403);
    const ctr = (await inj(admin, 'GET', '/center')).json();
    expect(ctr.totals[0].disputed).toBe(1);
    expect(ctr.review.length).toBeGreaterThanOrEqual(1);
    const p = await inj(admin, 'POST', '/public-stats', { from: '2000-01-01', to: '2999-12-31' });
    expect(p.statusCode).toBe(201);
    expect(p.json().payload.industries.length).toBe(0);
    expect(p.json().payload.suppressedGroups).toBeGreaterThanOrEqual(1);
    expect((await inj(null, 'GET', '/public-stats')).json().stats).toBeNull();
    expect((await inj(admin, 'POST', `/public-stats/${p.json().id}/approve`)).statusCode).toBe(403);
    expect((await inj(admin2, 'POST', `/public-stats/${p.json().id}/approve`)).statusCode).toBe(200);
    expect((await inj(null, 'GET', '/public-stats')).json().stats.suppressedGroups).toBeGreaterThanOrEqual(1);
  });
});
