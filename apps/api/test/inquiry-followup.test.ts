// RR-67 (V8 0048): a member inquiry gives the seller a reply task due in a day, assigned to the owner; the task closes when the seller answers
// and is cancelled when the sender withdraws; the same request on the same day is recorded once.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let seller: Awaited<ReturnType<typeof makeActiveMember>>; let buyer: Awaited<ReturnType<typeof makeActiveMember>>;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/ecosystem' + url, headers: u.auth, payload: payload as any });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); seller = await makeActiveMember(t, admin, 'Followup Seller Co'); buyer = await makeActiveMember(t, admin, 'Followup Buyer Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

async function listing(name: string) {
  const r = await t.app.inject({ method: 'POST', url: '/v1/listings', headers: seller.user.auth, payload: { kind: 'service', name, category: 'Roofing',
    description: 'A service used by the inquiry follow-up test.', pricingMode: 'request', primaryAction: 'request_quote', businessId: seller.business.id } });
  await t.app.inject({ method: 'POST', url: `/v1/listings/${r.json().id}/publish`, headers: seller.user.auth, payload: { publish: true } });
  return r.json().id as string;
}
const task = (id: string) => t.db.system(s => s.query(`select title, status, assigned_to, business_id, due_at > now() + interval '23 hours' due_tomorrow from crm_tasks where dedupe_key = $1`, ['member-inquiry:' + id])).then(r => r.rows);

describe('Member inquiry follow-up', () => {
  it('creates a reply task for the seller owner, records a repeated request once, and closes the task on reply', async () => {
    const lid = await listing('Follow-up roof check');
    const body = { kind: 'inquiry', message: 'Could you look at our warehouse roof?', consent: true, fromBusinessId: buyer.business.id };
    const first = await inj(buyer.user, 'POST', `/listings/${lid}/inquiries`, body);
    expect(first.statusCode).toBe(201);
    const again = await inj(buyer.user, 'POST', `/listings/${lid}/inquiries`, body);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ id: first.json().id, repeated: true });
    expect((await t.db.system(s => s.query('select count(*)::int n from listing_inquiries where listing_id = $1', [lid]))).rows[0].n).toBe(1);
    expect((await t.db.system(s => s.query(`select count(*)::int n from notifications where user_id = $1 and dedupe_key like $2`, [seller.user.id, 'inq:' + first.json().id + '%']))).rows[0].n).toBe(1);
    expect(await task(first.json().id)).toEqual([{ title: 'Reply to member inquiry: Follow-up roof check', status: 'open', assigned_to: seller.user.id, business_id: seller.business.id, due_tomorrow: true }]);
    const other = await inj(buyer.user, 'POST', `/listings/${lid}/inquiries`, { ...body, message: 'And the loading dock canopy too?' });
    expect(other.statusCode).toBe(201);
    expect((await inj(seller.user, 'POST', `/inquiries/${first.json().id}`, { action: 'reply', reply: 'Yes, Thursday works.' })).statusCode).toBe(200);
    expect((await task(first.json().id))[0].status).toBe('done');
    expect((await task(other.json().id))[0].status).toBe('open');
  });

  it('cancels the task when the sender withdraws, and the buyer cannot see the seller task', async () => {
    const lid = await listing('Follow-up gutter check');
    const q = (await inj(buyer.user, 'POST', `/listings/${lid}/inquiries`, { kind: 'inquiry', message: 'Gutters need a look this month.', consent: true })).json().id;
    const assoc = (await t.db.system(s => s.query('select association_id x from businesses where id = $1', [seller.business.id]))).rows[0].x;
    expect((await t.db.tx({ userId: buyer.user.id, mfa: false, associationId: assoc }, s => s.query(`select count(*)::int n from crm_tasks where dedupe_key = $1`, ['member-inquiry:' + q]))).rows[0].n).toBe(0);
    expect((await inj(buyer.user, 'POST', `/inquiries/${q}`, { action: 'withdraw' })).statusCode).toBe(200);
    expect((await task(q))[0].status).toBe('canceled');
  });
});
