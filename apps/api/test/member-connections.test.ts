// RR-208 (V30 0044 port): a member business invites another to collaborate with a purpose, a role and a deadline. The other business
// accepts, declines or suggests changes, which hands the decision back; either side can revoke. One open invitation per pair; stale
// revisions, past deadlines, non-managers and businesses without an active membership are refused. Only the two businesses see it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeBusiness, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let id: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const inDays = (d: number) => new Date(Date.now() + d * 864e5).toISOString();
const list = async (m: M) => (await go(m.user, 'GET', `/v1/connections/${m.business.id}`)).json().connections as any[];
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Collab A ${n}`); b = await makeActiveMember(t, admin, `Collab B ${n}`); c = await makeActiveMember(t, admin, `Collab C ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Collaboration invitations', () => {
  it('a manager invites another member business; the invitation is private to the two', async () => {
    const body = { recipientId: b.business.id, purpose: 'Run a joint workshop for new restaurant owners', role: 'Co-presenter on food safety', deadline: inDays(14) };
    expect((await go(a.user, 'POST', `/v1/connections/${a.business.id}`, { ...body, deadline: inDays(-1) })).statusCode).toBe(400);
    expect((await go(c.user, 'POST', `/v1/connections/${a.business.id}`, body)).statusCode).toBe(403);
    const r = await go(a.user, 'POST', `/v1/connections/${a.business.id}`, body); expect(r.statusCode, r.body).toBe(201); id = r.json().id;
    const dup = await go(a.user, 'POST', `/v1/connections/${a.business.id}`, body); expect(dup.statusCode).toBe(400);
    expect(dup.json().message).toMatch(/already have an open invitation/);
    expect((await list(b)).find(x => x.id === id)).toMatchObject({ status: 'pending', myProposal: false, partnerName: `Collab A ${n}`, role: 'Co-presenter on food safety' });
    expect((await list(a)).find(x => x.id === id)).toMatchObject({ myProposal: true, outgoing: true });
    expect((await list(c)).find(x => x.id === id)).toBeUndefined();
    const note = await t.db.system(x => x.query(`select title from notifications where user_id = $1 and data is not null and title like $2`, [b.user.id, `Collab A ${n}%`]));
    expect(note.rows[0]?.title).toBe(`Collab A ${n} invited you to collaborate`);
  });

  it('the proposer cannot accept their own proposal; a counter hands it back; a stale revision is refused', async () => {
    const cur = (await list(b)).find(x => x.id === id);
    expect((await go(a.user, 'POST', `/v1/connections/${a.business.id}/${id}`, { revision: cur.revision, action: 'accept' })).statusCode).toBe(400);
    const counter = await go(b.user, 'POST', `/v1/connections/${b.business.id}/${id}`, { revision: cur.revision, action: 'counter', purpose: 'Run a joint workshop in March', role: 'Co-presenter', deadline: inDays(30) });
    expect(counter.statusCode, counter.body).toBe(200);
    expect((await go(a.user, 'POST', `/v1/connections/${a.business.id}/${id}`, { revision: cur.revision, action: 'accept' })).json().message).toMatch(/changed/);
    const now = (await list(a)).find(x => x.id === id); expect(now).toMatchObject({ myProposal: false, role: 'Co-presenter' });
    expect((await go(a.user, 'POST', `/v1/connections/${a.business.id}/${id}`, { revision: now.revision, action: 'accept' })).statusCode).toBe(200);
    expect((await list(b)).find(x => x.id === id).status).toBe('accepted');
  });

  it('either side revokes; a new invitation can then be sent; a business without active membership cannot be invited', async () => {
    const cur = (await list(b)).find(x => x.id === id);
    expect((await go(b.user, 'POST', `/v1/connections/${b.business.id}/${id}`, { revision: cur.revision, action: 'revoke' })).statusCode).toBe(200);
    expect((await list(a)).find(x => x.id === id).status).toBe('revoked');
    expect((await go(a.user, 'POST', `/v1/connections/${a.business.id}`, { recipientId: b.business.id, purpose: 'Second project', role: 'Partner', deadline: inDays(10) })).statusCode).toBe(201);
    const lone = await register(t, `Unpaid ${n}`); const ub = await makeBusiness(t, lone, `Unpaid Biz ${n}`);
    const x = await go(a.user, 'POST', `/v1/connections/${a.business.id}`, { recipientId: ub.id, purpose: 'Try it', role: 'Partner', deadline: inDays(10) });
    expect(x.statusCode).toBe(400); expect(x.json().message).toMatch(/active membership/);
  });
});
