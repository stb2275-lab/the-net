import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

// F-11: a logged share stores the reach the member enters from the platform, and the scoreboard totals it.
type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u.auth, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Reach Roofing');
  b = await makeActiveMember(t, admin, 'Reach Insurance');
  c = await makeActiveMember(t, admin, 'Reach Plumbing');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('share reach', () => {
  it('stores reach with the share, lets the poster update it, and totals given and received reach', async () => {
    const s1 = await inj(b.user, 'POST', '/shares', { businessId: b.business.id, featuredBusinessId: a.business.id, platform: 'linkedin', url: 'https://linkedin.example.org/p/r1', reach: 1200 });
    expect(s1.statusCode).toBe(201);
    await inj(b.user, 'POST', '/shares', { businessId: b.business.id, featuredBusinessId: c.business.id, platform: 'facebook', url: 'https://facebook.example.org/p/r2' });
    expect((await inj(b.user, 'POST', '/shares', { businessId: b.business.id, featuredBusinessId: c.business.id, platform: 'x', url: 'https://x.example.org/p/r3', reach: -5 })).statusCode).toBe(400);

    const rows = (await inj(b.user, 'GET', `/shares?businessId=${b.business.id}`)).json().shares;
    expect(rows.map((r: any) => r.reach)).toEqual([null, 1200]);
    expect(rows[1]).toMatchObject({ platform: 'linkedin', featured: { name: 'Reach Roofing' } });

    expect((await inj(a.user, 'PATCH', `/shares/${s1.json().id}`, { reach: 9999 })).statusCode).toBe(404);
    expect((await inj(b.user, 'PATCH', `/shares/${s1.json().id}`, { reach: 1500 })).statusCode).toBe(200);

    const mineB = (await inj(b.user, 'GET', `/scoreboard?businessId=${b.business.id}`)).json().mine;
    expect(mineB).toMatchObject({ given: 2, reachGiven: 1500 });
    const mineA = (await inj(a.user, 'GET', `/scoreboard?businessId=${a.business.id}`)).json().mine;
    expect(mineA).toMatchObject({ received: 1, reachReceived: 1500 });
    const recv = (await inj(a.user, 'GET', `/shares?businessId=${a.business.id}&direction=received`)).json().shares;
    expect(recv[0]).toMatchObject({ giver: { name: 'Reach Insurance' }, reach: 1500 });
  });
});
