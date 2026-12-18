// RR-142 (C21-0029; matching member app R-140): questions and answers in the feed. A Question post; answers are top-level comments; the
// Questions filter with All, Waiting for an answer and Answered and their counts; only the member who asked marks another member's answer,
// moves the mark or takes it off; the member whose answer is marked is told; a removed answer never counts.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let ask: M; let x: M; let y: M;
const n = Math.random().toString(36).slice(2, 8);
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/social' + url, headers: u.auth, payload: payload as any });
const feed = async (u: User, answered = 'all') => (await inj(u, 'GET', `/feed?filter=questions&answered=${answered}&q=${n}&limit=50`)).json();
const view = async (u: User, id: string) => (await inj(u, 'GET', `/posts/${id}`)).json().post;
const notes = async (u: User) => (await t.db.system(s => s.query(`select title, link from notifications where user_id = $1 and title like '%answer%' order by created_at`, [u.id]))).rows;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  [ask, x, y] = [await makeActiveMember(t, admin, `Asking Roofers ${n}`), await makeActiveMember(t, admin, `Answer Electric ${n}`), await makeActiveMember(t, admin, `Answer Plumbing ${n}`)];
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('questions and answers', () => {
  let q1 = ''; let q2 = ''; let ax = ''; let ay = ''; let own = '';
  it('a Question is listed under Questions with Waiting for an answer and the answer count; counts for the three filters', async () => {
    const before = (await feed(ask.user)).questionCounts;
    const post = async (kind: string, body: string) => (await inj(ask.user, 'POST', '/posts', { kind, body: `${body} ${n}`, businessId: ask.business.id })).json().id as string;
    q1 = await post('question', 'Who installs commercial EV chargers in Plano?'); q2 = await post('question', 'Best bonding company for city bids?');
    const other = await post('text', 'Not a question');
    ax = (await inj(x.user, 'POST', `/posts/${q1}/comments`, { body: 'We do, licensed in Texas.' })).json().id;
    ay = (await inj(y.user, 'POST', `/posts/${q1}/comments`, { body: 'Try our partner in Frisco.' })).json().id;
    await inj(x.user, 'POST', `/posts/${q1}/comments`, { body: 'Reply under an answer', parentId: ay });
    own = (await inj(ask.user, 'POST', `/posts/${q1}/comments`, { body: 'Thanks, anyone else?' })).json().id;
    const f = await feed(x.user);
    expect(f.posts.map((p: any) => p.id).sort()).toEqual([q1, q2].sort());
    expect(f.posts.map((p: any) => p.id)).not.toContain(other);
    expect(f.posts.find((p: any) => p.id === q1).question).toEqual({ answered: false, statusLabel: 'Waiting for an answer', answers: 3, answerId: null, answerBy: null, answeredAt: null });
    expect(f.questionCounts).toEqual({ all: before.all + 2, waiting: before.waiting + 2, answered: before.answered });
    expect((await view(x.user, other)).question).toBeNull();
    expect((await notes(ask.user)).map(r => r.title)).toEqual(expect.arrayContaining([expect.stringMatching(/answered your question$/)]));
  });

  it('only the member who asked marks an answer from another member; the mark moves and comes off; the answerer is told', async () => {
    expect((await inj(x.user, 'POST', `/posts/${q1}/answer`, { commentId: ax })).json().error).toBe('asker_only');
    expect((await inj(ask.user, 'POST', `/posts/${q1}/answer`, { commentId: own })).json().error).toBe('own_answer');
    const reply = (await t.db.system(s => s.query('select id from comments where post_id = $1 and parent_id is not null', [q1]))).rows[0].id;
    expect((await inj(ask.user, 'POST', `/posts/${q1}/answer`, { commentId: reply })).json().error).toBe('not_an_answer');
    expect((await inj(ask.user, 'POST', `/posts/${q2}/answer`, { commentId: ax })).json().error).toBe('not_an_answer');
    const txt = (await t.db.system(s => s.query(`select id from posts where body = $1`, [`Not a question ${n}`]))).rows[0].id;
    expect((await inj(ask.user, 'POST', `/posts/${txt}/answer`, { commentId: null })).json().error).toBe('not_a_question');
    expect((await inj(ask.user, 'POST', `/posts/${q1}/answer`, { commentId: ax })).json()).toEqual({ ok: true });
    let q = (await view(y.user, q1)).question;
    expect(q).toMatchObject({ answered: true, statusLabel: 'Answered', answerId: ax, answerBy: { id: x.user.id } });
    expect(q.answeredAt).toBeTruthy();
    expect(await notes(x.user)).toEqual([{ title: `Asking Roofers ${n} marked your answer as the answer to their question`, link: `/social/p/${q1}` }]);
    expect((await feed(ask.user, 'answered')).posts.map((p: any) => p.id)).toEqual([q1]);
    expect((await feed(ask.user, 'waiting')).posts.map((p: any) => p.id)).toEqual([q2]);
    expect((await inj(ask.user, 'POST', `/posts/${q1}/answer`, { commentId: ay })).json()).toEqual({ ok: true });
    expect((await view(x.user, q1)).question).toMatchObject({ answerId: ay, answerBy: { id: y.user.id } });
    expect((await notes(y.user)).map(r => r.title)).toEqual([`Asking Roofers ${n} marked your answer as the answer to their question`]);
    expect((await inj(ask.user, 'POST', `/posts/${q1}/answer`, { commentId: null })).json()).toEqual({ ok: true });
    expect((await view(x.user, q1)).question).toMatchObject({ answered: false, statusLabel: 'Waiting for an answer', answerId: null });
  });

  it('a removed answer never counts: the question goes back to Waiting and the answer count drops', async () => {
    expect((await inj(ask.user, 'POST', `/posts/${q1}/answer`, { commentId: ay })).json()).toEqual({ ok: true });
    expect((await inj(y.user, 'PATCH', `/comments/${ay}`, { delete: true })).statusCode).toBe(200);
    const q = (await view(ask.user, q1)).question;
    expect(q).toMatchObject({ answered: false, statusLabel: 'Waiting for an answer', answerId: null, answers: 2 });
    expect((await feed(ask.user, 'answered')).posts.map((p: any) => p.id)).toEqual([]);
    expect((await inj(ask.user, 'POST', `/posts/${q1}/answer`, { commentId: ay })).json().error).toBe('not_an_answer');
  });
});
