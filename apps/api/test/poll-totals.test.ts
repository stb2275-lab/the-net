// RR-62 (V8 0047 poll aggregate totals): a reader who is not the poll's author saw only their own ballot counted, because row security on poll_votes
// shows each member only their own vote. Totals now come from app.poll_totals, which answers only for posts the caller may read.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; const m: Awaited<ReturnType<typeof makeActiveMember>>[] = [];
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); for (const n of ['Poll Author', 'Poll Voter One', 'Poll Voter Two', 'Poll Reader']) m.push(await makeActiveMember(t, admin, n)); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const get = (u: User | null, id: string) => t.app.inject({ method: 'GET', url: `/v1/social/posts/${id}`, headers: u?.auth });

describe('poll totals', () => {
  it('every reader sees the same totals; ballots stay private', async () => {
    const mk = async (visibility: string) => { const r = await t.app.inject({ method: 'POST', url: '/v1/social/posts', headers: m[0]!.user.auth, payload: { kind: 'poll', body: `Best mixer day ${visibility}?`, pollOptions: ['Tuesday', 'Thursday'], visibility, action: 'publish' } });
      expect(r.statusCode, r.body).toBeLessThan(300); return r.json().id as string; };
    const members = await mk('members'); const pub = await mk('public');
    for (const id of [members, pub]) {
      const opts = (await get(m[1]!.user, id)).json().post.poll.options;
      for (const v of [m[1]!, m[2]!]) expect((await t.app.inject({ method: 'POST', url: `/v1/social/posts/${id}/vote`, headers: v.user.auth, payload: { optionId: opts[1].id } })).statusCode).toBe(200);
    }
    // A reader who did not vote, a voter and the author all see 0 and 2.
    for (const u of [m[3]!, m[1]!, m[0]!]) expect((await get(u.user, members)).json().post.poll.options.map((o: any) => o.votes)).toEqual([0, 2]);
    // The feed shows the same totals.
    const feed = (await t.app.inject({ method: 'GET', url: '/v1/social/feed?filter=newest&limit=50', headers: m[3]!.user.auth })).json().posts.find((p: any) => p.id === members);
    expect(feed.poll.options.map((o: any) => o.votes)).toEqual([0, 2]);
    // A signed-out visitor sees totals on a public poll and cannot open a members poll.
    expect((await get(null, pub)).json().post.poll.options.map((o: any) => o.votes)).toEqual([0, 2]);
    expect((await get(null, members)).statusCode).toBe(404);
    // The definer answers nothing for a post the caller may not read, and no route lists who voted.
    const assoc = (await t.db.system(q => q.query("select id from associations where slug = 'the-net'"))).rows[0].id;
    const anon = await t.db.tx({ associationId: assoc, userId: null as any, mfa: false }, q => q.query('select * from app.poll_totals($1)', [[members]]));
    expect(anon.rowCount).toBe(0);
    const reader = await t.db.tx({ associationId: assoc, userId: m[3]!.user.id, mfa: false }, q => q.query('select count(*)::int n from poll_votes where post_id = $1', [members]));
    expect(reader.rows[0].n).toBe(0);
  });
});
