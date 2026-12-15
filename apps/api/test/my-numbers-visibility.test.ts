import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

// F-10: My Numbers shows posts that featured you, people reached, new followers, inquiries logged and reach by week, from stored records only.
type M = { user: User; business: { id: string; slug: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Visible Roofing') as M;
  b = await makeActiveMember(t, admin, 'Visible Insurance') as M;
  c = await makeActiveMember(t, admin, 'Visible Plumbing') as M;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('My Numbers visibility tiles', () => {
  it('starts at zero with no estimates', async () => {
    const v = (await inj(a.user, 'GET', `/economic/my-numbers?businessId=${a.business.id}`)).json().visibility;
    expect(v).toEqual({ postsFeaturingYou: 0, peopleReached: 0, reachEntries: 0, newFollowers: 0, inquiriesLogged: 0, customersLogged: 0, reachByWeek: [] });
  });
  it('counts shares, feed mentions and reposts, entered reach, follows and the member log', async () => {
    await inj(b.user, 'POST', '/spotlight/shares', { businessId: b.business.id, featuredBusinessId: a.business.id, platform: 'linkedin', url: 'https://linkedin.example.org/p/v1', reach: 800 });
    await inj(c.user, 'POST', '/spotlight/shares', { businessId: c.business.id, featuredBusinessId: a.business.id, platform: 'facebook', url: 'https://facebook.example.org/p/v2' });
    await inj(c.user, 'POST', '/social/posts', { kind: 'text', body: `Great work by @${a.business.slug} this week`, businessId: c.business.id });
    const own = await inj(a.user, 'POST', '/social/posts', { kind: 'text', body: 'Our crew finished a church roof', businessId: a.business.id });
    expect((await inj(b.user, 'POST', `/social/posts/${own.json().id}/repost`, { businessId: b.business.id })).statusCode).toBe(201);
    await inj(b.user, 'POST', '/social/follow', { targetType: 'business', targetId: a.business.id, follow: true });
    await inj(c.user, 'POST', '/social/follow', { targetType: 'business', targetId: a.business.id, follow: true });
    expect((await inj(a.user, 'POST', '/economic/visibility-log', { businessId: a.business.id, kind: 'inquiry', who: 'Oak Cliff homeowner', source: 'LinkedIn share by Visible Insurance' })).statusCode).toBe(201);
    await inj(a.user, 'POST', '/economic/visibility-log', { businessId: a.business.id, kind: 'customer', who: 'Bishop Arts church', source: 'THE NET feed' });
    expect((await inj(b.user, 'POST', '/economic/visibility-log', { businessId: a.business.id, kind: 'inquiry', who: 'Someone else', source: 'Not mine' })).statusCode).toBe(403);

    const v = (await inj(a.user, 'GET', `/economic/my-numbers?businessId=${a.business.id}`)).json().visibility;
    expect(v).toMatchObject({ postsFeaturingYou: 4, peopleReached: 800, reachEntries: 1, newFollowers: 2, inquiriesLogged: 1, customersLogged: 1 });
    expect(v.reachByWeek).toHaveLength(1);
    expect(v.reachByWeek[0]).toMatchObject({ reach: 800, shares: 2 });
    expect((await inj(a.user, 'GET', `/economic/visibility-log?businessId=${a.business.id}`)).json().entries.map((x: any) => x.kind).sort()).toEqual(['customer', 'inquiry']);
  });
});
