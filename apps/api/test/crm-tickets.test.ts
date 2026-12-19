// RR-116 (C21-0296; matching member app R-121): CRM support tickets on a contact, and Classroom completions on the member record.
// Tickets need a subject; priority Urgent, High, Normal (default) or Low; a channel. Status moves only along the allowed steps; resolving
// sets the resolved date and reopening clears it. Notes are dated. Every change goes on the contact's timeline. Lists filter by Open and
// waiting, Resolved, Closed and All, with counts, sorted by priority and then oldest first.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User, approveInstructor } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let contact: string; let other: string;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const crm = () => `/v1/crm/${a.business.id}`;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Tix Alpha ${n}`); b = await makeActiveMember(t, admin, `Tix Beta ${n}`);
  await approveInstructor(t, admin, a.user, ['sales_marketing']);
  const mk = async (body: any) => { const r = (await go(a.user, 'POST', `${crm()}/contacts`, body)).json(); return (r.contact?.id ?? r.id) as string; };
  contact = await mk({ firstName: 'Tia', lastName: 'Customer', email: `tia-${n}@example.org` });
  other = await mk({ firstName: 'Omar', lastName: 'Other' });
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('CRM support tickets', () => {
  it('needs a subject and a known priority and channel; defaults to Normal and Open; logs the opening', async () => {
    const base = { contactId: contact, channel: 'email' };
    expect((await go(a.user, 'POST', `${crm()}/tickets`, { ...base, subject: '' })).statusCode).toBe(400);
    expect((await go(a.user, 'POST', `${crm()}/tickets`, { ...base, subject: 'X', priority: 'critical' })).statusCode).toBe(400);
    expect((await go(a.user, 'POST', `${crm()}/tickets`, { ...base, subject: 'X', channel: 'fax' })).statusCode).toBe(400);
    expect((await go(b.user, 'POST', `${crm()}/tickets`, { ...base, subject: 'Not mine' })).statusCode).toBe(403);
    const r = await go(a.user, 'POST', `${crm()}/tickets`, { ...base, subject: `Invoice copy ${n}`, description: 'Needs a copy of the March invoice' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ contactId: contact, subject: `Invoice copy ${n}`, description: 'Needs a copy of the March invoice', priority: 'normal', channel: 'email', status: 'open', resolvedAt: null });
    const tl = (await go(a.user, 'GET', `${crm()}/contacts/${contact}`)).json().timeline.map((e: any) => e.body);
    expect(tl).toContain(`Support ticket opened: Invoice copy ${n} (Normal priority, by Email)`);
  });

  it('moves only along the allowed steps, sets and clears the resolved date, keeps dated notes', async () => {
    const id = (await go(a.user, 'POST', `${crm()}/tickets`, { contactId: contact, subject: `Leak ${n}`, priority: 'urgent', channel: 'phone' })).json().id;
    const move = (status: string) => go(a.user, 'PATCH', `${crm()}/tickets/${id}`, { status });
    const no = await move('closed'); expect(no.statusCode).toBe(400); expect(no.json().error).toBe('ticket_move_not_allowed');
    expect((await move('waiting')).json().status).toBe('waiting');
    expect((await move('closed')).statusCode).toBe(400);
    expect((await move('open')).json().status).toBe('open');
    const res = (await move('resolved')).json(); expect(res.status).toBe('resolved'); expect(res.resolvedAt).toMatch(/^\d{4}-/);
    expect((await move('waiting')).statusCode).toBe(400);
    const cl = (await move('closed')).json(); expect(cl).toMatchObject({ status: 'closed', resolvedAt: res.resolvedAt });
    expect((await move('resolved')).statusCode).toBe(400);
    expect((await move('waiting')).statusCode).toBe(400);
    const re = (await move('open')).json(); expect(re).toMatchObject({ status: 'open', resolvedAt: null });
    const nt = await go(a.user, 'POST', `${crm()}/tickets/${id}/notes`, { body: 'Plumber booked for Tuesday' });
    expect(nt.statusCode).toBe(201); expect(nt.json().createdAt).toMatch(/^\d{4}-/);
    expect((await go(b.user, 'POST', `${crm()}/tickets/${id}/notes`, { body: 'Not mine' })).statusCode).toBe(403);
    const one = (await go(a.user, 'GET', `${crm()}/tickets/${id}`)).json();
    expect(one.notes.map((x: any) => x.body)).toEqual(['Plumber booked for Tuesday']);
    expect(one.allowedMoves).toEqual(['waiting', 'resolved']);
    const ed = (await go(a.user, 'PATCH', `${crm()}/tickets/${id}`, { priority: 'high', subject: `Leak under sink ${n}` })).json();
    expect(ed).toMatchObject({ priority: 'high', subject: `Leak under sink ${n}`, status: 'open' });
    const tl = (await go(a.user, 'GET', `${crm()}/contacts/${contact}`)).json().timeline.map((e: any) => e.body);
    for (const x of [`Support ticket marked Waiting on customer: Leak ${n}`, `Support ticket reopened: Leak ${n}`, `Support ticket marked Resolved: Leak ${n}`,
      `Support ticket marked Closed: Leak ${n}`, `Support ticket note on Leak ${n}: Plumber booked for Tuesday`, `Support ticket changed: Leak under sink ${n} (High priority, by Phone)`]) expect(tl).toContain(x);
    // The database refuses a skipped step even without the API.
    await expect(sys(`update crm_tickets set status = 'closed' where id = $1`, [id])).rejects.toThrow(/ticket_move_not_allowed/);
  });

  it('filters by Open and waiting, Resolved, Closed and All with counts, urgent first then oldest first', async () => {
    const mk = async (subject: string, priority: string) => (await go(a.user, 'POST', `${crm()}/tickets`, { contactId: other, subject, priority, channel: 'website' })).json().id as string;
    const low = await mk(`Low ${n}`, 'low'); const hi1 = await mk(`High one ${n}`, 'high'); const urg = await mk(`Urgent ${n}`, 'urgent'); const hi2 = await mk(`High two ${n}`, 'high');
    const done = await mk(`Done ${n}`, 'normal'); const shut = await mk(`Shut ${n}`, 'normal');
    await go(a.user, 'PATCH', `${crm()}/tickets/${hi2}`, { status: 'waiting' });
    await go(a.user, 'PATCH', `${crm()}/tickets/${done}`, { status: 'resolved' });
    await go(a.user, 'PATCH', `${crm()}/tickets/${shut}`, { status: 'resolved' }); await go(a.user, 'PATCH', `${crm()}/tickets/${shut}`, { status: 'closed' });
    const q = (view: string) => go(a.user, 'GET', `${crm()}/tickets?view=${view}&contactId=${other}`).then(r => r.json());
    const act = await q('active');
    expect(act.counts).toEqual({ active: 4, resolved: 1, closed: 1, all: 6 });
    expect(act.tickets.map((x: any) => x.id)).toEqual([urg, hi1, hi2, low]);
    expect((await q('resolved')).tickets.map((x: any) => x.id)).toEqual([done]);
    expect((await q('closed')).tickets.map((x: any) => x.id)).toEqual([shut]);
    expect((await q('all')).tickets).toHaveLength(6);
    expect((await go(b.user, 'GET', `${crm()}/tickets`)).statusCode).toBe(403);
  });
});

