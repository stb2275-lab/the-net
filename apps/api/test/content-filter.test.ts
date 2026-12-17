// RR-54 (mobile store review, Apple App Review Guideline 1.2: "a method for filtering objectionable material from being posted to the app").
// The administrator-maintained prohibited terms, used for storefront listings, now also screen post and comment text:
// a block term refuses the text, a review term holds the item out of view in the moderator queue until a moderator restores it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let A: Awaited<ReturnType<typeof makeActiveMember>>; let B: Awaited<ReturnType<typeof makeActiveMember>>;
const BLOCK = 'zqblockword'; const REVIEW = 'zqreviewword';
const call = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u ? u.auth : {}, payload: payload as any });
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); A = await makeActiveMember(t, admin, 'Filter Alpha'); B = await makeActiveMember(t, admin, 'Filter Bravo');
  expect((await call(admin, 'POST', '/v1/listings/moderation/prohibited-terms', { term: BLOCK, category: 'test block', action: 'block' })).statusCode).toBe(200);
  expect((await call(admin, 'POST', '/v1/listings/moderation/prohibited-terms', { term: REVIEW, category: 'test review', action: 'review' })).statusCode).toBe(200);
});
afterAll(async () => { await q('delete from prohibited_terms where term = any($1)', [[BLOCK, REVIEW]]); await t.app.close(); await t.db.close(); });
const queue = async () => (await call(admin, 'GET', '/v1/moderation/queue')).json().items as any[];
const feedIds = async (u: User | null) => (await call(u, 'GET', '/v1/social/feed')).json().posts.map((x: any) => x.id);

