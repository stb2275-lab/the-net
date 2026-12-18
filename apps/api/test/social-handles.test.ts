// RR-163 (LP-0042): four social handle fields on the business profile. Owners and managers save them in one go (a leading @ or a pasted
// profile address is trimmed, a box left out is cleared, bad characters are refused), the public business view returns the ones set, and
// nobody outside the business can change them.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let other: M;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u ? u.auth : {}, payload: payload as any });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, `Handle Biz ${n}`); other = await makeActiveMember(t, admin, `Handle Other ${n}`); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Social handles', () => {
  it('saves, trims and clears handles, and shows them on the public business', async () => {
    const r = await go(a.user, 'PUT', `/v1/businesses/${a.business.id}/social-handles`, { instagram: '@handle.biz_1', facebook: 'https://www.facebook.com/HandleBiz/', linkedin: 'company/handle-biz', tiktok: 'handlebiz' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().socialHandles).toEqual({ instagram: 'handle.biz_1', facebook: 'HandleBiz', linkedin: 'company/handle-biz', tiktok: 'handlebiz' });
    const pub = (await go(null, 'GET', `/v1/businesses/${a.business.id}`)).json().business;
    expect(pub.socialHandles).toEqual({ instagram: 'handle.biz_1', facebook: 'HandleBiz', linkedin: 'company/handle-biz', tiktok: 'handlebiz' });
    const r2 = await go(a.user, 'PUT', `/v1/businesses/${a.business.id}/social-handles`, { instagram: 'handle.biz_1' });
    expect(r2.json().socialHandles).toEqual({ instagram: 'handle.biz_1' });
  });

  it('refuses bad handles and other businesses', async () => {
    const bad = await go(a.user, 'PUT', `/v1/businesses/${a.business.id}/social-handles`, { instagram: 'has space' });
    expect(bad.statusCode).toBe(400);
    expect((await go(a.user, 'PUT', `/v1/businesses/${a.business.id}/social-handles`, { tiktok: '<script>' })).statusCode).toBe(400);
    expect((await go(other.user, 'PUT', `/v1/businesses/${a.business.id}/social-handles`, { instagram: 'takeover' })).statusCode).toBe(403);
    expect((await go(null, 'PUT', `/v1/businesses/${a.business.id}/social-handles`, { instagram: 'takeover' })).statusCode).toBe(401);
    expect((await go(null, 'GET', `/v1/businesses/${a.business.id}`)).json().business.socialHandles).toEqual({ instagram: 'handle.biz_1' });
  });
});
