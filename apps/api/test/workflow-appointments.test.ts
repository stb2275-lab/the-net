import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makePaidBusiness, type TestApp, type User } from './helpers.js';
import { ACTIONS, TRIGGERS } from '../src/lib/workflows/catalog.js';
import { processEvents } from '../src/lib/workflows/engine.js';

let t: TestApp; let owner: User; let biz: { id: string };
const base = () => `/v1/crm/${biz.id}`;
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const settle = () => processEvents(t.db, t.cfg, new Date());
const inj = (method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: base() + url, headers: owner.auth, payload: payload as any });
const soon = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
async function workflow(name: string, definition: unknown) {
  const c = await inj('POST', '/workflows', { name, definition });
  expect(c.statusCode).toBe(201);
  expect(c.json().problems).toEqual([]);
  const id = c.json().workflow.id as string;
  expect((await inj('POST', `/workflows/${id}/publish`)).statusCode).toBe(200);
  return id;
}
async function contact(first: string) {
  const r = await inj('POST', '/contacts', { firstName: first, lastName: 'Appointment', allowDuplicate: true });
  expect(r.statusCode).toBe(201);
  return r.json().contact.id as string;
}

beforeAll(async () => {
  t = await makeApp();
  owner = await register(t, 'Appointment Owner');
  biz = await makePaidBusiness(t, owner, 'Appointment Workflows Co');
  await settle();
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('appointment workflows', () => {
  it('the catalog runs the appointment triggers and action, and lists nothing as waiting on a built feature', () => {
    for (const k of ['appointment.booked', 'appointment.status']) expect(TRIGGERS.find(x => x.key === k)!.status).toBe('built');
    expect(ACTIONS.find(x => x.key === 'update_appointment')!.status).toBe('built');
    const waiting = [...TRIGGERS, ...ACTIONS].filter(x => x.status === 'planned');
    for (const x of waiting) expect(x.note).not.toMatch(/appointment booking|Bring Three routes|Academy|Stripe test mode|invoices/i);
    for (const k of ['course.signup', 'affiliate.sale', 'payment.invoice', 'send_invoice', 'booking_link']) expect([...TRIGGERS, ...ACTIONS].find(x => x.key === k)!.status).toBe('not_offered');
  });
  it('a scheduled appointment starts a workflow, and a workflow can mark it held', async () => {
    const wf = await workflow('After booking', { triggers: [{ type: 'appointment.booked' }], start: 'a',
      steps: [{ id: 'a', type: 'add_note', config: { body: 'Booked: {{event.title}}' }, next: 'b' }, { id: 'b', type: 'update_appointment', config: { status: 'held' }, next: null }] });
    const c = await contact('Booked');
    const ap = await inj('POST', '/appointments', { contactId: c, title: 'Roof walk', startsAt: soon(48), durationMin: 30, mode: 'in_person' });
    expect(ap.statusCode).toBe(201);
    await settle();
    const e = (await q('select * from crm_workflow_enrollments where workflow_id = $1 and contact_id = $2', [wf, c]))[0];
    expect(e).toBeTruthy();
    expect((await q('select status from crm_appointments where id = $1', [ap.json().id]))[0].status).toBe('held');
    const acts = (await q(`select body from crm_activities where contact_id = $1 order by created_at`, [c])).map(r => r.body).join(' | ');
    expect(acts).toContain('Booked: Roof walk');
    expect(acts).toContain('Appointment marked Held by a workflow: Roof walk');
  });
  it('marking an appointment no-show starts a workflow filtered on that status', async () => {
    const wf = await workflow('No-show follow-up', { triggers: [{ type: 'appointment.status', filters: { all: [{ field: 'event.status', op: 'eq', value: 'no_show' }] } }], start: 'a',
      steps: [{ id: 'a', type: 'add_task', config: { title: 'Call back {{contact.first_name}} after a missed appointment' }, next: null }] });
    const c1 = await contact('Missed'); const c2 = await contact('Canceled');
    const a1 = (await inj('POST', '/appointments', { contactId: c1, title: 'Estimate', startsAt: soon(24), durationMin: 30, mode: 'phone' })).json().id;
    const a2 = (await inj('POST', '/appointments', { contactId: c2, title: 'Estimate', startsAt: soon(24), durationMin: 30, mode: 'phone' })).json().id;
    expect((await inj('PATCH', `/appointments/${a1}`, { status: 'no_show' })).statusCode).toBe(200);
    expect((await inj('PATCH', `/appointments/${a2}`, { status: 'canceled' })).statusCode).toBe(200);
    await settle();
    expect((await q('select 1 from crm_workflow_enrollments where workflow_id = $1 and contact_id = $2', [wf, c1])).length).toBe(1);
    expect((await q('select 1 from crm_workflow_enrollments where workflow_id = $1 and contact_id = $2', [wf, c2])).length).toBe(0);
    expect((await q('select title from crm_tasks where contact_id = $1', [c1]))[0].title).toBe('Call back Missed after a missed appointment');
  });
});