describe('objectionable content filter on posts and comments', () => {
  it('refuses a post or comment with a block term and saves nothing', async () => {
    const before = (await q('select count(*)::int n from posts where author_user_id = $1', [A.user.id]))[0].n;
    const r = await call(A.user, 'POST', '/v1/social/posts', { kind: 'text', body: `Buy this ${BLOCK} now`, visibility: 'public' });
    expect(r.statusCode).toBe(400); expect(r.json().error).toBe('prohibited_content');
    expect(r.json().message).toMatch(/not allowed/);
    expect((await call(A.user, 'POST', '/v1/social/posts', { kind: 'poll', body: 'Which one', pollOptions: ['Fine', `${BLOCK.toUpperCase()} option`] })).json().error).toBe('prohibited_content');
    expect((await q('select count(*)::int n from posts where author_user_id = $1', [A.user.id]))[0].n).toBe(before);
    const p = (await call(A.user, 'POST', '/v1/social/posts', { kind: 'text', body: 'A clean post for comments', visibility: 'public' })).json();
    expect(p.status).toBe('published');
    const c = await call(B.user, 'POST', `/v1/social/posts/${p.id}/comments`, { body: `that is ${BLOCK}` });
    expect(c.statusCode).toBe(400); expect(c.json().error).toBe('prohibited_content');
    expect((await q('select count(*)::int n from comments where post_id = $1', [p.id]))[0].n).toBe(0);
    // A word that only contains the term is not a match.
    expect((await call(A.user, 'POST', '/v1/social/posts', { kind: 'text', body: `x${BLOCK}x is fine`, visibility: 'members' })).statusCode).toBe(201);
  });

  it('holds a post with a review term out of the feed until a moderator restores it', async () => {
    const r = await call(A.user, 'POST', '/v1/social/posts', { kind: 'text', body: `Results ${REVIEW} for you`, visibility: 'public' });
    expect(r.statusCode).toBe(201); expect(r.json().status).toBe('held_for_review');
    const id = r.json().id;
    expect(await feedIds(null)).not.toContain(id); expect(await feedIds(B.user)).not.toContain(id);
    expect((await call(null, 'GET', `/v1/social/posts/${id}`)).statusCode).toBe(404);
    const item = (await queue()).find(i => i.targetId === id);
    expect(item).toMatchObject({ targetType: 'post', reasons: ['other'] });
    expect((await q('select detail from moderation_reports where target_id = $1', [id]))[0].detail).toContain(REVIEW);
    expect((await q("select title from notifications where user_id = $1 and event_key = 'moderation.decision'", [A.user.id])).map(x => x.title)).toContain('Your post is waiting for review');
    // The author cannot republish a held post by editing it.
    expect((await call(A.user, 'PUT', `/v1/social/posts/${id}`, { body: 'Edited clean text', visibility: 'public', action: 'publish' })).json().error).toBe('post_not_editable');
    expect((await call(admin, 'POST', '/v1/moderation/actions', { targetType: 'post', targetId: id, action: 'restore', reason: 'Reviewed and allowed' })).statusCode).toBe(200);
    expect(await feedIds(null)).toContain(id);
    expect((await queue()).find(i => i.targetId === id)).toBeUndefined();
  });

  it('a draft with a review term stays a draft, and is held when it is published', async () => {
    const d = (await call(A.user, 'POST', '/v1/social/posts', { kind: 'text', body: `Draft ${REVIEW}`, visibility: 'members', action: 'draft' })).json();
    expect(d.status).toBe('draft');
    const u = (await call(A.user, 'PUT', `/v1/social/posts/${d.id}`, { body: `Draft ${REVIEW} final`, visibility: 'members', action: 'publish' })).json();
    expect(u.status).toBe('held_for_review');
    expect((await q('select status from posts where id = $1', [d.id]))[0].status).toBe('removed');
    expect((await queue()).some(i => i.targetId === d.id)).toBe(true);
    const d2 = (await call(A.user, 'POST', '/v1/social/posts', { kind: 'text', body: 'Second draft', visibility: 'members', action: 'draft' })).json();
    expect((await call(A.user, 'PUT', `/v1/social/posts/${d2.id}`, { body: `Now ${BLOCK}`, visibility: 'members', action: 'publish' })).json().error).toBe('prohibited_content');
    expect((await q('select status, body from posts where id = $1', [d2.id]))[0]).toEqual({ status: 'draft', body: 'Second draft' });
  });

  it('moderators list and remove terms; members cannot', async () => {
    const tmp = 'zqtempterm';
    expect((await call(admin, 'POST', '/v1/listings/moderation/prohibited-terms', { term: tmp, category: 'test', action: 'block' })).statusCode).toBe(200);
    expect((await call(admin, 'GET', '/v1/listings/moderation/prohibited-terms')).json().terms).toContainEqual({ term: tmp, category: 'test', action: 'block' });
    expect((await call(A.user, 'GET', '/v1/listings/moderation/prohibited-terms')).statusCode).toBe(403);
    expect((await call(A.user, 'DELETE', '/v1/listings/moderation/prohibited-terms', { term: tmp })).statusCode).toBe(403);
    expect((await call(admin, 'DELETE', '/v1/listings/moderation/prohibited-terms', { term: tmp })).statusCode).toBe(200);
    expect((await call(admin, 'DELETE', '/v1/listings/moderation/prohibited-terms', { term: tmp })).statusCode).toBe(404);
    expect((await call(A.user, 'POST', '/v1/social/posts', { kind: 'text', body: `now ${tmp} is allowed`, visibility: 'members' })).json().status).toBe('published');
  });

  it('holds a comment with a review term, new or edited, and a restore shows it', async () => {
    const p = (await call(A.user, 'POST', '/v1/social/posts', { kind: 'text', body: 'Comment test post', visibility: 'public' })).json();
    const c = await call(B.user, 'POST', `/v1/social/posts/${p.id}/comments`, { body: `I say ${REVIEW}` });
    expect(c.statusCode).toBe(201); expect(c.json().status).toBe('held_for_review');
    const shown = async () => (await call(null, 'GET', `/v1/social/posts/${p.id}/comments`)).json().comments.map((x: any) => x.body);
    expect(await shown()).not.toContain(`I say ${REVIEW}`);
    expect((await queue()).find(i => i.targetId === c.json().id)).toMatchObject({ targetType: 'comment' });
    expect((await call(admin, 'POST', '/v1/moderation/actions', { targetType: 'comment', targetId: c.json().id, action: 'restore', reason: 'Allowed after review' })).statusCode).toBe(200);
    expect(await shown()).toContain(`I say ${REVIEW}`);
    const c2 = (await call(B.user, 'POST', `/v1/social/posts/${p.id}/comments`, { body: 'Plain comment' })).json();
    expect(c2.status).toBe('published');
    expect((await call(B.user, 'PATCH', `/v1/comments/${c2.id}`, { body: `now ${BLOCK}` })).statusCode).toBe(404);
    expect((await call(B.user, 'PATCH', `/v1/social/comments/${c2.id}`, { body: `now ${BLOCK}` })).json().error).toBe('prohibited_content');
    expect((await call(B.user, 'PATCH', `/v1/social/comments/${c2.id}`, { body: `now ${REVIEW}` })).json().status).toBe('held_for_review');
    expect(await shown()).not.toContain(`now ${REVIEW}`);
    expect(await shown()).not.toContain('Plain comment');
  });
});
