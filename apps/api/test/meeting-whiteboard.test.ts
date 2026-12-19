// RR-206 (V30 0061 port): a THE NET event can have one meeting board owned by the organizer. Registered attendees can share an offer,
// need or idea with the organizer (once per client key) without seeing the board. The organizer turns a note into a private CRM task;
// finishing the task moves the note to Done, reopening moves it back to In progress, and a linked note can no longer be moved by hand.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let m1: M; let m2: M; let ev: string; let board: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeNetworkHost(t, admin, `Meeting Host ${n}`); m1 = await makeActiveMember(t, admin, `Meeting One ${n}`); m2 = await makeActiveMember(t, admin, `Meeting Two ${n}`);
  const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'workshop', title: `Meeting Workshop ${n}`, description: 'Planning session',
    startsAt: inDays(2), endsAt: inDays(2, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' });
  expect(r.statusCode, r.body).toBe(201); ev = r.json().id;
  expect((await go(host.user, 'POST', `/v1/events/${ev}/publish`)).statusCode).toBeLessThan(300);
  expect((await go(host.user, 'POST', `/v1/events/${ev}/invites`, { audience: 'selected', userIds: [m1.user.id] })).statusCode).toBeLessThan(300);
  const inv = (await sys(`select id from event_invites where event_id = $1 and user_id = $2`, [ev, m1.user.id])).rows[0].id;
  expect((await go(m1.user, 'POST', `/v1/events/invites/${inv}/respond`, { response: 'going' })).statusCode).toBe(200);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Meeting whiteboard follow-ups', () => {
  it('only the organizer opens the meeting board, once', async () => {
    expect((await go(m1.user, 'POST', `/v1/ecosystem/whiteboards/event/${ev}`)).statusCode).toBe(403);
    const a = await go(host.user, 'POST', `/v1/ecosystem/whiteboards/event/${ev}`); expect(a.statusCode, a.body).toBe(201); board = a.json().id;
    expect((await go(host.user, 'POST', `/v1/ecosystem/whiteboards/event/${ev}`)).json().id).toBe(board);
    expect((await go(host.user, 'GET', `/v1/ecosystem/whiteboards/event/${ev}`)).json()).toMatchObject({ host: true, boardId: board });
    expect((await go(m1.user, 'GET', `/v1/ecosystem/whiteboards/event/${ev}`)).json()).toMatchObject({ host: false, boardId: null, canContribute: true });
    expect((await go(m2.user, 'GET', `/v1/ecosystem/whiteboards/event/${ev}`)).json()).toMatchObject({ canContribute: false });
  });

  it('a registered attendee shares a need once per key; others cannot; the attendee cannot read the board', async () => {
    const key = randomUUID(); const body = { lane: 'needs', body: `Need a printer ${n}`, clientKey: key, shareWithOrganizer: true };
    const a = await go(m1.user, 'POST', `/v1/ecosystem/whiteboards/event/${ev}/contribute`, body); expect(a.statusCode, a.body).toBe(201);
    const b = await go(m1.user, 'POST', `/v1/ecosystem/whiteboards/event/${ev}/contribute`, body); expect(b.json().id).toBe(a.json().id);
    expect((await go(m2.user, 'POST', `/v1/ecosystem/whiteboards/event/${ev}/contribute`, { ...body, clientKey: randomUUID() })).statusCode).toBe(403);
    expect((await go(m1.user, 'GET', `/v1/ecosystem/whiteboards/${board}`)).statusCode).toBe(404);
    const g = await go(host.user, 'GET', `/v1/ecosystem/whiteboards/${board}`); expect(g.statusCode).toBe(200);
    expect(g.json().board).toMatchObject({ eventId: ev, canConvert: true });
    expect(g.json().notes.filter((x: any) => x.lane === 'needs').length).toBe(1);
  });

  it('the organizer turns the note into a CRM task; the task status moves the note; linked notes are locked', async () => {
    const note = (await go(host.user, 'GET', `/v1/ecosystem/whiteboards/${board}`)).json().notes.find((x: any) => x.lane === 'needs').id;
    const opts = await go(host.user, 'GET', `/v1/ecosystem/whiteboards/${board}/followup-options`); expect(opts.statusCode).toBe(200);
    expect(opts.json().team.map((p: any) => p.id)).toContain(host.user.id);
    expect((await go(host.user, 'POST', `/v1/ecosystem/whiteboards/notes/${note}/followup`, { title: 'Call about printing', assignedTo: host.user.id, dueAt: inDays(-1) })).statusCode).toBe(400);
    expect((await go(host.user, 'POST', `/v1/ecosystem/whiteboards/notes/${note}/followup`, { title: 'Call about printing', assignedTo: m1.user.id, dueAt: inDays(3) })).statusCode).toBe(400);
    const f = await go(host.user, 'POST', `/v1/ecosystem/whiteboards/notes/${note}/followup`, { title: 'Call about printing', assignedTo: host.user.id, dueAt: inDays(3) });
    expect(f.statusCode, f.body).toBe(201); const task = f.json().id;
    expect((await go(host.user, 'POST', `/v1/ecosystem/whiteboards/notes/${note}/followup`, { title: 'Again', assignedTo: host.user.id, dueAt: inDays(3) })).json()).toMatchObject({ id: task, existing: true });
    const lane = async () => (await sys('select lane from whiteboard_notes where id = $1', [note])).rows[0].lane;
    expect(await lane()).toBe('doing');
    expect((await sys('select origin, business_id from crm_tasks where id = $1', [task])).rows[0]).toMatchObject({ origin: 'whiteboard', business_id: host.business.id });
    expect((await go(host.user, 'POST', `/v1/ecosystem/whiteboards/notes/${note}`, { lane: 'ideas' })).statusCode).toBe(400);
    expect((await go(host.user, 'PATCH', `/v1/crm/${host.business.id}/tasks/${task}`, { status: 'done' })).statusCode).toBe(200);
    expect(await lane()).toBe('done');
    expect((await go(host.user, 'PATCH', `/v1/crm/${host.business.id}/tasks/${task}`, { status: 'open' })).statusCode).toBe(200);
    expect(await lane()).toBe('doing');
    const g = (await go(host.user, 'GET', `/v1/ecosystem/whiteboards/${board}`)).json().notes.find((x: any) => x.id === note);
    expect(g).toMatchObject({ converted: true, followup: { id: task, status: 'open' } });
  });

  it('a meeting board cannot point at another business event', async () => {
    const other = await sys(`insert into whiteboards(business_id, title, created_by, association_id) select $1, 'x', $2, association_id from events where id = $3 returning id`, [m1.business.id, m1.user.id, ev]).catch(e => e);
    expect(other.rows?.length).toBe(1);
    const bad = await sys('update whiteboards set event_id = $2 where id = $1', [other.rows[0].id, ev]).catch(e => e);
    expect(String(bad.message)).toMatch(/invalid_meeting_board/);
  });
});
