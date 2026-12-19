import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User, approveInstructor } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/classroom' + url, headers: u ? u.auth : {}, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Alpha Teaching');
  b = await makeActiveMember(t, admin, 'Beta Learning');
  c = await makeActiveMember(t, admin, 'Gamma Liking');
  await approveInstructor(t, admin, a.user, ['govcon']);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Classroom', () => {
  let course = ''; let lesson = ''; let quiz = ''; let qids: string[] = [];
  it('a member builds a course that an approver publishes', async () => {
    const cr = await inj(a.user, 'POST', '/courses', { title: 'Winning city bids', summary: 'How to find and answer municipal bids in DFW', category: 'govcon' });
    expect(cr.statusCode, cr.body).toBe(201);
    course = cr.json().id;
    const mod = (await inj(a.user, 'POST', `/courses/${course}/modules`, { title: 'Getting registered' })).json().id;
    expect((await inj(b.user, 'POST', `/courses/${course}/modules`, { title: 'Not mine' })).statusCode).toBe(403);
    lesson = (await inj(a.user, 'POST', `/modules/${mod}/lessons`, { title: 'Register in SAM', kind: 'text', body: 'Start at sam.gov' })).json().id;
    quiz = (await inj(a.user, 'POST', `/modules/${mod}/lessons`, { title: 'Check yourself', kind: 'quiz', position: 1, questions: [
      { prompt: 'Where do federal vendors register', options: ['SAM.gov', 'A city website'], correctIndex: 0 }, { prompt: 'Is registration free', options: ['Yes', 'No'], correctIndex: 0 }] })).json().id;
    expect((await inj(a.user, 'POST', `/courses/${course}/status`, { status: 'published' })).statusCode).toBe(403);
    expect((await inj(admin, 'POST', `/courses/${course}/status`, { status: 'published' })).statusCode).toBe(200);
    const view = (await inj(b.user, 'GET', `/courses/${course}`)).json();
    const q = view.modules[0].lessons.find((l: any) => l.id === quiz);
    expect(q.questions[0]).not.toHaveProperty('correctIndex');
    qids = q.questions.map((x: any) => x.id);
  });
  it('quizzes need 70 percent; finishing every lesson issues a checkable certificate and points', async () => {
    expect((await inj(b.user, 'POST', `/lessons/${lesson}/complete`, {})).json()).toMatchObject({ completed: true, points: 2 });
    expect((await inj(b.user, 'POST', `/lessons/${quiz}/complete`, { answers: { [qids[0]!]: 1, [qids[1]!]: 0 } })).json()).toMatchObject({ completed: false, score: 50 });
    const done = (await inj(b.user, 'POST', `/lessons/${quiz}/complete`, { answers: { [qids[0]!]: 0, [qids[1]!]: 0 } })).json();
    expect(done).toMatchObject({ completed: true, score: 100 });
    expect(done.certificate).toMatch(/^NET-C-\d{4}-\d{6}$/);
    expect((await inj(null, 'GET', `/certificates/${done.certificate}`)).json().certificate).toMatchObject({ course: 'Winning city bids', holder: 'Beta Learning Owner' });
    expect((await inj(b.user, 'POST', `/lessons/${lesson}/complete`, {})).json().points).toBe(0);
    const me = (await inj(b.user, 'GET', '/points/me')).json();
    expect(me).toMatchObject({ points: 14, level: 2, levelName: 'Active Member' });
  });
  it('locks a course above the member level', async () => {
    const hi = (await inj(a.user, 'POST', '/courses', { title: 'Advanced capture', summary: 'For seasoned bidders only', category: 'govcon', minLevel: 5 })).json().id;
    const m = (await inj(a.user, 'POST', `/courses/${hi}/modules`, { title: 'One' })).json().id;
    const l = (await inj(a.user, 'POST', `/modules/${m}/lessons`, { title: 'Secret', kind: 'text', body: 'Hidden until level 5' })).json().id;
    await inj(admin, 'POST', `/courses/${hi}/status`, { status: 'published' });
    const v = (await inj(b.user, 'GET', `/courses/${hi}`)).json();
    expect(v.course.locked).toBe(true);
    expect(v.modules[0].lessons[0].body).toBeNull();
    expect((await inj(b.user, 'POST', `/lessons/${l}/complete`, {})).json().error).toBe('level_locked');
  });
});

