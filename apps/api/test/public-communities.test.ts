// RR-100 (PROMPT 23: S25-0777, S25-0792, S25-0794, S25-0795): visitors see active industry communities and their open government bids and
// grants, with the official source and check time, and nothing about members beyond a count. Archived communities and closed, withdrawn
// or past-due opportunities are left out. "public" cannot be used as a community web address.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, industryId, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>; let cid: string; let other: string;
const n = Math.random().toString(36).slice(2, 8);
const c = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/communities' + url, headers: u.auth, payload: payload as any });
const anon = (url: string) => t.app.inject({ method: 'GET', url: '/v1/communities' + url, headers: { 'x-thenet-association': 'the-net' } });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const post = (title: string, extra: object = {}) => c(admin, 'POST', `/${cid}/opportunities`, { kind: 'bid', title, issuer: 'Tarrant County', level: 'county', sourceUrl: 'https://www.tarrantcounty.com/en/purchasing.html', ...extra });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, `Public Alpha ${n}`);
  const cons = await industryId(t, 'construction');
  cid = (await c(admin, 'POST', '/', { name: `Public Builders ${n}`, description: 'Contractors and trades.', industryIds: [cons] })).json().id;
  other = (await c(admin, 'POST', '/', { name: `Archived Builders ${n}`, industryIds: [cons] })).json().id;
  await c(admin, 'PATCH', `/${other}`, { status: 'archived' });
  await c(a.user, 'POST', `/${cid}/join`, {});
});
afterAll(async () => {
  await sys(`update industry_communities set status = 'archived' where id = $1`, [cid]);
  await t.app.close(); await t.db.close();
});

describe('Public industry communities', () => {
  it('visitors see active communities with industries and a member count, and no member names', async () => {
    const r = await anon('/public'); expect(r.statusCode).toBe(200);
    const mine = r.json().communities.filter((x: any) => x.name.endsWith(n));
    expect(mine).toEqual([{ slug: `public-builders-${n}`, name: `Public Builders ${n}`, description: 'Contractors and trades.', industries: [expect.any(String)], members: 1 }]);
    expect(JSON.stringify(r.json())).not.toContain(`Public Alpha ${n}`);
    expect(JSON.stringify(r.json())).not.toContain(a.user.id);
  });

  it('visitors see open bids and grants that are not past due, with the official source and check time', async () => {
    const open = (await post(`Courthouse roof ${n}`, { dueAt: '2027-05-01T21:00:00Z', number: `RFB-${n}` })).json().id;
    const closed = (await post(`Jail kitchen ${n}`)).json().id;
    await c(admin, 'POST', `/${cid}/opportunities/${closed}`, { status: 'closed' });
    const past = (await post(`Library HVAC ${n}`)).json().id;
    await sys(`update community_opportunities set due_at = now() - interval '1 day' where id = $1`, [past]);
    const grant = (await c(admin, 'POST', `/${cid}/opportunities`, { kind: 'grant', title: `Small business grant ${n}`, issuer: 'Texas Department of Agriculture', sourceUrl: 'https://www.texasagriculture.gov/Grants-Services' })).json().id;
    const bids = (await anon('/public/opportunities?kind=bid')).json().opportunities.filter((o: any) => o.title.endsWith(n));
    const checked = (await sys('select source_checked_at from community_opportunities where id = $1', [open])).rows[0].source_checked_at;
    expect(bids).toEqual([{ id: open, community: `Public Builders ${n}`, title: `Courthouse roof ${n}`, issuer: 'Tarrant County', level: 'county', number: `RFB-${n}`,
      sourceUrl: 'https://www.tarrantcounty.com/en/purchasing.html', dueAt: '2027-05-01T21:00:00.000Z', estValueCents: null, summary: null, sourceCheckedAt: checked.toISOString() }]);
    const grants = (await anon('/public/opportunities?kind=grant')).json().opportunities.filter((o: any) => o.title.endsWith(n));
    expect(grants.map((o: any) => o.id)).toEqual([grant]);
    expect(JSON.stringify(grants)).not.toMatch(/checkedBy|postedBy/);
    expect((await anon('/public/opportunities?kind=job')).statusCode).toBe(400);
  });

  it('archiving a community removes it and its opportunities from the public pages', async () => {
    await c(admin, 'PATCH', `/${cid}`, { status: 'archived' });
    expect((await anon('/public')).json().communities.filter((x: any) => x.name.endsWith(n))).toEqual([]);
    expect((await anon('/public/opportunities?kind=bid')).json().opportunities.filter((o: any) => o.title.endsWith(n))).toEqual([]);
    await c(admin, 'PATCH', `/${cid}`, { status: 'active' });
  });

  it('"public" is not available as a community web address', async () => {
    const cons = await industryId(t, 'construction');
    expect((await c(admin, 'POST', '/', { name: 'Public', industryIds: [cons] })).statusCode).toBe(400);
    expect((await c(admin, 'POST', '/', { name: `Named ${n}`, slug: 'public', industryIds: [cons] })).statusCode).toBe(400);
  });
});
