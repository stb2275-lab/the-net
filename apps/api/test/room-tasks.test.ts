// RR-141 (C21-0211): task assignments inside a collaboration room, for people in the room only, with every change in the room history.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let a: M; let b: M; let out: M; let room: string;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
const day = (n: number) => { const d = new Date(Date.now() + n * 864e5); return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); };
const plans = async (u: User) => (await inj(u, 'GET', `/spotlight/rooms/${room}/plans`)).json();
const notes = async (u: User) => (await t.db.system(x => x.query(`select title, link from notifications where user_id = $1 and title like 'Task for you%' order by created_at`, [u.id]))).rows;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  [host, a, b, out] = [await makeActiveMember(t, admin, 'Room Task Host'), await makeActiveMember(t, admin, 'Room Task Alpha'), await makeActiveMember(t, admin, 'Room Task Beta'), await makeActiveMember(t, admin, 'Room Task Outsider')];
  room = (await inj(host.user, 'POST', '/spotlight/rooms', { name: 'Frisco build team', kind: 'project', openToJoin: false, businessId: host.business.id })).json().id;
  for (const m of [a, b]) {
    const inv = (await inj(host.user, 'POST', `/spotlight/rooms/${room}/invites`, { businessId: m.business.id })).json();
    expect((await inj(m.user, 'POST', `/spotlight/room-invites/${inv.id}`, { accept: true })).statusCode).toBe(200);
  }
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Room tasks', () => {
  it('people in the room add tasks for a person in the room; the person assigned is told in the app; status Open, Overdue or Done', async () => {
    let p = await plans(a.user);
    expect(p.taskSummary).toBe('No tasks yet');
    expect(p.people.map((x: any) => x.id).sort()).toEqual([host.user.id, a.user.id, b.user.id].sort());
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks`, { title: 'Get the permit', assignedTo: out.user.id })).json().error).toBe('not_in_room');
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks`, { title: 'x', assignedTo: b.user.id })).statusCode).toBe(400);
    expect((await inj(out.user, 'POST', `/spotlight/rooms/${room}/tasks`, { title: 'Get the permit', assignedTo: out.user.id })).statusCode).toBe(404);
    expect((await inj(out.user, 'GET', `/spotlight/rooms/${room}/plans`)).statusCode).toBe(404);
    const t1 = (await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks`, { title: 'Get the permit', assignedTo: b.user.id, dueOn: day(5) })).json().id;
    const t2 = (await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks`, { title: 'Send the drawings', assignedTo: b.user.id, dueOn: day(-1) })).json().id;
    const t3 = (await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks`, { title: 'Book the crane', assignedTo: a.user.id, dueOn: '' })).json().id;
    expect([t1, t2, t3].every(Boolean)).toBe(true);
    p = await plans(b.user);
    expect(p.tasks.map((x: any) => [x.title, x.statusLabel, x.assignedTo.id, x.mine])).toEqual([
      ['Send the drawings', 'Overdue', b.user.id, true], ['Get the permit', 'Open', b.user.id, true], ['Book the crane', 'Open', a.user.id, false]]);
    expect(p.tasks[2].dueOn).toBeNull();
    expect(p.taskSummary).toBe('0 of 3 tasks done');
    expect((await notes(b.user)).map(x => x.title)).toEqual(['Task for you in Frisco build team: Get the permit', 'Task for you in Frisco build team: Send the drawings']);
    expect((await notes(b.user))[0].link).toBe(`/portal/rooms?id=${room}`);
    expect(await notes(a.user)).toEqual([]);
  });

  it('the person assigned, the person who added it or the host marks done or reopens; only the adder or host reassigns, to a person in the room', async () => {
    const p0 = await plans(host.user);
    const id = (n: string) => p0.tasks.find((x: any) => x.title === n).id;
    const permit = id('Get the permit'); const crane = id('Book the crane');
    expect((await inj(b.user, 'POST', `/spotlight/rooms/${room}/tasks/${crane}`, { done: true })).json().error).toBe('assignee_creator_or_host');
    expect((await inj(b.user, 'POST', `/spotlight/rooms/${room}/tasks/${permit}`, { done: true })).json()).toEqual({ ok: true });
    let p = await plans(a.user);
    expect(p.tasks.find((x: any) => x.id === permit)).toMatchObject({ status: 'done', statusLabel: 'Done', doneBy: expect.any(String), canReassign: false });
    expect(p.taskSummary).toBe('1 of 3 tasks done');
    expect((await inj(host.user, 'POST', `/spotlight/rooms/${room}/tasks/${permit}`, { done: false })).json()).toEqual({ ok: true });
    expect((await plans(a.user)).tasks.find((x: any) => x.id === permit)).toMatchObject({ statusLabel: 'Open', doneBy: null, doneAt: null });
    expect((await inj(b.user, 'POST', `/spotlight/rooms/${room}/tasks/${permit}`, { assignedTo: host.user.id })).json().error).toBe('creator_or_host');
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks/${permit}`, { assignedTo: out.user.id })).json().error).toBe('not_in_room');
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks/${permit}`, {})).json().error).toBe('nothing_to_change');
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks/${permit}`, { assignedTo: host.user.id })).json()).toEqual({ ok: true });
    p = await plans(host.user);
    expect(p.tasks.find((x: any) => x.id === permit)).toMatchObject({ assignedTo: { id: host.user.id }, mine: true, canMark: true, canReassign: true });
    expect((await notes(host.user)).map(x => x.title)).toEqual(['Task for you in Frisco build team: Get the permit']);
    expect((await inj(host.user, 'POST', `/spotlight/rooms/${room}/tasks/${crane}`, { done: true })).json()).toEqual({ ok: true });
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks/${crane}`, { assignedTo: b.user.id })).json().error).toBe('task_done');
    expect(p.history.slice(0, 3).map((h: any) => [h.action, h.detail])).toEqual([
      ['task_reassigned', expect.stringMatching(/^Get the permit, now assigned to /)], ['task_reopened', 'Get the permit'], ['task_done', 'Get the permit']]);
    p = await plans(b.user);
    expect(p.history.filter((h: any) => h.action === 'task_added').length).toBe(3);
    const direct = await t.db.tx({ userId: out.user.id, mfa: false, associationId: (await t.db.system(x => x.query('select association_id x from businesses where id = $1', [host.business.id]))).rows[0].x },
      x => x.query('select count(*)::int n from collab_room_tasks where room_id = $1', [room]));
    expect(direct.rows[0].n).toBe(0);
  });
});
