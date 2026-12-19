// RR-191 (verifier finding W-07): GET /v1/listings/:id redacted the member price on the listing itself but not on its related listings,
// and the featured-on list (RR-181) carried it too, so a signed-out visitor could read member prices. Now every listing the API returns
// leaves the member price out unless the viewer is an active member (or staff in the moderation queue).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let seller: Awaited<ReturnType<typeof makeActiveMember>>; let host: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  seller = await makeActiveMember(t, admin, 'Member Price Seller'); host = await makeActiveMember(t, admin, 'Member Price Host');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

const cat = `W07 ${Date.now()}`;
async function listing(name: string) {
  const r = await t.app.inject({ method: 'POST', url: '/v1/listings', headers: seller.user.auth, payload: { kind: 'service', name, category: cat,
    description: 'A plain service description for the member price check.', pricingMode: 'fixed', priceCents: 30000, memberPriceCents: 24000, primaryAction: 'request_quote', businessId: seller.business.id } });
  expect(r.statusCode, r.body).toBe(201);
  const id = r.json().id as string;
  expect((await t.app.inject({ method: 'POST', url: `/v1/listings/${id}/publish`, headers: seller.user.auth, payload: { publish: true } })).json().status).toBe('published');
  return id;
}

describe('member prices stay with members', () => {
  it('a signed-out visitor gets no member price on a listing, its related listings or a featured-on list; a member gets all of them', async () => {
    const a = await listing('Roof check A'); const b = await listing('Roof check B'); const c = await listing('Roof check C');
    const anon = (await t.app.inject({ method: 'GET', url: `/v1/listings/${a}` })).json();
    expect(anon.listing.memberPriceCents).toBeNull();
    expect(anon.related.length).toBeGreaterThanOrEqual(2);
    for (const r of anon.related) expect(r.memberPriceCents).toBeNull();
    const mem = (await t.app.inject({ method: 'GET', url: `/v1/listings/${a}`, headers: host.user.auth })).json();
    expect(mem.listing.memberPriceCents).toBe(24000);
    expect(mem.related.filter((r: any) => [b, c].includes(r.id)).map((r: any) => r.memberPriceCents)).toEqual([24000, 24000]);

    expect((await t.app.inject({ method: 'PUT', url: `/v1/listings/featured-on/${host.business.id}`, headers: host.user.auth, payload: { listingIds: [b, c] } })).statusCode).toBe(200);
    const fAnon = (await t.app.inject({ method: 'GET', url: `/v1/listings/featured-on/${host.business.id}` })).json().listings;
    expect(fAnon).toHaveLength(2);
    for (const r of fAnon) expect(r.memberPriceCents).toBeNull();
    const fMem = (await t.app.inject({ method: 'GET', url: `/v1/listings/featured-on/${host.business.id}`, headers: seller.user.auth })).json().listings;
    expect(fMem.map((r: any) => r.memberPriceCents)).toEqual([24000, 24000]);
    // The public list was already redacted and stays that way.
    for (const r of (await t.app.inject({ method: 'GET', url: `/v1/listings?businessId=${seller.business.id}` })).json().listings) expect(r.memberPriceCents).toBeNull();
  });
});
