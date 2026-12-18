// RR-104: the admin Membership tab lists 300 members at a time. With more members than that, a member past the first 300 could not be
// found to be let in for free or to have drive dues recorded. q finds any member by business name; total says how many match.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M;
const n = Math.random().toString(36).slice(2, 8);
const get = (u: User, q?: string) => t.app.inject({ method: 'GET', url: '/v1/admin/membership' + (q === undefined ? '' : `?q=${encodeURIComponent(q)}`), headers: u.auth });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Zz Search Alpha ${n}`); b = await makeActiveMember(t, admin, `Zz Search Beta ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Admin membership list search', () => {
  it('finds members by business name, case blind, and counts the matches', async () => {
    const r = await get(admin, `zz search alpha ${n}`); expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ search: `zz search alpha ${n}`, membersTotal: 1 });
    expect(r.json().members).toEqual([expect.objectContaining({ businessId: a.business.id, name: `Zz Search Alpha ${n}` })]);
    const both = (await get(admin, `Search % ${n}`)).json();
    expect(both.membersTotal).toBe(0);
    const s2 = (await get(admin, n)).json();
    expect(s2.membersTotal).toBe(2);
    expect(s2.members.map((m: any) => m.businessId).sort()).toEqual([a.business.id, b.business.id].sort());
  });

  it('without a search it gives the total of all members and at most 300 rows; members cannot read it', async () => {
    const all = (await get(admin)).json();
    expect(all.search).toBeNull();
    expect(all.membersTotal).toBeGreaterThanOrEqual(2);
    expect(all.members.length).toBe(Math.min(300, all.membersTotal));
    expect((await get(a.user, n)).statusCode).toBe(403);
    expect((await get(admin, 'x'.repeat(121))).statusCode).toBe(400);
  });
});
