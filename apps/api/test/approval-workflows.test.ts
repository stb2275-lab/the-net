// RR-119 (PROMPT 18 S25-0611): configurable approval workflows. The office sets, for membership applications, Classroom courses and events,
// whether one or two different administrators must approve. With two, the first approval is recorded and the item waits; the same
// administrator approving again does not count twice; a second administrator completes it. Rejecting clears the recorded approvals.
// Changing a setting needs association.manage and is audited. Every setting is put back to one at the end.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeBusiness, register, type TestApp, type User, approveInstructor } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let admin2: User; let m1: User; let m2: User; let host: M;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const setKind = (kind: string, k: number) => go(admin, 'PUT', `/v1/admin/approval-workflows/${kind}`, { approvalsRequired: k });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); admin2 = await makeAdmin(t); m1 = await makeAdmin(t, 'membership_admin'); m2 = await makeAdmin(t, 'membership_admin');
  host = await makeActiveMember(t, admin, `Approvals Host ${n}`);
  await approveInstructor(t, admin, host.user, ['operations']);
});
afterAll(async () => {
  for (const k of ['membership_application', 'course', 'event']) await setKind(k, 1);
  await t.app.close(); await t.db.close();
});

describe('approval workflow settings', () => {
  it('reads one approval by default, changes only with association.manage, and audits the change', async () => {
    const r = (await go(m1, 'GET', '/v1/admin/approval-workflows')).json();
    expect(r.canChange).toBe(false);
    expect(r.policies.map((p: any) => [p.kind, p.label, p.permission])).toEqual([['membership_application', 'Membership applications', 'members.approve'], ['course', 'Classroom courses', 'courses.approve'], ['event', 'Events', 'events.approve']]);
    expect((await go(m1, 'PUT', '/v1/admin/approval-workflows/course', { approvalsRequired: 2 })).statusCode).toBe(403);
    expect((await go(host.user, 'GET', '/v1/admin/approval-workflows')).statusCode).toBe(403);
    expect((await setKind('course', 3)).statusCode).toBe(400);
    expect((await setKind('nothing', 2)).statusCode).toBe(400);
    expect((await setKind('course', 2)).json()).toEqual({ kind: 'course', approvalsRequired: 2 });
    const after = (await go(admin, 'GET', '/v1/admin/approval-workflows')).json();
    expect(after.canChange).toBe(true);
    expect(after.policies.find((p: any) => p.kind === 'course')).toMatchObject({ approvalsRequired: 2, updatedBy: 'Admin Person' });
    expect((await sys(`select detail from audit_log where action = 'admin.approval_workflow_changed' and target_id = 'course' order by id desc limit 1`)).rows[0].detail).toEqual({ from: 1, to: 2 });
    await setKind('course', 1);
  });
});

describe('two approvals', () => {
  it('membership applications need two different administrators when set, and a rejection clears the first approval', async () => {
    await setKind('membership_application', 2);
    const apply = async (name: string) => { const u = await register(t, `${name} Owner`); const b = await makeBusiness(t, u, name);
      return (await go(u, 'POST', '/v1/membership/applications', { businessId: b.id, attest: true })).json().applicationId as string; };
    const one = await apply(`Two Step ${n}`);
    const dec = (u: User, id: string, decision = 'approve') => go(u, 'POST', `/v1/admin/applications/${id}/decision`, { decision, ...(decision === 'approve' ? { payOutside: 'Pays the office by check' } : {}) });
    expect((await dec(m1, one)).json()).toEqual({ ok: true, status: 'awaiting_second_approval', approvals: 1, needed: 2 });
    expect((await sys('select status from membership_applications where id = $1', [one])).rows[0].status).toBe('submitted');
    const listed = (await go(m2, 'GET', '/v1/admin/applications?status=submitted')).json();
    expect(listed.approvalsRequired).toBe(2);
    expect(listed.applications.find((x: any) => x.id === one).approvedBy).toEqual(['Admin Person']);
    const waiting = (await go(m2, 'GET', '/v1/admin/approval-workflows')).json().waiting;
    expect(waiting.find((w: any) => w.targetId === one)).toMatchObject({ kind: 'membership_application', title: `Two Step ${n}`, approvedBy: ['Admin Person'], needed: 2 });
    expect((await dec(m1, one)).json()).toMatchObject({ status: 'awaiting_second_approval', approvals: 1 });
    expect((await dec(m2, one)).json()).toEqual({ ok: true, status: 'approved' });
    expect((await sys('select status from membership_applications where id = $1', [one])).rows[0].status).toBe('approved');
    expect((await sys(`select count(*)::int n from approval_votes where target_id = $1`, [one])).rows[0].n).toBe(0);
    const two = await apply(`Two Reject ${n}`);
    expect((await dec(m1, two)).json().status).toBe('awaiting_second_approval');
    expect((await dec(m2, two, 'reject')).json()).toEqual({ ok: true, status: 'rejected' });
    expect((await sys(`select count(*)::int n from approval_votes where target_id = $1`, [two])).rows[0].n).toBe(0);
    await setKind('membership_application', 1);
    const three = await apply(`One Step ${n}`);
    expect((await dec(m1, three)).json()).toEqual({ ok: true, status: 'approved' });
  });

  it('courses and events wait for a second administrator when set', async () => {
    await setKind('course', 2); await setKind('event', 2);
    const cr = (u: User, url: string, body: unknown) => go(u, 'POST', '/v1/classroom' + url, body);
    const course = (await cr(host.user, '/courses', { title: `Two step course ${n}`, summary: 'A course that needs two approvals', category: 'operations' })).json().id;
    const mod = (await cr(host.user, `/courses/${course}/modules`, { title: 'Start' })).json().id;
    await cr(host.user, `/modules/${mod}/lessons`, { title: 'Lesson', kind: 'text', body: 'Read this' });
    expect((await cr(admin, `/courses/${course}/status`, { status: 'published' })).json()).toEqual({ ok: true, status: 'awaiting_second_approval', approvals: 1, needed: 2 });
    expect((await sys('select status from courses where id = $1', [course])).rows[0].status).not.toBe('published');
    expect((await cr(admin2, `/courses/${course}/status`, { status: 'published' })).json()).toEqual({ ok: true });
    expect((await sys('select status from courses where id = $1', [course])).rows[0].status).toBe('published');

    const day = (d: number, h: number) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
    const ev = (await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'networking', title: `Two step mixer ${n}`, description: 'Meet members',
      startsAt: day(9, 18), endsAt: day(9, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', visibility: 'public', guestEligibility: 'public' })).json().id;
    expect((await go(host.user, 'POST', `/v1/events/${ev}/publish`)).json().status).toBe('pending_approval');
    const review = (u: User) => go(u, 'POST', `/v1/events/${ev}/review`, { decision: 'approve', reason: 'Meets standards' });
    expect((await review(admin)).json()).toEqual({ ok: true, status: 'awaiting_second_approval', approvals: 1, needed: 2 });
    const queue = (await go(admin2, 'GET', '/v1/events/review-queue')).json();
    expect(queue.approvalsRequired).toBe(2);
    expect(queue.events.find((e: any) => e.id === ev)).toMatchObject({ title: `Two step mixer ${n}`, host: `Approvals Host ${n}`, approvedBy: ['Admin Person'] });
    expect((await go(m1, 'GET', '/v1/events/review-queue')).statusCode).toBe(403);
    expect((await sys('select status from events where id = $1', [ev])).rows[0].status).toBe('pending_approval');
    expect((await review(admin2)).json()).toEqual({ ok: true, status: 'published' });
  });
});
