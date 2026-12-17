import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { publishDuePosts } from '../src/routes/v1/social.js';

let t: TestApp; let admin: User; let A: Awaited<ReturnType<typeof makeActiveMember>>; let B: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); A = await makeActiveMember(t, admin, 'Feed Alpha'); B = await makeActiveMember(t, admin, 'Feed Bravo'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const post = (u: User, payload: Record<string, unknown>) => t.app.inject({ method: 'POST', url: '/v1/social/posts', headers: u.auth, payload });

describe('posting and visibility', () => {
  it('members-only posts are hidden from visitors; public posts are visible with a permalink and metadata', async () => {
    const m = (await post(A.user, { kind: 'text', body: 'Members only update #roofing', visibility: 'members' })).json();
    const p = (await post(A.user, { kind: 'announcement', body: 'Open house Friday #Dallas', visibility: 'public', businessId: A.business.id })).json();
    const visitor = (await t.app.inject({ method: 'GET', url: '/v1/social/feed' })).json();
    expect(visitor.posts.map((x: any) => x.id)).toContain(p.id);
    expect(visitor.posts.map((x: any) => x.id)).not.toContain(m.id);
    expect((await t.app.inject({ method: 'GET', url: `/v1/social/posts/${m.id}` })).statusCode).toBe(404);
    const one = (await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}` })).json();
    expect(one.post.hashtags).toEqual(['dallas']);
    expect(one.meta.canonical).toContain(`/social/p/${p.id}`);
    expect(one.meta.indexable).toBe(false); // PUBLIC_INDEXING is off until approved
    const member = (await t.app.inject({ method: 'GET', url: '/v1/social/feed', headers: B.user.auth })).json();
    expect(member.posts.map((x: any) => x.id)).toEqual(expect.arrayContaining([m.id, p.id]));
  });

  it('non-members cannot post, comment or react', async () => {
    const u = await register(t);
    expect((await post(u, { kind: 'text', body: 'hello' })).statusCode).toBe(403);
    const p = (await post(A.user, { kind: 'text', body: 'Public question', visibility: 'public' })).json();
    expect((await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/comments`, headers: u.auth, payload: { body: 'hi' } })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/react`, headers: u.auth, payload: { kind: 'like' } })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/comments`, payload: { body: 'hi' } })).statusCode).toBe(401);
  });

  it('counts come only from recorded reactions and comments, and notify the author once', async () => {
    const p = (await post(A.user, { kind: 'text', body: 'Count me' })).json();
    await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/react`, headers: B.user.auth, payload: { kind: 'like' } });
    await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/react`, headers: B.user.auth, payload: { kind: 'celebrate' } });
    const c = (await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/comments`, headers: B.user.auth, payload: { body: 'Great work' } })).json();
    await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/comments`, headers: A.user.auth, payload: { body: 'Thanks', parentId: c.id } });
    const one = (await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}`, headers: B.user.auth })).json();
    expect(one.post.counts).toEqual({ reactions: 1, comments: 2, reposts: 0 });
    expect(one.post.myReaction).toBe('celebrate');
    const notes = (await t.app.inject({ method: 'GET', url: '/v1/notifications', headers: A.user.auth })).json().notifications.filter((n: any) => n.event === 'post.comment');
    expect(notes).toHaveLength(1);
    const replies = (await t.app.inject({ method: 'GET', url: '/v1/notifications', headers: B.user.auth })).json().notifications.filter((n: any) => n.title.includes('replied'));
    expect(replies).toHaveLength(1);
    const comments = (await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}/comments`, headers: B.user.auth })).json().comments;
    expect(comments[1].parentId).toBe(c.id);
  });

  it('repost and quote repost count once each; reposting twice does not double count', async () => {
    const p = (await post(A.user, { kind: 'text', body: 'Share this', visibility: 'public' })).json();
    await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/repost`, headers: B.user.auth, payload: {} });
    await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/repost`, headers: B.user.auth, payload: {} });
    await post(B.user, { kind: 'text', body: 'Worth reading', quoteOf: p.id });
    const one = (await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}` })).json();
    expect(one.post.counts.reposts).toBe(2);
  });

  it('polls accept one vote per member', async () => {
    const p = (await post(A.user, { kind: 'poll', body: 'Best day for mixers?', pollOptions: ['Tuesday', 'Thursday'] })).json();
    const view = (await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}`, headers: B.user.auth })).json();
    const opt = view.post.poll.options[1].id;
    expect((await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/vote`, headers: B.user.auth, payload: { optionId: opt } })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'POST', url: `/v1/social/posts/${p.id}/vote`, headers: B.user.auth, payload: { optionId: opt } })).statusCode).toBe(400);
    const after = (await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}`, headers: B.user.auth })).json();
    expect(after.post.poll.options[1].votes).toBe(1);
    expect(after.post.poll.myVote).toBe(opt);
  });

  it('scheduled posts publish only when due; edits and deletes propagate', async () => {
    const soon = new Date(Date.now() + 60_000).toISOString();
    const p = (await post(A.user, { kind: 'text', body: 'Coming soon', action: 'schedule', scheduledAt: soon, visibility: 'public' })).json();
    expect(p.status).toBe('scheduled');
    expect((await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}` })).statusCode).toBe(404);
    await publishDuePosts(t.db);
    expect((await t.db.system(s => s.query('select status from posts where id = $1', [p.id]))).rows[0].status).toBe('scheduled');
    await t.db.system(s => s.query(`update posts set scheduled_at = now() - interval '1 second' where id = $1`, [p.id]));
    expect(await publishDuePosts(t.db)).toBeGreaterThanOrEqual(1);
    expect((await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}` })).statusCode).toBe(200);
    await t.app.inject({ method: 'PUT', url: `/v1/social/posts/${p.id}`, headers: A.user.auth, payload: { body: 'Now live #updated', visibility: 'public' } });
    const edited = (await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}` })).json();
    expect(edited.post.body).toBe('Now live #updated'); expect(edited.post.editedAt).toBeTruthy();
    await t.app.inject({ method: 'DELETE', url: `/v1/social/posts/${p.id}`, headers: A.user.auth });
    expect((await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}` })).statusCode).toBe(404);
  });

  it('filters: following, opportunities, hashtag; block hides content both ways', async () => {
    const o = (await post(B.user, { kind: 'opportunity', body: 'Need a subcontractor #bid', businessId: B.business.id })).json();
    await t.app.inject({ method: 'POST', url: '/v1/social/follow', headers: A.user.auth, payload: { targetType: 'business', targetId: B.business.id, follow: true } });
    const following = (await t.app.inject({ method: 'GET', url: '/v1/social/feed?filter=following', headers: A.user.auth })).json();
    expect(following.posts.every((x: any) => x.business?.id === B.business.id || x.author.id === B.user.id)).toBe(true);
    expect(following.posts.map((x: any) => x.id)).toContain(o.id);
    const opp = (await t.app.inject({ method: 'GET', url: '/v1/social/feed?filter=opportunities', headers: A.user.auth })).json();
    expect(opp.posts.every((x: any) => ['opportunity', 'collaboration', 'referral_request', 'job'].includes(x.kind))).toBe(true);
    const tag = (await t.app.inject({ method: 'GET', url: '/v1/social/feed?hashtag=bid', headers: A.user.auth })).json();
    expect(tag.posts.map((x: any) => x.id)).toContain(o.id);
    const ranked = await t.app.inject({ method: 'GET', url: '/v1/social/feed?order=ranked', headers: A.user.auth });
    expect(ranked.json().order).toBe('ranked');
    await t.app.inject({ method: 'POST', url: '/v1/social/block', headers: A.user.auth, payload: { userId: B.user.id, block: true } });
    const afterBlock = (await t.app.inject({ method: 'GET', url: '/v1/social/feed', headers: A.user.auth })).json();
    expect(afterBlock.posts.some((x: any) => x.author.id === B.user.id)).toBe(false);
    const theirView = (await t.app.inject({ method: 'GET', url: '/v1/social/feed', headers: B.user.auth })).json();
    expect(theirView.posts.some((x: any) => x.author.id === A.user.id)).toBe(false);
    const list = (await t.app.inject({ method: 'GET', url: '/v1/social/blocks', headers: A.user.auth })).json().blocks;
    expect(list).toHaveLength(1);
    const bName = (await t.db.system(x => x.query('select display_name from users where id = $1', [B.user.id]))).rows[0].display_name;
    // A is an ordinary member here, so this also checks the name reaches a member who cannot read other users' rows.
    expect(list[0]).toMatchObject({ userId: B.user.id, name: bName, blockedAt: expect.any(String) });
    expect(bName).not.toBe('Former member');
    expect((await t.app.inject({ method: 'GET', url: '/v1/social/blocks', headers: B.user.auth })).json().blocks).toHaveLength(0);
    await t.app.inject({ method: 'POST', url: '/v1/social/block', headers: A.user.auth, payload: { userId: B.user.id, block: false } });
    expect((await t.app.inject({ method: 'GET', url: '/v1/social/blocks', headers: A.user.auth })).json().blocks).toHaveLength(0);
  });

  it('pausing public publishing hides public posts from visitors at once', async () => {
    const p = (await post(A.user, { kind: 'text', body: 'Public now', visibility: 'public' })).json();
    await t.app.inject({ method: 'POST', url: '/v1/admin/controls/publishing.public_paused', headers: admin.auth, payload: { enabled: true, reason: 'Emergency test' } });
    expect((await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}` })).statusCode).toBe(404);
    await t.app.inject({ method: 'POST', url: '/v1/admin/controls/publishing.public_paused', headers: admin.auth, payload: { enabled: false, reason: 'Test done' } });
    expect((await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}` })).statusCode).toBe(200);
  });
});

