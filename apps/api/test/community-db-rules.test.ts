// RR-101 (verifier note on RR-98): the database backs the community rules, not only the API. Running as the member's own database
// session: a member who has not joined cannot insert a reply to a community topic, and a topic author cannot clear a moderator's lock or
// removal or move the topic out of its community. A moderator can still lock, and general topics keep working for their authors.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, industryId, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let mod: M; let cid: string; let topic: string; let assoc: string;
const n = Math.random().toString(36).slice(2, 8);
const c = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/communities' + url, headers: u.auth, payload: payload as any });
const as = (u: User, q: string, p: unknown[] = []) => t.db.tx({ userId: u.id, mfa: false, associationId: assoc }, s => s.query(q, p));
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Rules Alpha ${n}`); b = await makeActiveMember(t, admin, `Rules Beta ${n}`); mod = await makeActiveMember(t, admin, `Rules Moderator ${n}`);
  assoc = (await sys('select association_id x from businesses where id = $1', [a.business.id])).rows[0].x;
  cid = (await c(admin, 'POST', '/', { name: `Rules Trades ${n}`, industryIds: [await industryId(t, 'construction')] })).json().id;
  await c(a.user, 'POST', `/${cid}/join`, {});
  await c(admin, 'POST', `/${cid}/moderators`, { userId: mod.user.id });
  topic = (await c(a.user, 'POST', `/${cid}/discussions`, { title: `Rebar sizes ${n}`, body: 'Which rebar sizes do you stock?' })).json().id;
});
afterAll(async () => { await sys(`update industry_communities set status = 'archived' where id = $1`, [cid]); await t.app.close(); await t.db.close(); });

describe('Community rules in the database', () => {
  it('a member who has not joined cannot insert a reply directly; a member who joined can', async () => {
    await expect(as(b.user, 'insert into discussion_replies(discussion_id, author_user_id, body) values ($1,$2,$3)', [topic, b.user.id, 'Not a member'])).rejects.toThrow(/row-level security/);
    expect((await as(mod.user, 'insert into discussion_replies(discussion_id, author_user_id, body) values ($1,$2,$3) returning id', [topic, mod.user.id, 'Number 4 and 5.'])).rowCount).toBe(1);
  });

  it('the author cannot clear a lock or a removal or move the topic; a moderator can lock', async () => {
    expect((await c(mod.user, 'POST', `/${cid}/discussions/${topic}/moderate`, { action: 'lock' })).statusCode).toBe(200);
    await expect(as(a.user, 'update discussions set locked = false where id = $1', [topic])).rejects.toThrow(/moderators only/);
    await expect(as(a.user, 'update discussions set community_id = null where id = $1', [topic])).rejects.toThrow(/moderators only/);
    expect((await as(a.user, 'update discussions set title = $2 where id = $1', [topic, `Rebar sizes and grades ${n}`])).rowCount).toBe(1);
    expect((await as(mod.user, 'update discussions set locked = false where id = $1', [topic])).rowCount).toBe(1);
    expect((await c(mod.user, 'POST', `/${cid}/discussions/${topic}/moderate`, { action: 'remove' })).statusCode).toBe(200);
    await expect(as(a.user, 'update discussions set removed_at = null, removed_by = null where id = $1', [topic])).rejects.toThrow(/moderators only/);
    expect((await sys('select removed_at is not null removed, locked from discussions where id = $1', [topic])).rows[0]).toEqual({ removed: true, locked: false });
  });

  it('general topics still take replies from active members and edits from their authors', async () => {
    const g = (await t.app.inject({ method: 'POST', url: '/v1/network/discussions', headers: a.user.auth, payload: { category: 'general', title: `General rules check ${n}`, body: 'A general topic for the rules check.' } }));
    expect(g.statusCode, g.body).toBe(201);
    expect((await as(b.user, 'insert into discussion_replies(discussion_id, author_user_id, body) values ($1,$2,$3) returning id', [g.json().id, b.user.id, 'General reply.'])).rowCount).toBe(1);
    expect((await as(a.user, 'update discussions set body = $2 where id = $1', [g.json().id, 'Edited body for the rules check.'])).rowCount).toBe(1);
    await sys('update discussions set locked = true where id = $1', [g.json().id]);
  });
});
