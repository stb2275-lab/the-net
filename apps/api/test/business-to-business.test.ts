import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

// Steven 2026-12-16: My Numbers shows how much business-to-business revenue is generated inside THE NET, not payments.
type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/economic' + url, headers: u.auth, payload: payload as any });
const today = () => new Date().toISOString().slice(0, 10);
const tx = (m: M, body: Record<string, unknown>) => inj(m.user, 'POST', '/transactions', { businessId: m.business.id, source: 'referral', class: 'services', occurredOn: today(), ...body });

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'B2B Seller'); b = await makeActiveMember(t, admin, 'B2B Buyer'); c = await makeActiveMember(t, admin, 'B2B Third');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('business-to-business revenue in My Numbers', () => {
  it('counts signed member-to-member deals whether paid or not, and leaves out estimates, outside businesses and non-commercial items', async () => {
    expect((await tx(a, { counterpartyBusinessId: b.business.id, lifecycle: 'contract', description: 'Signed office remodel', contractCents: 500000 })).statusCode).toBe(201);
    expect((await tx(a, { counterpartyBusinessId: c.business.id, lifecycle: 'invoiced', description: 'Invoiced repair work', contractCents: 0, invoicedCents: 200000 })).statusCode).toBe(201);
    await tx(a, { counterpartyBusinessId: b.business.id, lifecycle: 'estimate', description: 'Estimate only for a roof', contractCents: 900000 });
    await tx(a, { counterpartyName: 'Outside Shop LLC', lifecycle: 'contract', description: 'Outside customer contract', contractCents: 700000 });
    await tx(a, { counterpartyBusinessId: c.business.id, class: 'donation', lifecycle: 'contract', description: 'Donation from a member', contractCents: 100000 });
    const r = await inj(a.user, 'GET', `/my-numbers?businessId=${a.business.id}`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().businessToBusiness.generated[0]).toMatchObject({ revenueCents: 700000, confirmedCents: 0, deals: 2, memberBusinesses: 2 });
    expect(r.json().businessToBusiness.rule).toMatch(/whether or not it has been paid/);
  });

  it('the buyer sees it as business given, and a declined confirmation takes it out', async () => {
    const g = (await inj(b.user, 'GET', `/my-numbers?businessId=${b.business.id}`)).json().businessToBusiness;
    expect(g.given[0]).toMatchObject({ revenueCents: 500000, deals: 1, memberBusinesses: 1 });
    expect(g.generated).toEqual([]);
    await inj(a.user, 'POST', `/transactions/${(await inj(a.user, 'GET', `/transactions?businessId=${a.business.id}`)).json().transactions.find((x: any) => x.counterparty.businessId === b.business.id && x.lifecycle === 'contract').id}/request-confirmation`);
    const req = (await inj(b.user, 'GET', `/confirmations?businessId=${b.business.id}`)).json().requests[0];
    await inj(b.user, 'POST', `/confirmations/${req.id}/respond`, { action: 'decline', note: 'We never signed this' });
    const n = (await inj(a.user, 'GET', `/my-numbers?businessId=${a.business.id}`)).json().businessToBusiness.generated[0];
    expect(n).toMatchObject({ revenueCents: 200000, deals: 1 });
  });
});
