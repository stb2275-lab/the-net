// RR-229 (V30I-0418, V30 V4): a CRM automation sends at most maxSendsPerContact emails and texts to one contact, counted from the messages
// written to the outbox across every enrollment of the workflow, so re-entry does not reset the count. Steps past the limit are blocked
// with maximum_sends_reached. The limit is set from the automation editor (PATCH maxSendsPerContact inside the definition).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makePaidBusiness, type TestApp, type User } from './helpers.js';
import { processEvents, definitionSchema } from '../src/lib/workflows/engine.js';

let t: TestApp; let owner: User; let biz: { id: string };
const base = () => `/v1/crm/${biz.id}`;
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const settle = () => processEvents(t.db, t.cfg, new Date());
async function contact(payload: Record<string, unknown>) {
  const r = await t.app.inject({ method: 'POST', url: `${base()}/contacts`, headers: owner.auth, payload: { allowDuplicate: true, ...payload } });
  expect(r.statusCode, r.body).toBe(201); return r.json().contact as { id: string };
}
async function workflow(name: string, definition: unknown, extra: Record<string, unknown> = {}) {
  const c = await t.app.inject({ method: 'POST', url: `${base()}/workflows`, headers: owner.auth, payload: { name, definition, ...extra } });
  expect(c.statusCode, c.body).toBe(201); const id = c.json().workflow.id as string;
  expect((await t.app.inject({ method: 'POST', url: `${base()}/workflows/${id}/publish`, headers: owner.auth })).statusCode).toBe(200);
  return id;
}
const mailLogs = async (wf: string, c: string) => q(`select l.outcome, l.detail from crm_workflow_logs l join crm_workflow_enrollments e on e.id = l.enrollment_id
  where e.workflow_id = $1 and e.contact_id = $2 and l.action = 'send_email' order by l.id`, [wf, c]);
const sent = async (c: string) => Number((await q(`select count(*)::int n from outbound_messages where crm_contact_id = $1 and template_key = 'crm_workflow_email'`, [c]))[0].n);

beforeAll(async () => {
  t = await makeApp();
  owner = await register(t, 'Cap Owner');
  biz = await makePaidBusiness(t, owner, 'Cap Roofing');
  expect((await t.app.inject({ method: 'PUT', url: `${base()}/settings`, headers: owner.auth, payload: { senderName: 'Cap Roofing', mailingAddress: '1200 Main Street, Suite 400, Dallas, TX 75202', timeZone: 'America/Chicago' } })).statusCode).toBe(200);
  await settle();
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Per-contact send limit', () => {
  it('defaults to 20 and accepts 1 to 200', () => {
    expect(definitionSchema.parse({}).maxSendsPerContact).toBe(20);
    expect(() => definitionSchema.parse({ maxSendsPerContact: 0 })).toThrow();
    expect(() => definitionSchema.parse({ maxSendsPerContact: 201 })).toThrow();
  });

  it('counts across re-entry: the third enrollment is blocked when the limit is 2', async () => {
    const wf = await workflow('Capped', { triggers: [{ type: 'contact.changed' }], start: 'm', maxSendsPerContact: 2,
      steps: [{ id: 'm', type: 'send_email', config: { subject: 'Update {{contact.first_name}}', body: 'News from us.' }, next: null }] }, { allowReentry: true });
    const c = await contact({ firstName: 'Cora', email: 'cora-cap@example.org', emailOk: true });
    await settle();
    for (const title of ['Owner', 'President', 'Founder']) { await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { title } }); await settle(); }
    const logs = await mailLogs(wf, c.id);
    expect(logs.map(l => l.outcome)).toEqual(['ok', 'ok', 'blocked']);
    expect(logs[2].detail.reason).toBe('maximum_sends_reached');
    expect(await sent(c.id)).toBe(2);
  });

  it('counts within one run, and a saved limit from the editor applies to the next version', async () => {
    const wf = await workflow('Two mails', { triggers: [{ type: 'contact.created' }], start: 'a', maxSendsPerContact: 1,
      steps: [{ id: 'a', type: 'send_email', config: { subject: 'One', body: 'First.' }, next: 'b' }, { id: 'b', type: 'send_email', config: { subject: 'Two', body: 'Second.' }, next: null }] });
    const c = await contact({ firstName: 'Dell', email: 'dell-cap@example.org', emailOk: true });
    await settle();
    const logs = await mailLogs(wf, c.id);
    expect(logs.map(l => [l.outcome, l.detail.reason ?? null])).toEqual([['ok', null], ['blocked', 'maximum_sends_reached']]);
    const got = (await t.app.inject({ method: 'GET', url: `${base()}/workflows/${wf}`, headers: owner.auth })).json().workflow.definition;
    const p = await t.app.inject({ method: 'PATCH', url: `${base()}/workflows/${wf}`, headers: owner.auth, payload: { definition: { ...got, maxSendsPerContact: 5 } } });
    expect(p.statusCode, p.body).toBe(200);
    expect(p.json().workflow.definition.maxSendsPerContact).toBe(5);
    const bad = await t.app.inject({ method: 'PATCH', url: `${base()}/workflows/${wf}`, headers: owner.auth, payload: { definition: { ...got, maxSendsPerContact: 500 } } });
    expect(bad.statusCode).toBe(400);
  });
});