describe('Classroom on the member record', () => {
  it('shows courses completed and lessons completed for a linked member', async () => {
    await sys('update crm_contacts set linked_user_id = $2, linked_business_id = $3 where id = $1', [contact, b.user.id, b.business.id]);
    const inj = (u: User, method: string, url: string, payload?: unknown) => go(u, method, '/v1/classroom' + url, payload);
    const course = (await inj(a.user, 'POST', '/courses', { title: `Pricing basics ${n}`, summary: 'How to price a service job in DFW', category: 'sales_marketing' })).json().id;
    const mod = (await inj(a.user, 'POST', `/courses/${course}/modules`, { title: 'Start' })).json().id;
    const l1 = (await inj(a.user, 'POST', `/modules/${mod}/lessons`, { title: 'Costs', kind: 'text', body: 'Know your costs' })).json().id;
    const l2 = (await inj(a.user, 'POST', `/modules/${mod}/lessons`, { title: 'Margin', kind: 'text', body: 'Pick a margin', position: 1 })).json().id;
    expect((await inj(admin, 'POST', `/courses/${course}/status`, { status: 'published' })).statusCode).toBe(200);
    let r = (await go(a.user, 'GET', `${crm()}/contacts/${contact}/member-record`)).json();
    expect(r.classroom).toEqual({ lessonsCompleted: 0, courses: [] });
    await inj(b.user, 'POST', `/lessons/${l1}/complete`, {});
    expect((await go(a.user, 'GET', `${crm()}/contacts/${contact}/member-record`)).json().classroom).toEqual({ lessonsCompleted: 1, courses: [] });
    const cert = (await inj(b.user, 'POST', `/lessons/${l2}/complete`, {})).json().certificate;
    r = (await go(a.user, 'GET', `${crm()}/contacts/${contact}/member-record`)).json();
    expect(r.classroom.lessonsCompleted).toBe(2);
    expect(r.classroom.courses).toEqual([expect.objectContaining({ certificateNo: cert, title: `Pricing basics ${n}` })]);
  });
});
