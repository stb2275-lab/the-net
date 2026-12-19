import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makeBusiness, makePaidBusiness, makeAdmin, enableMfa, type TestApp, type User } from './helpers.js';
import { ACTIONS, TRIGGERS } from '../src/lib/workflows/catalog.js';
import { contactLinkToken, processEvents, runDue, scanTimeTriggers, unsubscribeToken, validateDefinition, definitionSchema } from '../src/lib/workflows/engine.js';

let t: TestApp; let owner: User; let biz: { id: string }; let other: User; let otherBiz: { id: string };
const base = () => `/v1/crm/${biz.id}`;

async function contact(payload: Record<string, unknown>, b = biz, u = owner) {
  const r = await t.app.inject({ method: 'POST', url: `/v1/crm/${b.id}/contacts`, headers: u.auth, payload: { allowDuplicate: true, ...payload } });
  if (r.statusCode !== 201) throw new Error('contact ' + r.body);
  return r.json().contact as { id: string; email: string };
}
async function workflow(name: string, definition: unknown, extra: Record<string, unknown> = {}, b = biz, u = owner) {
  const c = await t.app.inject({ method: 'POST', url: `/v1/crm/${b.id}/workflows`, headers: u.auth, payload: { name, definition, ...extra } });
  if (c.statusCode !== 201) throw new Error('wf ' + c.body);
  const id = c.json().workflow.id as string;
  const p = await t.app.inject({ method: 'POST', url: `/v1/crm/${b.id}/workflows/${id}/publish`, headers: u.auth });
  if (p.statusCode !== 200) throw new Error('publish ' + p.body);
  return id;
}
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const enrollmentOf = async (wf: string, c: string) => (await q('select * from crm_workflow_enrollments where workflow_id = $1 and contact_id = $2 order by created_at desc limit 1', [wf, c]))[0];
const logsOf = async (e: string) => q('select step_id, action, outcome, detail from crm_workflow_logs where enrollment_id = $1 order by id', [e]);
const settle = (now = new Date()) => processEvents(t.db, t.cfg, now);
async function settings() {
  const r = await t.app.inject({ method: 'PUT', url: `${base()}/settings`, headers: owner.auth, payload: { senderName: 'Lone Star Roofing', mailingAddress: '1200 Main Street, Suite 400, Dallas, TX 75202', timeZone: 'America/Chicago' } });
  expect(r.statusCode).toBe(200);
}