describe('points from real activity', () => {
  it('a like gives the author one point, once per member, never for your own post', async () => {
    const p = await t.app.inject({ method: 'POST', url: '/v1/social/posts', headers: a.user.auth, payload: { kind: 'text', body: 'Hello members', visibility: 'members', businessId: a.business.id, action: 'publish' } });
    const id = p.json().id ?? p.json().post?.id;
    const before = (await inj(a.user, 'GET', '/points/me')).json().points;
    await t.app.inject({ method: 'POST', url: `/v1/social/posts/${id}/react`, headers: c.user.auth, payload: { kind: 'like' } });
    await t.app.inject({ method: 'POST', url: `/v1/social/posts/${id}/react`, headers: c.user.auth, payload: { kind: null } });
    await t.app.inject({ method: 'POST', url: `/v1/social/posts/${id}/react`, headers: c.user.auth, payload: { kind: 'like' } });
    await t.app.inject({ method: 'POST', url: `/v1/social/posts/${id}/react`, headers: a.user.auth, payload: { kind: 'like' } });
    expect((await inj(a.user, 'GET', '/points/me')).json().points).toBe(before + 1);
    const ledger = await t.db.system(s => s.query('update point_ledger set points = 99 where user_id = $1', [a.user.id]).catch((e: Error) => e.message));
    expect(String(ledger)).toMatch(/append/i);
  });
  it('offers no leaderboard, and only administrators change levels', async () => {
    expect((await inj(c.user, 'GET', '/leaderboard?period=month')).statusCode).toBe(404);
    expect((await inj(a.user, 'PUT', '/levels/2', { name: 'Active Member', minPoints: 7 })).statusCode).toBe(403);
    expect((await inj(admin, 'PUT', '/levels/2', { name: 'Active Member', minPoints: 25 })).json().error).toBe('thresholds_order');
    expect((await inj(admin, 'PUT', '/levels/2', { name: 'Active Member', minPoints: 7 })).statusCode).toBe(200);
    expect((await inj(admin, 'POST', '/points/adjust', { userId: b.user.id, points: -2, reason: 'Duplicate lesson record corrected' })).statusCode).toBe(201);
  });
});

describe('mentorship', () => {
  it('mutual consent, milestones, and private notes', async () => {
    expect((await inj(a.user, 'PUT', '/mentor-profile', { topics: 'Government contracting and bids', capacity: 1 })).statusCode).toBe(200);
    const m = await inj(b.user, 'POST', '/mentorships', { mentorUserId: a.user.id, goals: 'Win my first city contract' });
    expect(m.statusCode).toBe(201);
    expect((await inj(b.user, 'POST', `/mentorships/${m.json().id}`, { action: 'accept' })).statusCode).toBe(403);
    expect((await inj(a.user, 'POST', `/mentorships/${m.json().id}`, { action: 'accept' })).statusCode).toBe(200);
    expect((await inj(c.user, 'POST', '/mentorships', { mentorUserId: a.user.id, goals: 'Learn bidding too' })).json().error).toBe('mentor_full');
    await inj(a.user, 'POST', `/mentorships/${m.json().id}`, { action: 'add_milestone', title: 'Register in SAM' });
    await inj(b.user, 'POST', `/mentorships/${m.json().id}`, { action: 'notes', notes: 'Ask about bonding' });
    const mine = (await inj(b.user, 'GET', '/mentorships')).json().mentorships[0];
    expect(mine).toMatchObject({ role: 'mentee', myNotes: 'Ask about bonding', milestones: [{ title: 'Register in SAM', done: false }] });
    expect((await inj(a.user, 'GET', '/mentorships')).json().mentorships[0].myNotes).toBeNull();
  });
  it('the member list shows active members only, with a city summary, and is closed to non-members', async () => {
    const r = await inj(a.user, 'GET', '/members');
    expect(r.statusCode, r.body).toBe(200);
    const names = r.json().members.map((m: any) => m.business);
    expect(names).toEqual(expect.arrayContaining(['Alpha Teaching', 'Beta Learning', 'Gamma Liking']));
    expect(r.json().byCity.length).toBeGreaterThan(0);
    expect((await inj(a.user, 'GET', '/members?q=beta')).json().members.every((m: any) => /beta/i.test(m.business + m.name))).toBe(true);
    const outsider = await register(t, 'Outside Person');
    expect((await inj(outsider, 'GET', '/members')).statusCode).toBe(403);
  });
});
