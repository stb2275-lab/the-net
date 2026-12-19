// RR-222 (S25-0392): either business marks an accepted collaboration done, with an optional line on what came of it. Both businesses see
// it as done and it counts as a completed collaboration for both. Only accepted collaborations can be marked done, and a done one frees
// the pair to collaborate again.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const inDays = (d: number) => new Date(Date.now() + d * 864e5).toISOString();
const get = async (m: M) => (await go(m.user, 'GET', `/v1/connections/${m.business.id}`)).json();
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Done A ${n}`); b = await makeActiveMember(t, admin, `Done B ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Completed collaborations', () => {
  it('marks an accepted collaboration done and counts it for both businesses', async () => {
    const body = { recipientId: b.business.id, purpose: 'Joint open house for new homeowners', role: 'Co-host', deadline: inDays(10) };
    const id = (await go(a.user, 'POST', `/v1/connections/${a.business.id}`, body)).json().id;
    expect((await go(a.user, 'POST', `/v1/connections/${a.business.id}/${id}`, { revision: 1, action: 'complete' })).statusCode).toBe(400); // still pending
    expect((await go(b.user, 'POST', `/v1/connections/${b.business.id}/${id}`, { revision: 1, action: 'accept' })).statusCode).toBe(200);
    expect((await get(a)).completed).toBe(0);
    const r = await go(b.user, 'POST', `/v1/connections/${b.business.id}/${id}`, { revision: 2, action: 'complete', outcome: 'Forty guests came and both of us got new clients' });
    expect(r.statusCode, r.body).toBe(200);
    const ga = await get(a); const gb = await get(b);
    expect(ga.completed).toBe(1); expect(gb.completed).toBe(1);
    expect(ga.connections.find((x: any) => x.id === id)).toMatchObject({ status: 'completed', outcome: 'Forty guests came and both of us got new clients', completedByMe: false });
    expect(gb.connections.find((x: any) => x.id === id)).toMatchObject({ status: 'completed', completedByMe: true });
    expect((await go(a.user, 'POST', `/v1/connections/${a.business.id}/${id}`, { revision: 3, action: 'revoke' })).statusCode).toBe(400);
    const note = await t.db.system(x => x.query(`select count(*)::int n from notifications where user_id = $1 and title = $2`, [a.user.id, `Done B ${n} marked your collaboration done`]));
    expect(note.rows[0].n).toBe(1);
    // The pair can start a new collaboration once the last one is done.
    expect((await go(a.user, 'POST', `/v1/connections/${a.business.id}`, { ...body, purpose: 'Second open house in the spring' })).statusCode).toBe(201);
  });
});