beforeAll(async () => {
  t = await makeApp();
  owner = await register(t, 'Workflow Owner');
  biz = await makePaidBusiness(t, owner, 'Lone Star Roofing');
  other = await register(t, 'Other Owner');
  otherBiz = await makePaidBusiness(t, other, 'Other Company');
  await settle(); // clear events from setup
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('GoHighLevel parity catalog', () => {
  it('lists every published trigger and action once, each with a status', () => {
    const official = TRIGGERS.filter(x => x.source === 'GHL');
    expect(official.length).toBe(48);
    expect(TRIGGERS.filter(x => x.source === 'GHL-S').length).toBe(4);
    expect(ACTIONS.length).toBe(71);
    expect(new Set(TRIGGERS.map(x => x.key)).size).toBe(TRIGGERS.length);
    expect(new Set(ACTIONS.map(x => x.key)).size).toBe(ACTIONS.length);
    for (const e of [...TRIGGERS, ...ACTIONS]) expect(['built', 'partial', 'planned', 'external', 'not_offered']).toContain(e.status);
    for (const k of ['payment.order_form', 'payment.order']) expect(TRIGGERS.find(e => e.key === k)?.status).toBe('not_offered');
  });
  it('serves the catalog with its sources', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/v1/crm/workflow-catalog', headers: owner.auth });
    expect(r.json().source[0]).toContain('155000002292');
  });
  it('refuses to publish a workflow that uses something not available yet', async () => {
    const c = await t.app.inject({ method: 'POST', url: `${base()}/workflows`, headers: owner.auth, payload: { name: 'Calls',
      definition: { triggers: [{ type: 'contact.created' }], start: 'a', steps: [{ id: 'a', type: 'call', next: 'missing' }] } } });
    expect(c.statusCode).toBe(201);
    expect(c.json().problems.join(' ')).toContain('Action "Call"');
    expect(c.json().problems.join(' ')).toContain('missing');
    const p = await t.app.inject({ method: 'POST', url: `${base()}/workflows/${c.json().workflow.id}/publish`, headers: owner.auth });
    expect(p.statusCode).toBe(400);
    expect(validateDefinition(definitionSchema.parse({ triggers: [{ type: 'shopify.order_placed' }], steps: [] }))[0]).toContain('Order Placed');
  });
  it('keeps workflows private to the business', async () => {
    const r = await t.app.inject({ method: 'GET', url: `${base()}/workflows`, headers: other.auth });
    expect(r.statusCode).toBe(403);
    const w = await t.app.inject({ method: 'POST', url: `${base()}/workflows`, headers: other.auth, payload: { name: 'x' } });
    expect(w.statusCode).toBe(403);
  });
});

describe('contact triggers, contact actions, email, wait and if/else', () => {
  it('runs a welcome sequence end to end through the outbox', async () => {
    const wf = await workflow('Welcome', {
      triggers: [{ type: 'contact.created', filters: { all: [{ field: 'event.source', op: 'eq', value: 'manual' }] } }],
      start: 'tag', steps: [
        { id: 'tag', type: 'add_tag', config: { tags: ['new lead'] }, next: 'note' },
        { id: 'note', type: 'add_note', config: { body: 'Welcome sequence started for {{contact.first_name}}' }, next: 'task' },
        { id: 'task', type: 'add_task', config: { title: 'Call {{contact.first_name}}', assignTo: 'contact_owner', dueInHours: 24 }, next: 'mail' },
        { id: 'mail', type: 'send_email', config: { subject: 'Welcome {{contact.first_name}}', body: 'Thanks for reaching out to {{business.name}}.' }, next: 'wait' },
        { id: 'wait', type: 'wait', config: { days: 1 }, next: 'check' },
        { id: 'check', type: 'if_else', branches: [{ name: 'VIP', when: { all: [{ field: 'contact.tags', op: 'has_tag', value: 'vip' }] }, next: 'vip' }], else: 'score' },
        { id: 'vip', type: 'internal_notification', config: { to: 'owners', title: 'VIP lead', body: '{{contact.first_name}} is VIP' }, next: null },
        { id: 'score', type: 'modify_engagement_score', config: { op: 'add', amount: 5 }, next: null },
      ] });
    const now = new Date();
    const c = await contact({ firstName: 'Dana', email: 'dana@example.org', emailOk: true });
    await settle(now);
    const e = await enrollmentOf(wf, c.id);
    expect(e.status).toBe('waiting');
    expect(e.current_step).toBe('wait');
    const logs = await logsOf(e.id);
    // No postal address yet: the email is blocked, never sent.
    expect(logs.find(l => l.step_id === 'mail')).toMatchObject({ outcome: 'blocked', detail: { reason: 'sender_postal_address_missing' } });
    const row = (await q('select tags from crm_contacts where id = $1', [c.id]))[0];
    expect(row.tags).toContain('new lead');
    expect((await q(`select 1 from crm_tasks where contact_id = $1 and origin = 'workflow'`, [c.id])).length).toBe(1);
    expect((await q(`select body from crm_activities where contact_id = $1 and kind = 'note'`, [c.id]))[0].body).toBe('Welcome sequence started for Dana');

    // Not yet due.
    await runDue(t.db, t.cfg, new Date(now.getTime() + 3600e3));
    expect((await enrollmentOf(wf, c.id)).status).toBe('waiting');
    await runDue(t.db, t.cfg, new Date(now.getTime() + 25 * 3600e3));
    const done = await enrollmentOf(wf, c.id);
    expect(done.status).toBe('completed');
    expect((await logsOf(done.id)).find(l => l.step_id === 'check')!.detail.branch).toBe('else');
    expect((await q('select engagement_score from crm_contacts where id = $1', [c.id]))[0].engagement_score).toBe(5);
  });

  it('queues email with sender address and a working unsubscribe link once settings exist', async () => {
    await settings();
    const wf = await workflow('Mailer', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'newsletter' }, { field: 'event.action', op: 'eq', value: 'added' }] } }],
      start: 'm', steps: [{ id: 'm', type: 'send_email', config: { subject: 'Hello {{contact.first_name}}', body: 'News from us. {{link.abcdef12}}' }, next: null }] });
    const c = await contact({ firstName: 'Eli', email: 'eli@example.org', emailOk: true });
    const noPerm = await contact({ firstName: 'Fay', email: 'fay@example.org', emailOk: false });
    for (const x of [c, noPerm]) await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${x.id}`, headers: owner.auth, payload: { tags: ['newsletter'] } });
    await settle();
    const m = (await q(`select * from outbound_messages where to_address = 'eli@example.org' and subject = 'Hello Eli'`))[0];
    expect(m.status).toBe('queued');
    expect(m.subject).toBe('Hello Eli');
    expect(m.body_text).toContain('1200 Main Street');
    expect(m.body_text).toContain(`/v1/l/abcdef12?c=`);
    expect(m.body_text).toContain(`/v1/crm-public/unsubscribe/${unsubscribeToken(t.cfg, c.id)}`);
    expect((await q(`select 1 from outbound_messages where to_address = 'fay@example.org'`)).length).toBe(0);
    expect((await logsOf((await enrollmentOf(wf, noPerm.id)).id)).find(l => l.step_id === 'm')!.detail.reason).toBe('no_email_permission');

    const u = await t.app.inject({ method: 'GET', url: `/v1/crm-public/unsubscribe/${unsubscribeToken(t.cfg, c.id)}` });
    expect(u.statusCode).toBe(200);
    expect((await q('select email_ok from crm_contacts where id = $1', [c.id]))[0].email_ok).toBe(false);
    expect((await t.app.inject({ method: 'GET', url: `/v1/crm-public/unsubscribe/${c.id}.forged` })).statusCode).toBe(404);
    // The unsubscribe fires Contact DND.
    expect((await q(`select 1 from crm_workflow_events where contact_id = $1 and type = 'contact.dnd'`, [c.id])).length).toBeGreaterThan(0);
  });

  it('holds texts until 8 a.m. in the recipient time zone and needs text permission', async () => {
    const wf = await workflow('Text', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'text me' }] } }],
      start: 's', steps: [{ id: 's', type: 'send_sms', config: { body: 'Hi {{contact.first_name}}' }, next: null }] });
    const c = await contact({ firstName: 'Gus', phone: '+12145550100', smsOk: true, tags: [] });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['text me'] } });
    const threeAm = new Date('2027-01-12T09:00:00Z'); // 3:00 a.m. Central
    await settle(threeAm);
    const e = await enrollmentOf(wf, c.id);
    expect(e.status).toBe('waiting');
    expect(new Date(e.wake_at).toISOString()).toBe('2027-01-12T14:00:00.000Z'); // 8:00 a.m. Central
    await runDue(t.db, t.cfg, new Date('2027-01-12T14:00:00Z'));
    expect((await enrollmentOf(wf, c.id)).status).toBe('completed');
    const m = (await q(`select body_text, channel from outbound_messages where to_address = '+12145550100'`))[0];
    expect(m.channel).toBe('sms');
    expect(m.body_text).toBe('Lone Star Roofing: Hi Gus Reply STOP to opt out.');
  });

  it('turning contact permission back on needs consent from a form', async () => {
    const wf = await workflow('Resubscribe', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'resub' }] } }],
      start: 'd', steps: [{ id: 'd', type: 'set_dnd', config: { channel: 'email', dnd: false }, next: null }] });
    const c = await contact({ firstName: 'Hal', email: 'hal@example.org', emailOk: false });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['resub'] } });
    await settle();
    expect((await logsOf((await enrollmentOf(wf, c.id)).id)).find(l => l.step_id === 'd')!.detail.reason).toBe('consent_required');
    expect((await q('select email_ok from crm_contacts where id = $1', [c.id]))[0].email_ok).toBe(false);
  });

  it('does not enroll the same contact twice unless re-entry is allowed', async () => {
    const wf = await workflow('Once', { triggers: [{ type: 'contact.changed' }], start: 'n', steps: [{ id: 'n', type: 'add_note', config: { body: 'changed' }, next: null }] });
    const again = await workflow('Again', { triggers: [{ type: 'contact.changed' }], start: 'n', steps: [{ id: 'n', type: 'add_note', config: { body: 'again' }, next: null }] }, { allowReentry: true });
    const c = await contact({ firstName: 'Ivy' });
    for (const title of ['Owner', 'President']) { await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { title } }); await settle(); }
    expect((await q('select 1 from crm_workflow_enrollments where workflow_id = $1 and contact_id = $2', [wf, c.id])).length).toBe(1);
    expect((await q('select 1 from crm_workflow_enrollments where workflow_id = $1 and contact_id = $2', [again, c.id])).length).toBe(2);
  });
});

describe('goals, waits for events, manual actions, split, drip, go to and formatting', () => {
  it('jumps to the goal when the goal event happens during a wait', async () => {
    const wf = await workflow('Nurture', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'nurture' }] } }],
      start: 'w', steps: [
        { id: 'w', type: 'wait', config: { days: 7 }, next: 'n1' },
        { id: 'n1', type: 'add_note', config: { body: 'still nurturing' }, next: null },
        { id: 'g', type: 'goal', config: { event: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'booked' }] } }, next: 'won' },
        { id: 'won', type: 'add_note', config: { body: 'goal reached' }, next: null },
      ] });
    const c = await contact({ firstName: 'Jo' });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['nurture'] } });
    await settle();
    expect((await enrollmentOf(wf, c.id)).status).toBe('waiting');
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['nurture', 'booked'] } });
    await settle();
    expect((await enrollmentOf(wf, c.id)).status).toBe('completed');
    const notes = (await q(`select body from crm_activities where contact_id = $1 and kind = 'note'`, [c.id])).map(r => r.body);
    expect(notes).toContain('goal reached');
    expect(notes).not.toContain('still nurturing');
  });

  it('manual action waits until the task is completed', async () => {
    const wf = await workflow('Manual', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'manual' }] } }],
      start: 'm', steps: [{ id: 'm', type: 'manual_action', config: { title: 'Call and qualify' }, next: 'after' }, { id: 'after', type: 'add_tag', config: { tags: ['qualified'] }, next: null }] });
    const c = await contact({ firstName: 'Kai' });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['manual'] } });
    await settle();
    const e = await enrollmentOf(wf, c.id);
    expect(e.status).toBe('waiting');
    const task = (await q(`select id, assigned_to from crm_tasks where contact_id = $1 and title = 'Call and qualify'`, [c.id]))[0];
    expect(task.assigned_to).toBe(owner.id);
    expect((await t.app.inject({ method: 'PATCH', url: `${base()}/tasks/${task.id}`, headers: owner.auth, payload: { status: 'done' } })).statusCode).toBe(200);
    await settle();
    expect((await enrollmentOf(wf, c.id)).status).toBe('completed');
    expect((await q('select tags from crm_contacts where id = $1', [c.id]))[0].tags).toContain('qualified');
  });

  it('waits for a reply with a timeout path, and stop on reply removes the contact', async () => {
    const wf = await workflow('Reply wait', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'ask' }] } }],
      start: 'w', steps: [
        { id: 'w', type: 'wait', config: { event: { types: ['contact.replied'], timeoutHours: 48, timeoutNext: 'nor' } }, next: 'yes' },
        { id: 'yes', type: 'add_note', config: { body: 'replied' }, next: null },
        { id: 'nor', type: 'add_note', config: { body: 'no reply' }, next: null }] });
    const stopper = await workflow('Stops on reply', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'ask' }] } }],
      start: 'w', steps: [{ id: 'w', type: 'wait', config: { days: 30 }, next: null }] }, { stopOnReply: true });
    const a = await contact({ firstName: 'Lee' }); const b = await contact({ firstName: 'Mo' });
    const now = new Date();
    for (const x of [a, b]) await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${x.id}`, headers: owner.auth, payload: { tags: ['ask'] } });
    await settle(now);
    await t.app.inject({ method: 'POST', url: `${base()}/activities`, headers: owner.auth, payload: { contactId: a.id, kind: 'reply', body: 'Yes, call me' } });
    await settle(now);
    await runDue(t.db, t.cfg, new Date(now.getTime() + 49 * 3600e3));
    const notes = async (id: string) => (await q(`select body from crm_activities where contact_id = $1 and kind = 'note'`, [id])).map(r => r.body);
    expect(await notes(a.id)).toContain('replied');
    expect(await notes(b.id)).toContain('no reply');
    expect((await enrollmentOf(stopper, a.id)).finished_reason).toBe('contact_replied');
    expect((await enrollmentOf(stopper, b.id)).status).toBe('waiting');
  });

  it('split paths are stable and drip mode lets a batch through per interval', async () => {
    const wf = await workflow('Split and drip', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'drip' }] } }],
      start: 'd', steps: [
        { id: 'd', type: 'drip', config: { batchSize: 2, intervalMinutes: 60 }, next: 's' },
        { id: 's', type: 'split', config: { paths: [{ name: 'A', percent: 50, next: 'a' }, { name: 'B', percent: 50, next: 'b' }] } },
        { id: 'a', type: 'add_tag', config: { tags: ['path a'] }, next: null },
        { id: 'b', type: 'add_tag', config: { tags: ['path b'] }, next: null }] });
    const now = new Date('2027-03-01T15:10:00Z');
    const cs = [await contact({ firstName: 'N1' }), await contact({ firstName: 'N2' }), await contact({ firstName: 'N3' })];
    for (const x of cs) await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${x.id}`, headers: owner.auth, payload: { tags: ['drip'] } });
    await settle(now);
    const st = await Promise.all(cs.map(x => enrollmentOf(wf, x.id)));
    expect(st.filter(e => e.status === 'completed').length).toBe(2);
    const held = st.find(e => e.status === 'waiting')!;
    expect(new Date(held.wake_at).toISOString()).toBe('2027-03-01T16:00:00.000Z');
    await runDue(t.db, t.cfg, new Date('2027-03-01T16:00:00Z'));
    expect((await q('select status from crm_workflow_enrollments where id = $1', [held.id]))[0].status).toBe('completed');
    for (const x of cs) {
      const tags = (await q('select tags from crm_contacts where id = $1', [x.id]))[0].tags as string[];
      expect(tags.filter(y => y.startsWith('path ')).length).toBe(1);
    }
  });

  it('go to loops are stopped by the step limit, and text, arrays and custom values work', async () => {
    const loop = await workflow('Loop', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'loop' }] } }],
      start: 'x', steps: [{ id: 'x', type: 'goto', config: { target: 'y' } }, { id: 'y', type: 'goto', config: { target: 'x' } }] });
    const fmt = await workflow('Format', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'fmt' }] } }],
      start: 'f', steps: [
        { id: 'f', type: 'text_formatter', config: { op: 'title', input: '{{contact.first_name}} {{contact.last_name}}', output: 'name' }, next: 'arr' },
        { id: 'arr', type: 'arrays', config: { op: 'count', input: 'roofing, gutters, siding', output: 'n' }, next: 'cv' },
        { id: 'cv', type: 'update_custom_value', config: { key: 'last_lead', value: '{{context.name}}' }, next: 'fld' },
        { id: 'fld', type: 'update_contact_field', config: { field: 'custom.services', value: '{{context.n}} services' }, next: null }] });
    const c = await contact({ firstName: 'oLIVIA', lastName: 'pARK' });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['loop', 'fmt'] } });
    await settle();
    for (let i = 0; i < 5; i++) await runDue(t.db, t.cfg);
    const l = await enrollmentOf(loop, c.id);
    expect(l.status).toBe('failed');
    expect(l.finished_reason).toBe('step_limit');
    expect((await enrollmentOf(fmt, c.id)).status).toBe('completed');
    expect((await q(`select value from crm_custom_values where business_id = $1 and key = 'last_lead'`, [biz.id]))[0].value).toBe('Olivia Park');
    expect((await q('select custom from crm_contacts where id = $1', [c.id]))[0].custom.services).toBe('3 services');
  });
});

describe('opportunities, time triggers, forms, inbound and outbound webhooks', () => {
  it('pipeline stage changes start workflows that move deals and notify the team', async () => {
    const wf = await workflow('Proposal follow-up', { triggers: [{ type: 'opportunity.stage', filters: { all: [{ field: 'event.stage', op: 'eq', value: 'proposal' }] } }],
      start: 'n', steps: [
        { id: 'n', type: 'internal_notification', config: { to: 'owners', title: 'Proposal sent', body: 'Follow up with {{contact.first_name}}' }, next: 'o' },
        { id: 'o', type: 'upsert_opportunity', config: { pipelineKind: 'sales', stage: 'negotiation' }, next: null }] });
    const c = await contact({ firstName: 'Pat' });
    const o = await t.app.inject({ method: 'POST', url: `${base()}/opportunities`, headers: owner.auth, payload: { name: 'Roof replacement', contactId: c.id, valueCents: 1850000 } });
    expect(o.statusCode).toBe(201);
    const oid = o.json().opportunity.id;
    await t.app.inject({ method: 'PATCH', url: `${base()}/opportunities/${oid}`, headers: owner.auth, payload: { stage: 'proposal' } });
    await settle();
    expect((await enrollmentOf(wf, c.id)).status).toBe('completed');
    expect((await q('select stage_key from crm_opportunities where id = $1', [oid]))[0].stage_key).toBe('negotiation');
    expect((await q(`select 1 from notifications where user_id = $1 and event_key = 'crm.workflow_notice'`, [owner.id])).length).toBeGreaterThan(0);
    // RR-73: the notice opens that contact's page on the website CRM.
    expect((await q(`select link from notifications where user_id = $1 and event_key = 'crm.workflow_notice' and title = 'Proposal sent' order by created_at desc limit 1`, [owner.id]))[0].link).toBe(`/portal/crm?contact=${c.id}`);
  });

  it('stale opportunities, birthdays and task reminders fire from the scans once', async () => {
    const stale = await workflow('Stale', { triggers: [{ type: 'opportunity.stale', config: { days: 10 } }], start: 'n', steps: [{ id: 'n', type: 'add_note', config: { body: 'stale deal' }, next: null }] });
    const bday = await workflow('Birthday', { triggers: [{ type: 'contact.birthday', config: { daysOffset: 0 } }], start: 'n', steps: [{ id: 'n', type: 'add_note', config: { body: 'happy birthday' }, next: null }] });
    const c = await contact({ firstName: 'Quinn', birthDate: '1985-06-15' });
    const o = (await t.app.inject({ method: 'POST', url: `${base()}/opportunities`, headers: owner.auth, payload: { name: 'Gutters', contactId: c.id } })).json().opportunity.id;
    await q(`update crm_opportunities set stage_changed_at = now() - interval '11 days' where id = $1`, [o]);
    const june15 = new Date('2027-06-15T17:00:00Z');
    expect(await scanTimeTriggers(t.db, june15)).toBeGreaterThanOrEqual(2);
    await scanTimeTriggers(t.db, june15);
    await settle(june15);
    expect((await enrollmentOf(stale, c.id)).status).toBe('completed');
    expect((await enrollmentOf(bday, c.id)).status).toBe('completed');
    expect((await q(`select count(*)::int n from crm_workflow_events where type = 'contact.birthday' and contact_id = $1`, [c.id]))[0].n).toBe(1);
  });

  it('public lead form creates the contact with consent and fires Form Submitted', async () => {
    const f = await t.app.inject({ method: 'POST', url: `${base()}/forms`, headers: owner.auth, payload: { name: 'Free estimate', consentText: 'I agree to receive email and texts from Lone Star Roofing.',
      fields: [{ key: 'name', label: 'First name', type: 'text', required: true, mapTo: 'first_name' }, { key: 'email', label: 'Email', type: 'email', required: true, mapTo: 'email' },
        { key: 'service', label: 'Service', type: 'select', options: ['Repair', 'Replacement'] }] } });
    expect(f.statusCode).toBe(201);
    const wf = await workflow('Form', { triggers: [{ type: 'form.submitted', config: { formId: f.json().id } }], start: 'b',
      steps: [{ id: 'b', type: 'if_else', branches: [{ name: 'Replacement', when: { all: [{ field: 'event.answer_service', op: 'eq', value: 'Replacement' }] }, next: 'hot' }], else: null },
        { id: 'hot', type: 'add_tag', config: { tags: ['hot'] }, next: null }] });
    const pub = await t.app.inject({ method: 'GET', url: `/v1/crm-public/forms/${f.json().publicToken}` });
    expect(pub.json().fields.length).toBe(3);
    const s = await t.app.inject({ method: 'POST', url: `/v1/crm-public/forms/${f.json().publicToken}`, payload: { answers: { name: 'Rae', email: 'rae@example.org', service: 'Replacement' }, consent: true } });
    expect(s.statusCode).toBe(201);
    expect((await t.app.inject({ method: 'POST', url: `/v1/crm-public/forms/${f.json().publicToken}`, payload: { answers: { name: 'X' } } })).statusCode).toBe(400);
    await settle();
    const c = (await q(`select * from crm_contacts where business_id = $1 and email = 'rae@example.org'`, [biz.id]))[0];
    expect(c.email_ok).toBe(true);
    expect(c.source).toBe('website');
    expect(c.tags).toContain('hot');
    expect((await enrollmentOf(wf, c.id)).status).toBe('completed');
  });

  it('inbound webhook enrolls the matching contact; unknown tokens are refused', async () => {
    const c = await contact({ firstName: 'Sam', email: 'sam@example.org' });
    const create = await t.app.inject({ method: 'POST', url: `${base()}/workflows`, headers: owner.auth, payload: { name: 'Inbound',
      definition: { triggers: [{ type: 'inbound_webhook' }], start: 'n', steps: [{ id: 'n', type: 'add_note', config: { body: 'Paid invoice {{event.invoice}}' }, next: null }] } } });
    const wf = create.json().workflow.id;
    await t.app.inject({ method: 'POST', url: `${base()}/workflows/${wf}/publish`, headers: owner.auth });
    const h = await t.app.inject({ method: 'POST', url: `${base()}/workflows/${wf}/inbound-hook`, headers: owner.auth });
    const path = new URL(h.json().url).pathname;
    expect((await t.app.inject({ method: 'POST', url: path, payload: { email: 'SAM@example.org', invoice: 'INV-1042' } })).statusCode).toBe(202);
    expect((await t.app.inject({ method: 'POST', url: '/v1/crm-public/hooks/' + 'x'.repeat(32), payload: {} })).statusCode).toBe(404);
    await settle();
    expect((await q(`select body from crm_activities where contact_id = $1 and kind = 'note'`, [c.id])).map(r => r.body)).toContain('Paid invoice INV-1042');
  });

  it('link clicks fire only with a valid contact token and never for bots', async () => {
    const camp = await t.app.inject({ method: 'POST', url: `${base()}/campaigns`, headers: owner.auth, payload: { name: 'Spring', channel: 'email', destinationUrl: 'https://example.org/spring' } });
    expect(camp.statusCode).toBe(201);
    const code = (await q(`select code from tracked_links where campaign_id = $1`, [camp.json().id ?? camp.json().campaign?.id]))[0].code;
    const wf = await workflow('Clicked', { triggers: [{ type: 'link.clicked' }], start: 'n', steps: [{ id: 'n', type: 'add_tag', config: { tags: ['clicked'] }, next: null }] });
    const c = await contact({ firstName: 'Tia' });
    const tok = encodeURIComponent(contactLinkToken(t.cfg, c.id));
    expect((await t.app.inject({ method: 'GET', url: `/v1/l/${code}?c=${tok}`, headers: { 'user-agent': 'Slackbot-LinkExpanding 1.0' } })).statusCode).toBe(302);
    await settle();
    expect(await enrollmentOf(wf, c.id)).toBeUndefined();
    await t.app.inject({ method: 'GET', url: `/v1/l/${code}?c=${c.id}.forged`, headers: { 'user-agent': 'Mozilla/5.0' } });
    await t.app.inject({ method: 'GET', url: `/v1/l/${code}?c=${tok}`, headers: { 'user-agent': 'Mozilla/5.0' } });
    await settle();
    expect((await enrollmentOf(wf, c.id)).status).toBe('completed');
  });

  it('outbound webhooks are held until a platform administrator approves and communications are on', async () => {
    const bad = await t.app.inject({ method: 'POST', url: `${base()}/webhook-destinations`, headers: owner.auth, payload: { name: 'Internal', url: 'https://192.168.1.10/hook' } });
    expect(bad.statusCode).toBe(400);
    const d = await t.app.inject({ method: 'POST', url: `${base()}/webhook-destinations`, headers: owner.auth, payload: { name: 'Zapier', url: 'https://hooks.example.com/catch/1' } });
    expect(d.statusCode).toBe(201);
    expect(d.json().signingSecret.length).toBeGreaterThan(30);
    const id = d.json().id;
    const wf = await workflow('Send data', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'sync' }] } }],
      start: 'h', steps: [{ id: 'h', type: 'webhook', config: { destinationId: id, fields: { plan: '{{contact.title}}' } }, next: null }] });
    const c = await contact({ firstName: 'Uma', title: 'Gold' });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['sync'] } });
    await settle();
    const del = (await q('select * from crm_webhook_deliveries where enrollment_id = $1', [(await enrollmentOf(wf, c.id)).id]))[0];
    expect(del.status).toBe('held');
    expect(del.hold_reason).toBe('destination_not_approved');
    expect(del.payload.data.plan).toBe('Gold');
    expect(del.signature).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    // The business cannot approve its own destination, through the API or directly in the database.
    expect((await t.app.inject({ method: 'POST', url: `/v1/platform/webhook-destinations/${id}/decision`, headers: owner.auth, payload: { decision: 'approved', note: 'self' } })).statusCode).toBe(403);
    await expect(t.db.tx({ userId: owner.id, mfa: false }, s => s.query(`update crm_webhook_destinations set status = 'approved' where id = $1`, [id]))).rejects.toThrow(/approval_requires_platform_permission/);
    const admin = await makeAdmin(t, 'super_admin');
    const ok = await t.app.inject({ method: 'POST', url: `/v1/platform/webhook-destinations/${id}/decision`, headers: admin.auth, payload: { decision: 'approved', note: 'Verified receiver' } });
    expect(ok.statusCode).toBe(200);
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: [] } });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['sync'] } });
    await q('update crm_workflows set allow_reentry = true where id = $1', [wf]);
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['sync', 'again'] } });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['again'] } });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['again', 'sync'] } });
    await settle();
    const latest = (await q(`select * from crm_webhook_deliveries where destination_id = $1 order by created_at desc limit 1`, [id]))[0];
    // Approved, but communications are still in outbox-only mode: nothing is sent.
    expect(latest.status).toBe('held');
    expect(latest.hold_reason).toBe('communications_not_enabled');
    void enableMfa;
  });

  it('the platform switch stops every workflow', async () => {
    const wf = await workflow('Paused platform', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'pz' }] } }], start: 'n', steps: [{ id: 'n', type: 'add_note', config: { body: 'x' }, next: null }] });
    await q(`update platform_controls set enabled = true where key = 'workflows.paused'`);
    const c = await contact({ firstName: 'Val' });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['pz'] } });
    await settle();
    expect(await enrollmentOf(wf, c.id)).toBeUndefined();
    await q(`update platform_controls set enabled = false where key = 'workflows.paused'`);
    await settle();
    expect((await enrollmentOf(wf, c.id)).status).toBe('completed');
  });

  it('copy contact only reaches a business the workflow owner manages in the same association', async () => {
    const second = await makePaidBusiness(t, owner, 'Lone Star Gutters');
    const wf = await workflow('Copy', { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'copy' }] } }], start: 'a',
      steps: [{ id: 'a', type: 'copy_contact', config: { targetBusinessId: second.id }, next: 'b' }, { id: 'b', type: 'copy_contact', config: { targetBusinessId: otherBiz.id }, next: null }] });
    const c = await contact({ firstName: 'Wes', email: 'wes@example.org', emailOk: true });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { tags: ['copy'] } });
    await settle();
    const logs = await logsOf((await enrollmentOf(wf, c.id)).id);
    expect(logs.find(l => l.step_id === 'a')!.outcome).toBe('ok');
    expect(logs.find(l => l.step_id === 'b')!.detail.reason).toBe('target_not_allowed');
    const copy = (await q(`select email_ok from crm_contacts where business_id = $1 and email = 'wes@example.org'`, [second.id]))[0];
    expect(copy.email_ok).toBe(false);
    expect((await q(`select 1 from crm_contacts where business_id = $1 and email = 'wes@example.org'`, [otherBiz.id])).length).toBe(0);
  });

  it('run logs cannot be edited', async () => {
    await expect(q(`update crm_workflow_logs set outcome = 'ok' where id = (select min(id) from crm_workflow_logs)`)).rejects.toThrow(/append-only/);
  });
});

describe('remaining built triggers and actions', () => {
  const tagTrigger = (tag: string) => ({ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: tag }, { field: 'event.action', op: 'eq', value: 'added' }] } });
  const tag = (id: string, tags: string[]) => t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${id}`, headers: owner.auth, payload: { tags } });

  it('note, DND, engagement score and opportunity triggers', async () => {
    const note = await workflow('On note', { triggers: [{ type: 'note.added' }], start: 'a', steps: [
      { id: 'a', type: 'assign_user', config: { userIds: [owner.id] }, next: 'f' },
      { id: 'f', type: 'followers', config: { op: 'add', userIds: [owner.id] }, next: 'r' },
      { id: 'r', type: 'remove_assigned_user', config: {}, next: null }] });
    const dnd = await workflow('On DND', { triggers: [{ type: 'contact.dnd', filters: { all: [{ field: 'event.channel', op: 'eq', value: 'email' }] } }], start: 'a', steps: [{ id: 'a', type: 'add_tag', config: { tags: ['dnd changed'] }, next: null }] });
    await workflow('Score up', { triggers: [tagTrigger('engage')], start: 'a', steps: [{ id: 'a', type: 'modify_engagement_score', config: { op: 'add', amount: 12 }, next: null }] });
    const engaged = await workflow('Engaged', { triggers: [{ type: 'contact.engagement_score', config: { threshold: 10, direction: 'above' } }], start: 'a', steps: [{ id: 'a', type: 'add_tag', config: { tags: ['engaged'] }, next: null }] });
    const won = await workflow('Won', { triggers: [{ type: 'opportunity.status', filters: { all: [{ field: 'event.status', op: 'eq', value: 'won' }] } }], start: 'a', steps: [{ id: 'a', type: 'add_tag', config: { tags: ['customer'] }, next: null }] });
    const changed = await workflow('Deal changed', { triggers: [{ type: 'opportunity.changed', filters: { all: [{ field: 'event.fields', op: 'contains', value: 'value_cents' }] } }], start: 'a', steps: [{ id: 'a', type: 'add_note', config: { body: 'deal value changed' }, next: null }] });
    const created = await workflow('Deal created', { triggers: [{ type: 'opportunity.created' }], start: 'a', steps: [{ id: 'a', type: 'add_tag', config: { tags: ['has deal'] }, next: null }] });

    const c = await contact({ firstName: 'Xena', email: 'xena@example.org', emailOk: true, ownerUserId: null });
    await t.app.inject({ method: 'POST', url: `${base()}/activities`, headers: owner.auth, payload: { contactId: c.id, kind: 'note', body: 'Met at the expo' } });
    await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { emailOk: false } });
    await tag(c.id, ['engage']);
    await settle(); await settle();
    expect((await enrollmentOf(note, c.id)).status).toBe('completed');
    expect((await q('select owner_user_id from crm_contacts where id = $1', [c.id]))[0].owner_user_id).toBeNull();
    expect((await q('select 1 from crm_contact_followers where contact_id = $1 and user_id = $2', [c.id, owner.id])).length).toBe(1);
    expect((await enrollmentOf(dnd, c.id)).status).toBe('completed');
    expect((await enrollmentOf(engaged, c.id)).status).toBe('completed');
    const tags = (await q('select tags from crm_contacts where id = $1', [c.id]))[0].tags;
    expect(tags).toEqual(expect.arrayContaining(['dnd changed', 'engaged']));

    const o = (await t.app.inject({ method: 'POST', url: `${base()}/opportunities`, headers: owner.auth, payload: { name: 'Re-roof', contactId: c.id, valueCents: 900000 } })).json().opportunity.id;
    await t.app.inject({ method: 'PATCH', url: `${base()}/opportunities/${o}`, headers: owner.auth, payload: { valueCents: 950000 } });
    await t.app.inject({ method: 'PATCH', url: `${base()}/opportunities/${o}`, headers: owner.auth, payload: { stage: 'won' } });
    await settle();
    for (const w of [won, changed, created]) expect((await enrollmentOf(w, c.id)).status).toBe('completed');
    expect((await q('select tags from crm_contacts where id = $1', [c.id]))[0].tags).toEqual(expect.arrayContaining(['customer', 'has deal']));
  });

  it('custom date reminders, task reminders and surveys', async () => {
    const renew = await workflow('Renewal', { triggers: [{ type: 'contact.custom_date', config: { field: 'renewal_date', daysOffset: -7 } }], start: 'a', steps: [{ id: 'a', type: 'add_tag', config: { tags: ['renewal soon'] }, next: null }] });
    const rem = await workflow('Task due', { triggers: [{ type: 'task.reminder', config: { hoursBefore: 24 } }], start: 'a', steps: [{ id: 'a', type: 'add_note', config: { body: 'task due soon' }, next: null }] });
    const c = await contact({ firstName: 'Yan', custom: { renewal_date: '2027-05-08' } });
    await t.app.inject({ method: 'POST', url: `${base()}/tasks`, headers: owner.auth, payload: { title: 'Renewal call', contactId: c.id, dueAt: '2027-05-01T20:00:00Z' } });
    const now = new Date('2027-05-01T15:00:00Z');
    await scanTimeTriggers(t.db, now);
    await settle(now);
    expect((await enrollmentOf(renew, c.id)).status).toBe('completed');
    expect((await enrollmentOf(rem, c.id)).status).toBe('completed');

    const f = (await t.app.inject({ method: 'POST', url: `${base()}/forms`, headers: owner.auth, payload: { name: 'After the job', kind: 'survey',
      fields: [{ key: 'email', label: 'Email', type: 'email', required: true, mapTo: 'email' }, { key: 'rating', label: 'Rating', type: 'select', options: ['1', '2', '3', '4', '5'] }] } })).json();
    const sv = await workflow('Survey', { triggers: [{ type: 'survey.submitted', config: { formId: f.id } }], start: 'b', steps: [
      { id: 'b', type: 'if_else', branches: [{ name: 'Low', when: { all: [{ field: 'event.answer_rating', op: 'lte', value: 2 }] }, next: 'low' }], else: null },
      { id: 'low', type: 'internal_notification', config: { to: 'owners', title: 'Low rating' }, next: null }] });
    await t.app.inject({ method: 'POST', url: `/v1/crm-public/forms/${f.publicToken}`, payload: { answers: { email: 'zed@example.org', rating: '1' } } });
    await settle();
    const z = (await q(`select id, email_ok from crm_contacts where business_id = $1 and email = 'zed@example.org'`, [biz.id]))[0];
    expect(z.email_ok).toBe(false); // no consent text on this survey, so no permission
    expect((await logsOf((await enrollmentOf(sv, z.id)).id)).find(l => l.step_id === 'b')!.detail.branch).toBe('Low');
  });

  it('create, find, remove opportunity, remove from other workflows and delete contact', async () => {
    const long = await workflow('Long nurture', { triggers: [tagTrigger('lead')], start: 'w', steps: [{ id: 'w', type: 'wait', config: { days: 60 }, next: null }] });
    const cleanup = await workflow('Cleanup', { triggers: [tagTrigger('spam')], start: 'r', steps: [
      { id: 'r', type: 'remove_from_workflow', config: { scope: 'workflows', workflowIds: [long] }, next: 'o' },
      { id: 'o', type: 'upsert_opportunity', config: { pipelineKind: 'sales', stage: 'new_lead' }, next: 'x' },
      { id: 'x', type: 'remove_opportunity', config: {}, next: 'd' },
      { id: 'd', type: 'delete_contact', config: {}, next: 'never' },
      { id: 'never', type: 'add_note', config: { body: 'should not run' }, next: null }] });
    const c = await contact({ firstName: 'Spam' });
    await tag(c.id, ['lead']); await settle();
    await tag(c.id, ['lead', 'spam']); await settle();
    expect((await enrollmentOf(long, c.id)).finished_reason).toBe('removed_by_workflow');
    expect((await enrollmentOf(cleanup, c.id)).status).toBe('completed');
    const row = (await q('select archived_at from crm_contacts where id = $1', [c.id]))[0];
    expect(row.archived_at).not.toBeNull();
    expect((await q('select 1 from crm_opportunities where contact_id = $1', [c.id])).length).toBe(0);
    expect((await q(`select body from crm_activities where contact_id = $1 and kind = 'workflow'`, [c.id])).some(r => r.body.startsWith('Opportunity removed'))).toBe(true);
    expect((await q(`select 1 from crm_activities where contact_id = $1 and body = 'should not run'`, [c.id])).length).toBe(0);

    const ib = (await t.app.inject({ method: 'POST', url: `${base()}/workflows`, headers: owner.auth, payload: { name: 'Inbound create', definition: { triggers: [{ type: 'inbound_webhook' }], start: 'c', steps: [
      { id: 'c', type: 'create_contact', config: { fields: { first_name: '{{event.first}}', email: '{{event.email}}' } }, next: 'f' },
      { id: 'f', type: 'find_contact', config: { by: 'email', value: '{{event.email}}' }, next: 'n' },
      { id: 'n', type: 'add_note', config: { body: 'found {{context.found_contact_id}}' }, next: null }] } } })).json().workflow.id;
    await t.app.inject({ method: 'POST', url: `${base()}/workflows/${ib}/publish`, headers: owner.auth });
    const url = new URL((await t.app.inject({ method: 'POST', url: `${base()}/workflows/${ib}/inbound-hook`, headers: owner.auth })).json().url).pathname;
    await t.app.inject({ method: 'POST', url, payload: { first: 'Newt', email: 'newt@example.org' } });
    await settle();
    const nc = (await q(`select id, email_ok from crm_contacts where business_id = $1 and email = 'newt@example.org'`, [biz.id]))[0];
    expect(nc.email_ok).toBe(false);
    expect((await q(`select body from crm_activities where contact_id = $1 and kind = 'note'`, [nc.id]))[0].body).toBe(`found ${nc.id}`);
  });
});
