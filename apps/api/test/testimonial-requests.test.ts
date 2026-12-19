// RR-204 (Automations "Send Review Request"): one-time testimonial request links, the public form, and the workflow action.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makePaidBusiness, type TestApp, type User } from './helpers.js';
import { processEvents } from '../src/lib/workflows/engine.js';
import { ACTIONS } from '../src/lib/workflows/catalog.js';

let t: TestApp; let owner: User; let biz: { id: string };
const base = () => `/v1/crm/${biz.id}`;
const H = { 'x-thenet-association': 'the-net' };
const inj = (method: string, url: string, payload?: unknown, u: User | null = owner) => t.app.inject({ method: method as any, url, headers: u ? u.auth : H, payload: payload as any });
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const tokenOf = (link: string) => link.split('/testimonial/')[1]!;

beforeAll(async () => {
  t = await makeApp();
  owner = await register(t, 'Testimonial Owner');
  biz = await makePaidBusiness(t, owner, 'Testimonial Request Co');
  await processEvents(t.db, t.cfg, new Date());
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('testimonial requests', () => {
  it('a one-time link lets the contact write a testimonial that waits for review', async () => {
    const c = (await inj('POST', `${base()}/contacts`, { firstName: 'Rae', lastName: 'Customer', allowDuplicate: true })).json().contact.id;
    const r = await inj('POST', `${base()}/contacts/${c}/testimonial-request`);
    expect(r.statusCode, r.body).toBe(201);
    const token = tokenOf(r.json().link);
    expect((await q('select token_hash from testimonial_requests where id = $1', [r.json().id]))[0].token_hash).not.toBe(token);
    const open = await inj('GET', `/v1/testimonial-requests/${token}`, undefined, null);
    expect(open.json()).toMatchObject({ business: 'Testimonial Request Co', state: 'open' });
    expect((await inj('POST', `/v1/testimonial-requests/${token}`, { giverName: 'Rae C.', relationship: 'customer', body: 'They fixed our roof in two days.', consent: false }, null)).statusCode).toBe(400);
    const sub = await inj('POST', `/v1/testimonial-requests/${token}`, { giverName: 'Rae C.', relationship: 'customer', body: 'They fixed our roof in two days.', consent: true }, null);
    expect(sub.statusCode, sub.body).toBe(201);
    const row = (await q('select status, consent_evidence, request_id from testimonials where id = $1', [sub.json().id]))[0];
    expect(row).toMatchObject({ status: 'pending', request_id: r.json().id });
    expect(row.consent_evidence).toMatch(/one-time request link from Testimonial Request Co/);
    expect((await inj('POST', `/v1/testimonial-requests/${token}`, { giverName: 'Rae C.', relationship: 'customer', body: 'Second try at the same link.', consent: true }, null)).json().error).toBe('request_used');
    expect((await inj('GET', `${base()}/contacts/${c}/testimonial-requests`)).json().requests[0].status).toBe('in_review');
    const notes = (await q(`select body from crm_activities where contact_id = $1 order by created_at`, [c])).map(x => x.body).join(' | ');
    expect(notes).toMatch(/Asked for a testimonial\. The link works until/);
    expect(notes).toContain('Testimonial received through the request link');
    // Not shown publicly until the office approves it.
    expect((await q(`select count(*)::int n from testimonials where business_id = $1 and status = 'approved'`, [biz.id]))[0].n).toBe(0);
  });
  it('an expired or unknown link is refused, and another member cannot ask for one', async () => {
    const c = (await inj('POST', `${base()}/contacts`, { firstName: 'Old', lastName: 'Link', allowDuplicate: true })).json().contact.id;
    const r = (await inj('POST', `${base()}/contacts/${c}/testimonial-request`)).json();
    await q(`update testimonial_requests set expires_at = now() - interval '1 day' where id = $1`, [r.id]);
    expect((await inj('GET', `/v1/testimonial-requests/${tokenOf(r.link)}`, undefined, null)).json().state).toBe('expired');
    expect((await inj('POST', `/v1/testimonial-requests/${tokenOf(r.link)}`, { giverName: 'Old', relationship: 'client', body: 'Too late for this link.', consent: true }, null)).json().error).toBe('request_expired');
    expect((await inj('GET', `/v1/testimonial-requests/${'x'.repeat(32)}`, undefined, null)).statusCode).toBe(404);
    const stranger = await register(t, 'Testimonial Stranger');
    expect((await inj('POST', `${base()}/contacts/${c}/testimonial-request`, undefined, stranger)).statusCode).toBe(403);
  });
  it('the Send Review Request workflow action emails the link through the outbox', async () => {
    expect(ACTIONS.find(x => x.key === 'review_request')!.status).toBe('built');
    expect((await inj('PUT', `${base()}/settings`, { senderName: 'Testimonial Request Co', mailingAddress: '1200 Main Street, Suite 400, Dallas, TX 75202', timeZone: 'America/Chicago' })).statusCode).toBe(200);
    const wf = await inj('POST', `${base()}/workflows`, { name: 'Ask for reviews', definition: { triggers: [{ type: 'contact.tag', filters: { all: [{ field: 'event.tag', op: 'eq', value: 'happy' }] } }], start: 'a',
      steps: [{ id: 'a', type: 'review_request', config: { subject: 'Thanks, {{contact.first_name}}' }, next: null }] } });
    expect(wf.json().problems).toEqual([]);
    expect((await inj('POST', `${base()}/workflows/${wf.json().workflow.id}/publish`)).statusCode).toBe(200);
    const c = (await inj('POST', `${base()}/contacts`, { firstName: 'Sam', email: `sam-${Date.now()}@example.org`, emailOk: true, allowDuplicate: true })).json().contact.id;
    const noPerm = (await inj('POST', `${base()}/contacts`, { firstName: 'Nia', email: `nia-${Date.now()}@example.org`, emailOk: false, allowDuplicate: true })).json().contact.id;
    for (const id of [c, noPerm]) expect((await inj('PATCH', `${base()}/contacts/${id}`, { tags: ['happy'] })).statusCode).toBe(200);
    await processEvents(t.db, t.cfg, new Date());
    const mail = (await q(`select subject, body_text, status from outbound_messages where crm_contact_id = $1`, [c]))[0];
    expect(mail.subject).toBe('Thanks, Sam');
    expect(mail.body_text).toMatch(/\/testimonial\/[A-Za-z0-9_-]{24,}/);
    expect((await q(`select via from testimonial_requests where contact_id = $1`, [c]))[0].via).toBe('workflow');
    expect((await q(`select 1 from outbound_messages where crm_contact_id = $1`, [noPerm])).length).toBe(0);
    expect((await q(`select 1 from testimonial_requests where contact_id = $1`, [noPerm])).length).toBe(0);
  });
});
