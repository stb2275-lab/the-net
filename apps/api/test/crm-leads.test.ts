// RR-75 (S25-0405, S25-0406, S25-0409): a member inquiry (or booking request) about a product or service makes the sender a lead in the
// seller's CRM, with the inquiry on the timeline and the reply task tied to the contact; an event registration with follow-up consent
// makes the registrant a lead in the host's CRM. Members are linked, not copied by email; a repeat reuses the contact.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let seller: Awaited<ReturnType<typeof makeActiveMember>>; let buyer: Awaited<ReturnType<typeof makeActiveMember>>;
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); seller = await makeNetworkHost(t, admin, 'Lead Seller Co'); buyer = await makeActiveMember(t, admin, 'Lead Buyer Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const contacts = (biz: string, user: string) => t.db.system(s => s.query(`select id, first_name, email, source, source_detail, linked_business_id from crm_contacts where business_id = $1 and linked_user_id = $2`, [biz, user])).then(r => r.rows);
const timeline = (cid: string) => t.db.system(s => s.query(`select kind, body from crm_activities where contact_id = $1 order by occurred_at, body`, [cid])).then(r => r.rows);

describe('CRM leads from inquiries and event registrations', () => {
  it('a service inquiry and a product inquiry make one storefront lead with both on the timeline and the reply task on the contact', async () => {
    const mk = async (kind: string, name: string) => { const r = await t.app.inject({ method: 'POST', url: '/v1/listings', headers: seller.user.auth, payload: { kind, name, category: 'Roofing',
      description: 'A listing used by the CRM lead test.', pricingMode: 'request', primaryAction: 'request_quote', businessId: seller.business.id } });
      await t.app.inject({ method: 'POST', url: `/v1/listings/${r.json().id}/publish`, headers: seller.user.auth, payload: { publish: true } }); return r.json().id as string; };
    const svc = await mk('service', 'Lead roof check'); const prod = await mk('physical', 'Lead gutter guard');
    const q1 = await t.app.inject({ method: 'POST', url: `/v1/ecosystem/listings/${svc}/inquiries`, headers: buyer.user.auth, payload: { kind: 'inquiry', message: 'Could you check our roof this week?', consent: true, fromBusinessId: buyer.business.id } });
    expect(q1.statusCode).toBe(201);
    const q2 = await t.app.inject({ method: 'POST', url: `/v1/ecosystem/listings/${prod}/inquiries`, headers: buyer.user.auth, payload: { kind: 'inquiry', message: 'Price for 200 feet of guard?', consent: true, fromBusinessId: buyer.business.id } });
    expect(q2.statusCode).toBe(201);
    const c = await contacts(seller.business.id, buyer.user.id);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ source: 'storefront', source_detail: 'Inquiry: Lead roof check', email: null, linked_business_id: buyer.business.id });
    expect(await timeline(c[0].id)).toEqual([{ kind: 'note', body: 'Inquiry about Lead roof check: Could you check our roof this week?' }, { kind: 'note', body: 'Inquiry about Lead gutter guard: Price for 200 feet of guard?' }]);
    const tasks = (await t.db.system(s => s.query(`select contact_id from crm_tasks where dedupe_key = any($1)`, [['member-inquiry:' + q1.json().id, 'member-inquiry:' + q2.json().id]]))).rows;
    expect(tasks.map(r => r.contact_id)).toEqual([c[0].id, c[0].id]);
    // The seller sees the lead through the CRM route; the buyer cannot read the seller's CRM.
    const view = await t.app.inject({ method: 'GET', url: `/v1/crm/${seller.business.id}/contacts/${c[0].id}`, headers: seller.user.auth });
    expect(view.json().timeline).toHaveLength(2);
    expect((await t.app.inject({ method: 'GET', url: `/v1/crm/${seller.business.id}/contacts/${c[0].id}`, headers: buyer.user.auth })).statusCode).toBeGreaterThanOrEqual(403);
  });

  it('an event registration with follow-up consent makes an event lead for the host; without consent it does not', async () => {
    const ev = (await t.app.inject({ method: 'POST', url: '/v1/events', headers: seller.user.auth, payload: { organizerBusinessId: seller.business.id, kind: 'networking', title: 'Lead Mixer',
      description: 'Meet members', startsAt: inDays(8), endsAt: inDays(8, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' } })).json().id;
    await t.app.inject({ method: 'POST', url: `/v1/events/${ev}/publish`, headers: seller.user.auth });
    const other = await makeActiveMember(t, admin, 'Lead Quiet Co');
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/${ev}/register`, headers: other.user.auth, payload: { policyAccepted: true } })).statusCode).toBe(201);
    expect(await contacts(seller.business.id, other.user.id)).toHaveLength(0);
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/${ev}/register`, headers: buyer.user.auth, payload: { policyAccepted: true, followupConsent: true } })).statusCode).toBe(201);
    const c = await contacts(seller.business.id, buyer.user.id);
    expect(c).toHaveLength(1); // the contact from the inquiry is reused
    const tl = await timeline(c[0].id);
    expect(tl.filter(x => x.kind === 'event')).toHaveLength(1);
    expect(tl.find(x => x.kind === 'event')!.body).toMatch(/^Registered for Lead Mixer on [A-Z][a-z]+ \d{1,2}, \d{4}$/);
    // A first-time registrant becomes a new event lead.
    const fresh = await makeActiveMember(t, admin, 'Lead Fresh Co');
    await t.app.inject({ method: 'POST', url: `/v1/events/${ev}/register`, headers: fresh.user.auth, payload: { policyAccepted: true, followupConsent: true } });
    expect(await contacts(seller.business.id, fresh.user.id)).toMatchObject([{ source: 'event', source_detail: 'Registered: Lead Mixer', email: null, linked_business_id: fresh.business.id }]);
  });
});