describe('moderation', () => {
  it('report, remove, appeal decided by a different moderator, restore', async () => {
    const p = (await post(A.user, { kind: 'text', body: 'Questionable', visibility: 'public' })).json();
    await t.app.inject({ method: 'POST', url: '/v1/moderation/reports', headers: B.user.auth, payload: { targetType: 'post', targetId: p.id, reason: 'spam' } });
    const q = (await t.app.inject({ method: 'GET', url: '/v1/moderation/queue', headers: admin.auth })).json();
    expect(q.items.find((x: any) => x.targetId === p.id)?.reports).toBe(1);
    const act = (await t.app.inject({ method: 'POST', url: '/v1/moderation/actions', headers: admin.auth, payload: { targetType: 'post', targetId: p.id, action: 'remove', reason: 'Spam per community standards' } })).json();
    expect((await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}` })).statusCode).toBe(404);
    const ap = (await t.app.inject({ method: 'POST', url: '/v1/moderation/appeals', headers: A.user.auth, payload: { actionId: act.actionId, statement: 'This was a real announcement for members.' } })).json();
    const same = await t.app.inject({ method: 'POST', url: `/v1/moderation/appeals/${ap.id}/decide`, headers: admin.auth, payload: { decision: 'reversed', note: 'Reviewing my own call' } });
    expect(same.json().error).toBe('independent_reviewer_required');
    const admin2 = await makeAdmin(t);
    expect((await t.app.inject({ method: 'POST', url: `/v1/moderation/appeals/${ap.id}/decide`, headers: admin2.auth, payload: { decision: 'reversed', note: 'Legitimate announcement' } })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: `/v1/social/posts/${p.id}` })).statusCode).toBe(200);
  });
});

describe('messages', () => {
  it('are encrypted at rest and private to the conversation', async () => {
    const c = (await t.app.inject({ method: 'POST', url: '/v1/messages/conversations', headers: A.user.auth, payload: { memberIds: [B.user.id] } })).json();
    const again = (await t.app.inject({ method: 'POST', url: '/v1/messages/conversations', headers: B.user.auth, payload: { memberIds: [A.user.id] } })).json();
    expect(again.id).toBe(c.id);
    await t.app.inject({ method: 'POST', url: `/v1/messages/conversations/${c.id}/messages`, headers: A.user.auth, payload: { body: 'The bid number is 2026-114' } });
    const raw = (await t.db.system(s => s.query('select body_enc from messages where conversation_id = $1', [c.id]))).rows[0].body_enc;
    expect(raw).not.toContain('2026-114');
    const list = (await t.app.inject({ method: 'GET', url: `/v1/messages/conversations/${c.id}/messages`, headers: B.user.auth })).json();
    expect(list.messages[0].body).toBe('The bid number is 2026-114');
    const outsider = await makeActiveMember(t, admin, 'Outsider Co');
    expect((await t.app.inject({ method: 'GET', url: `/v1/messages/conversations/${c.id}/messages`, headers: outsider.user.auth })).statusCode).toBe(404);
    const push = (await t.db.system(s => s.query(`select body_text from outbound_messages where user_id = $1 and template_key = 'message.new'`, [B.user.id]))).rows;
    expect(push.every(m => !m.body_text.includes('2026-114'))).toBe(true);
  });
});
