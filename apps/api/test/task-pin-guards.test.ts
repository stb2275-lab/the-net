// RR-149 (verifier notes on RR-141 and RR-143): at the database, under the runtime role, a task's assignee cannot reassign it, change its
// due date, title or adder, or mark it done in someone else's name; and a post's author cannot pin their own post (only content.moderate,
// as the signed-in user). The task and pin routes still work.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let a: M; let b: M; let room: string; let assoc: string;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const as = (u: User, q: string, p: unknown[] = [], mfa = false) => t.db.tx({ userId: u.id, mfa, associationId: assoc }, x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  [host, a, b] = [await makeActiveMember(t, admin, 'Guard Host'), await makeActiveMember(t, admin, 'Guard Alpha'), await makeActiveMember(t, admin, 'Guard Beta')];
  assoc = (await sys('select association_id x from businesses where id = $1', [host.business.id])).rows[0].x;
  room = (await inj(host.user, 'POST', '/spotlight/rooms', { name: 'Guard room', kind: 'project', openToJoin: false, businessId: host.business.id })).json().id;
  for (const m of [a, b]) {
    const inv = (await inj(host.user, 'POST', `/spotlight/rooms/${room}/invites`, { businessId: m.business.id })).json();
    expect((await inj(m.user, 'POST', `/spotlight/room-invites/${inv.id}`, { accept: true })).statusCode).toBe(200);
  }
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Room task guard', () => {
  it('the assignee marks done as themselves only, and cannot reassign, change the due date, title or adder', async () => {
    const id = (await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks`, { title: 'Order the steel', assignedTo: b.user.id })).json().id;
    expect(id).toBeTruthy();
    await expect(as(b.user, 'update collab_room_tasks set assigned_to = $2 where id = $1', [id, a.user.id])).rejects.toThrow(/reassign/);
    await expect(as(b.user, `update collab_room_tasks set due_on = current_date + 30 where id = $1`, [id])).rejects.toThrow(/reassign/);
    await expect(as(b.user, `update collab_room_tasks set created_by = app.uid() where id = $1`, [id])).rejects.toThrow(/cannot change/);
    await expect(as(b.user, `update collab_room_tasks set title = 'Changed' where id = $1`, [id])).rejects.toThrow(/cannot change/);
    await expect(as(b.user, `update collab_room_tasks set done_at = now(), done_by = $2 where id = $1`, [id, a.user.id])).rejects.toThrow(/signed-in user/);
    expect((await sys('select assigned_to, title, created_by, done_by from collab_room_tasks where id = $1', [id])).rows[0]).toEqual({ assigned_to: b.user.id, title: 'Order the steel', created_by: a.user.id, done_by: null });
    const re = await inj(host.user, 'POST', `/spotlight/rooms/${room}/tasks/${id}`, { assignedTo: a.user.id }); expect(re.statusCode, re.body).toBe(200);
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/tasks/${id}`, { done: true })).statusCode).toBe(200);
    expect((await sys('select assigned_to, done_by from collab_room_tasks where id = $1', [id])).rows[0]).toEqual({ assigned_to: a.user.id, done_by: a.user.id });
  });
});

describe('Post pin guard', () => {
  it('an author cannot pin their own post; the office pins as itself through the route', async () => {
    const id = (await inj(a.user, 'POST', '/social/posts', { kind: 'announcement', body: 'Guarded notice for members', businessId: a.business.id })).json().id;
    expect(id).toBeTruthy();
    await expect(as(a.user, 'update posts set pinned_at = now(), pinned_by = app.uid() where id = $1', [id])).rejects.toThrow(/only the office/);
    await expect(as(admin, 'update posts set pinned_at = now(), pinned_by = $2 where id = $1', [id, a.user.id], true)).rejects.toThrow(/signed-in user/);
    expect((await sys('select pinned_at from posts where id = $1', [id])).rows[0].pinned_at).toBeNull();
    expect((await inj(admin, 'POST', `/social/posts/${id}/pin`, { pinned: true })).statusCode).toBe(200);
    expect((await sys('select pinned_by from posts where id = $1', [id])).rows[0].pinned_by).toBe(admin.id);
    expect((await inj(admin, 'POST', `/social/posts/${id}/pin`, { pinned: false })).statusCode).toBe(200);
    expect((await as(a.user, `update posts set body = 'Guarded notice for members, edited' where id = $1`, [id])).rowCount).toBe(1);
  });
});
