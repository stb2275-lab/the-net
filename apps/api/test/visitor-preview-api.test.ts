// RR-198, verifier note on RR-187: the visitor preview (Steven, 19 December 2026 03:07 UTC) was only cut on the website, while the
// public API lists still returned full pages and further pages. A caller without a paid membership or an admin role now gets only the
// first few members, listings and posts from the API, no later pages, and a preview flag saying there is more. One member's own
// listings and posts stay open, like the member page (Steven, 03:42 UTC).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, makeBusiness, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let seller: { user: User; business: { id: string } }; let unpaid: User;
const get = (url: string, headers?: Record<string, string>) => t.app.inject({ method: 'GET', url, headers });

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  for (let i = 0; i < 9; i++) await makeActiveMember(t, admin, `Preview Cap Member ${i}`);
  seller = await makeActiveMember(t, admin, 'Preview Cap Seller');
  for (let i = 0; i < 7; i++) {
    const l = await t.app.inject({ method: 'POST', url: '/v1/listings', headers: seller.user.auth, payload: { kind: 'service', name: `Preview cap service ${i}`, category: 'Roofing',
      description: 'A roof check for the preview cap test.', pricingMode: 'fixed', priceCents: 5000, businessId: seller.business.id, primaryAction: 'request_quote' } });
    expect(l.statusCode, l.body).toBe(201);
    const p = await t.app.inject({ method: 'POST', url: `/v1/listings/${l.json().id}/publish`, headers: seller.user.auth, payload: { publish: true } });
    expect(p.statusCode, p.body).toBe(200);
  }
  for (let i = 0; i < 6; i++) {
    const p = await t.app.inject({ method: 'POST', url: '/v1/social/posts', headers: seller.user.auth, payload: { kind: 'text', body: `Preview cap post ${i}`, visibility: 'public', businessId: seller.business.id, action: 'publish' } });
    expect(p.statusCode, p.body).toBe(201);
  }
  unpaid = await register(t, 'Preview Cap Unpaid'); await makeBusiness(t, unpaid, 'Preview Cap Unpaid Co');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Visitor preview is enforced by the API', () => {
  it('a signed-out caller gets 8 members, no next page, and a flag that there is more', async () => {
    const r = await get('/v1/businesses?limit=50');
    expect(r.statusCode).toBe(200);
    expect(r.json().businesses.length).toBe(8);
    expect(r.json().nextCursor).toBeNull();
    expect(r.json().preview).toEqual({ limit: 8, more: true });
    const last = r.json().businesses.at(-1);
    const page2 = await get(`/v1/businesses?limit=50&cursor=${encodeURIComponent(`${last.name}|${last.id}`)}`);
    expect(page2.json().businesses.map((b: any) => b.id)).toEqual(r.json().businesses.map((b: any) => b.id));
    const shares = await get('/v1/businesses?limit=50&sort=shares&industryId=1&cursor=o:8');
    if (shares.statusCode === 200) { expect(shares.json().businesses.length).toBeLessThanOrEqual(8); expect(shares.json().nextCursor).toBeNull(); }
  });

  it('a signed-out caller gets 6 listings and 5 posts, with no later pages', async () => {
    const l = await get('/v1/listings?limit=60');
    expect(l.json().listings.length).toBe(6);
    expect(l.json().preview).toEqual({ limit: 6, more: true });
    const l2 = await get('/v1/listings?limit=60&offset=6');
    expect(l2.json().listings.map((x: any) => x.id)).toEqual(l.json().listings.map((x: any) => x.id));
    const f = await get('/v1/social/feed?limit=50');
    expect(f.json().posts.length).toBe(5);
    expect(f.json().pinned).toEqual([]);
    expect(f.json().preview).toEqual({ limit: 5, more: true });
    const f2 = await get(`/v1/social/feed?limit=50&offset=5`);
    expect(f2.json().posts.map((x: any) => x.id)).toEqual(f.json().posts.map((x: any) => x.id));
  });

  it('signed in without a paid membership is still a visitor', async () => {
    expect((await get('/v1/businesses?limit=50', unpaid.auth)).json().businesses.length).toBe(8);
    expect((await get('/v1/listings?limit=60', unpaid.auth)).json().listings.length).toBe(6);
  });

  it('one member page stays open: all of that member’s listings and posts', async () => {
    const l = await get(`/v1/listings?businessId=${seller.business.id}&limit=60`);
    expect(l.json().listings.length).toBe(7);
    expect(l.json().preview).toBeNull();
    const f = await get(`/v1/social/feed?businessId=${seller.business.id}&limit=50`);
    expect(f.json().posts.length).toBe(6);
  });

  it('a paid member and an admin get full lists and next pages', async () => {
    for (const h of [seller.user.auth, admin.auth]) {
      const r = await get('/v1/businesses?limit=9', h);
      expect(r.json().businesses.length).toBe(9);
      expect(r.json().preview).toBeNull();
      expect(r.json().nextCursor).not.toBeNull();
      expect((await get('/v1/listings?limit=60', h)).json().listings.length).toBeGreaterThanOrEqual(7);
      expect((await get('/v1/social/feed?limit=50', h)).json().posts.length).toBeGreaterThanOrEqual(6);
    }
  });
});
