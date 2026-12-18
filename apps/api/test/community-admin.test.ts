// RR-103 (S25-0599, S25-0602, S25-0603): administrators manage every industry community and the government bids and grant opportunities
// posted in them from one place. The overview counts members, moderators, sponsors, topics, moderator removals, open bids and grants and
// sources not checked in 30 days. The opportunity list crosses communities and shows how many businesses track each one, without showing
// any member's own bid or grant record. Members and moderators cannot open either list.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, industryId, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let mod: M; let c1: string; let c2: string;
const n = Math.random().toString(36).slice(2, 8);
const c = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/communities' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const src = 'https://www.txsmartbuy.gov/esbd';
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Adm Alpha ${n}`); b = await makeActiveMember(t, admin, `Adm Beta ${n}`); mod = await makeActiveMember(t, admin, `Adm Moderator ${n}`);
  c1 = (await c(admin, 'POST', '/', { name: `Adm Builders ${n}`, industryIds: [await industryId(t, 'construction')] })).json().id;
  c2 = (await c(admin, 'POST', '/', { name: `Adm Second ${n}`, industryIds: [await industryId(t, 'construction')] })).json().id;
  expect((await c(admin, 'POST', `/${c1}/moderators`, { userId: mod.user.id })).statusCode).toBe(200);
  for (const m of [a, b]) await c(m.user, 'POST', `/${c1}/join`, {});
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Administrators manage communities, bids and grants in one place', () => {
  let bidId: string; let grantId: string; let otherBid: string;
  it('the overview counts people, topics, moderator removals, open bids and grants and unchecked sources for every community', async () => {
    const d1 = (await c(a.user, 'POST', `/${c1}/discussions`, { title: `First topic ${n}`, body: 'What bonding companies do you use?' })).json().id;
    const d2 = (await c(b.user, 'POST', `/${c1}/discussions`, { title: `Second topic ${n}`, body: 'Looking for a concrete partner.' })).json().id;
    const d3 = (await c(b.user, 'POST', `/${c1}/discussions`, { title: `Third topic ${n}`, body: 'Off topic advertisement here.' })).json().id;
    expect((await c(mod.user, 'POST', `/${c1}/discussions/${d1}/moderate`, { action: 'lock' })).statusCode).toBe(200);
    expect((await c(mod.user, 'POST', `/${c1}/discussions/${d3}/moderate`, { action: 'remove' })).statusCode).toBe(200);
    expect(d2).toBeTruthy();
    bidId = (await c(mod.user, 'POST', `/${c1}/opportunities`, { kind: 'bid', title: `Bridge deck repair ${n}`, issuer: 'Texas Department of Transportation', level: 'state', sourceUrl: src, dueAt: '2027-05-01T17:00:00Z', estValueCents: 98000000 })).json().id;
    grantId = (await c(mod.user, 'POST', `/${c1}/opportunities`, { kind: 'grant', title: `Apprenticeship grant ${n}`, issuer: 'Texas Workforce Commission', sourceUrl: 'https://www.twc.texas.gov/programs' })).json().id;
    otherBid = (await c(admin, 'POST', `/${c2}/opportunities`, { kind: 'bid', title: `Library roof ${n}`, issuer: 'City of Irving', level: 'city', sourceUrl: 'https://www.cityofirving.org/bids' })).json().id;
    await sys(`update community_opportunities set source_checked_at = now() - interval '45 days' where id = $1`, [grantId]);

    for (const u of [a.user, mod.user]) expect((await c(u, 'GET', '/admin/overview')).statusCode).toBe(403);
    const r = await c(admin, 'GET', '/admin/overview'); expect(r.statusCode, r.body).toBe(200);
    const one = r.json().communities.find((x: any) => x.id === c1);
    expect(one).toMatchObject({ name: `Adm Builders ${n}`, status: 'active', members: 3, moderators: [`Adm Moderator ${n} Owner`], sponsors: 0, topics: 2, lockedTopics: 1, removedTopics: 1,
      removedReplies: 0, resources: 0, openBids: 1, openGrants: 1, uncheckedSources: 1 });
    expect(new Date(one.lastActivity).getTime()).toBeGreaterThan(Date.now() - 600000);
    expect(r.json().communities.find((x: any) => x.id === c2)).toMatchObject({ members: 0, moderators: [], topics: 0, openBids: 1, openGrants: 0, uncheckedSources: 0 });
  });

  it('the opportunity list crosses communities, flags stale sources and counts tracking businesses without showing their records', async () => {
    expect((await c(a.user, 'POST', `/${c1}/opportunities/${bidId}/track`, { businessId: a.business.id })).statusCode).toBe(201);
    expect((await c(b.user, 'POST', `/${c1}/opportunities/${bidId}/track`, { businessId: b.business.id })).statusCode).toBe(201);
    expect((await c(b.user, 'POST', `/${c1}/opportunities/${grantId}/track`, { businessId: b.business.id })).statusCode).toBe(201);
    for (const u of [a.user, mod.user]) expect((await c(u, 'GET', '/admin/opportunities?kind=bid')).statusCode).toBe(403);
    const bids = (await c(admin, 'GET', '/admin/opportunities?kind=bid')).json().opportunities;
    expect(bids.find((o: any) => o.id === bidId)).toMatchObject({ communityId: c1, community: `Adm Builders ${n}`, title: `Bridge deck repair ${n}`, issuer: 'Texas Department of Transportation',
      level: 'state', sourceUrl: src, estValueCents: 98000000, status: 'open', checkedBy: `Adm Moderator ${n} Owner`, postedBy: `Adm Moderator ${n} Owner`, tracked: 2, sourceStale: false, dueAt: '2027-05-01T17:00:00.000Z' });
    expect(bids.find((o: any) => o.id === otherBid)).toMatchObject({ communityId: c2, tracked: 0 });
    expect(bids.some((o: any) => o.id === grantId)).toBe(false);
    const g = (await c(admin, 'GET', '/admin/opportunities?kind=grant')).json().opportunities.find((o: any) => o.id === grantId);
    expect(g).toMatchObject({ tracked: 1, sourceStale: true, level: null });
    expect(Object.keys(g)).not.toContain('businesses');
  });

  it('an administrator records a source check, closes an opportunity and archives and restores a community from the console', async () => {
    const r = await c(admin, 'POST', `/${c1}/opportunities/${grantId}`, { sourceChecked: true }); expect(r.statusCode).toBe(200);
    expect((await c(admin, 'GET', '/admin/opportunities?kind=grant')).json().opportunities.find((o: any) => o.id === grantId)).toMatchObject({ sourceStale: false, checkedBy: expect.any(String) });
    expect((await c(admin, 'POST', `/${c2}/opportunities/${otherBid}`, { status: 'closed' })).json().status).toBe('closed');
    expect((await c(admin, 'GET', '/admin/opportunities?kind=bid')).json().opportunities.some((o: any) => o.id === otherBid)).toBe(false);
    expect((await c(admin, 'GET', '/admin/opportunities?kind=bid&status=closed')).json().opportunities.map((o: any) => o.id)).toContain(otherBid);
    expect((await c(admin, 'GET', '/admin/opportunities?kind=bid&status=all')).json().opportunities.map((o: any) => o.id)).toEqual(expect.arrayContaining([bidId, otherBid]));
    expect((await c(admin, 'PATCH', `/${c2}`, { status: 'archived' })).statusCode).toBe(200);
    expect((await c(admin, 'GET', '/admin/overview')).json().communities.find((x: any) => x.id === c2).status).toBe('archived');
    expect((await c(a.user, 'GET', '/')).json().communities.some((x: any) => x.id === c2)).toBe(false);
    expect((await c(admin, 'PATCH', `/${c2}`, { status: 'active' })).statusCode).toBe(200);
    expect((await sys(`select count(*)::int n from audit_log where action = 'community.update' and target_id = $1`, [c2])).rows[0].n).toBe(2);
  });
});
