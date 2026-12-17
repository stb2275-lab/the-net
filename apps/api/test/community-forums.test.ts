// RR-98 (PROMPT 15: S25-0519, S25-0520, S25-0525): an industry community's own forum and educational resources. Community members start
// topics and reply; others cannot. Moderators lock topics, remove topics and replies (kept, marked removed), and add or remove resources.
// Community topics and resources stay out of the general discussion list and resource library.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, industryId, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let mod: M; let cid: string; let slug: string;
const n = Math.random().toString(36).slice(2, 8);
const c = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/communities' + url, headers: u.auth, payload: payload as any });
const net = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/network' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Forum Alpha ${n}`); b = await makeActiveMember(t, admin, `Forum Beta ${n}`); mod = await makeActiveMember(t, admin, `Forum Moderator ${n}`);
  const r = (await c(admin, 'POST', '/', { name: `Forum Trades ${n}`, industryIds: [await industryId(t, 'construction')] })).json(); cid = r.id; slug = r.slug;
  await c(a.user, 'POST', `/${cid}/join`, {});
  expect((await c(admin, 'POST', `/${cid}/moderators`, { userId: mod.user.id })).statusCode).toBe(200);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Community forum', () => {
  let topic: string; let reply: string;
  it('members start topics and reply; non-members read but cannot post or reply', async () => {
    expect((await c(b.user, 'POST', `/${cid}/discussions`, { title: 'Outsider topic', body: 'Not a member yet' })).statusCode).toBe(403);
    const r = await c(a.user, 'POST', `/${cid}/discussions`, { title: `Lumber prices ${n}`, body: 'Where is everyone buying framing lumber this quarter?' });
    expect(r.statusCode, r.body).toBe(201); topic = r.json().id;
    const page = (await c(b.user, 'GET', `/${slug}`)).json();
    expect(page.forum).toEqual([expect.objectContaining({ id: topic, title: `Lumber prices ${n}`, author: expect.any(String), replies: 0, locked: false })]);
    expect((await net(b.user, 'POST', `/discussions/${topic}/replies`, { body: 'I am not a member' })).json().error).toBe('community_members_only');
    const rp = await net(mod.user, 'POST', `/discussions/${topic}/replies`, { body: 'Try the yard on Main Street.' });
    expect(rp.statusCode).toBe(201); reply = rp.json().id;
    expect((await net(a.user, 'POST', `/discussions/${topic}/replies`, { body: 'Thanks, will do.' })).statusCode).toBe(201);
    const d = (await net(b.user, 'GET', `/discussions/${topic}`)).json();
    expect(d.discussion).toMatchObject({ title: `Lumber prices ${n}`, community: slug });
    expect(d.replies.map((x: any) => x.body)).toEqual(['Try the yard on Main Street.', 'Thanks, will do.']);
    expect((await sys(`select title, link from notifications where user_id = $1 and event_key = 'discussion.reply' order by created_at desc limit 1`, [a.user.id])).rows[0])
      .toEqual({ title: 'New reply to your discussion', link: `/portal/communities/${cid}?topic=${topic}` });
    // Community topics stay out of the general discussion list.
    expect((await net(a.user, 'GET', '/discussions')).json().discussions.map((x: any) => x.id)).not.toContain(topic);
  });
  it('moderators lock and remove topics and replies; members cannot', async () => {
    expect((await c(a.user, 'POST', `/${cid}/discussions/${topic}/moderate`, { action: 'lock' })).statusCode).toBe(403);
    expect((await c(mod.user, 'POST', `/${cid}/discussions/${topic}/moderate`, { action: 'lock' })).statusCode).toBe(200);
    expect((await net(a.user, 'POST', `/discussions/${topic}/replies`, { body: 'One more' })).json().error).toBe('discussion_locked');
    expect((await c(mod.user, 'POST', `/${cid}/discussions/${topic}/moderate`, { action: 'unlock' })).statusCode).toBe(200);
    expect((await c(a.user, 'POST', `/${cid}/replies/${reply}/remove`)).statusCode).toBe(403);
    expect((await c(mod.user, 'POST', `/${cid}/replies/${reply}/remove`)).statusCode).toBe(200);
    expect((await net(a.user, 'GET', `/discussions/${topic}`)).json().replies.map((x: any) => x.body)).toEqual(['Thanks, will do.']);
    expect((await c(a.user, 'GET', `/${slug}`)).json().forum[0].replies).toBe(1);
    expect((await sys('select removed_by from discussion_replies where id = $1', [reply])).rows[0].removed_by).toBe(mod.user.id);
    expect((await c(mod.user, 'POST', `/${cid}/discussions/${topic}/moderate`, { action: 'remove' })).statusCode).toBe(200);
    expect((await c(a.user, 'GET', `/${slug}`)).json().forum).toEqual([]);
    expect((await net(a.user, 'GET', `/discussions/${topic}`)).statusCode).toBe(404);
    expect((await sys('select title, removed_by from discussions where id = $1', [topic])).rows[0]).toEqual({ title: `Lumber prices ${n}`, removed_by: mod.user.id });
    expect((await sys(`select action from audit_log where target_id = any($1::text[]) order by at, id`, [[topic, reply]])).rows.map(r => r.action))
      .toEqual(['community.topic_lock', 'community.topic_unlock', 'community.reply_remove', 'community.topic_remove']);
  });
});

describe('Community resources', () => {
  it('moderators add and remove educational resources; members see them; they stay out of the general library', async () => {
    const body = { title: `OSHA construction safety ${n}`, kind: 'official_source', url: 'https://www.osha.gov/construction', description: 'Federal construction safety rules.', source: 'U.S. Department of Labor, OSHA', reviewOn: '2027-06-30' };
    expect((await c(a.user, 'POST', `/${cid}/resources`, body)).statusCode).toBe(403);
    expect((await c(mod.user, 'POST', `/${cid}/resources`, { ...body, url: 'http://www.osha.gov/construction' })).statusCode).toBe(400);
    const r = await c(mod.user, 'POST', `/${cid}/resources`, body);
    expect(r.statusCode, r.body).toBe(201);
    expect((await c(b.user, 'GET', `/${slug}`)).json().resources).toEqual([{ id: r.json().id, title: body.title, kind: 'official_source', url: body.url, description: body.description, source: body.source, reviewOn: '2027-06-30' }]);
    expect((await net(a.user, 'GET', '/resources')).json().resources.map((x: any) => x.id)).not.toContain(r.json().id);
    expect((await c(a.user, 'POST', `/${cid}/resources/${r.json().id}/remove`)).statusCode).toBe(403);
    expect((await c(mod.user, 'POST', `/${cid}/resources/${r.json().id}/remove`)).statusCode).toBe(200);
    expect((await c(b.user, 'GET', `/${slug}`)).json().resources).toEqual([]);
  });
});
