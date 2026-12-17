// RR-65 (V8 0042): a visitor who is not signed in asks about a public product or service; the business gets an unverified CRM contact,
// a note and a reply task, the same request on the same day is recorded once, and only owners, managers and sales reps read the requests.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let seller: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); seller = await makeActiveMember(t, admin, 'Guest Ask Roofing'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

async function listing(extra: Record<string, unknown> = {}) {
  const r = await t.app.inject({ method: 'POST', url: '/v1/listings', headers: seller.user.auth, payload: { kind: 'service', name: 'Storm roof check', category: 'Roofing',
    description: 'Roof check after a storm with photos and a written report.', pricingMode: 'request', primaryAction: 'request_quote', businessId: seller.business.id, ...extra } });
  if (r.statusCode !== 201) throw new Error(r.body);
  await t.app.inject({ method: 'POST', url: `/v1/listings/${r.json().id}/publish`, headers: seller.user.auth, payload: { publish: true } });
  return r.json().id as string;
}
const ask = (id: string, payload: Record<string, unknown>, ip = '10.77.1.' + Math.floor(Math.random() * 200 + 1)) =>
  t.app.inject({ method: 'POST', url: `/v1/ecosystem/listings/${id}/guest-inquiries`, remoteAddress: ip, payload });
const sys = (q: string, p: unknown[]) => t.db.system(s => s.query(q, p));

describe('Guest showcase inquiries', () => {
  it('records a visitor request as an unverified CRM contact with a note, a reply task and a notice, once per day', async () => {
    const id = await listing();
    const body = { name: 'Dana Visitor', email: 'Dana.Visitor@Example.org', message: 'Can you look at my roof this week?', consent: true };
    expect((await ask(id, { ...body, consent: false })).statusCode).toBe(400);
    const r = await ask(id, body);
    expect(r.statusCode).toBe(202);
    expect((await ask(id, body)).statusCode).toBe(202);
    const g = (await sys('select * from showcase_guest_inquiries where listing_id = $1', [id])).rows;
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ guest_name: 'Dana Visitor', guest_email: 'dana.visitor@example.org', business_id: seller.business.id });
    expect(g[0].consent_text).toMatch(/not consent to marketing/);
    const c = (await sys('select source, tags, email_ok, sms_ok, owner_user_id from crm_contacts where id = $1', [g[0].crm_contact_id])).rows[0];
    expect(c).toEqual({ source: 'storefront', tags: ['public inquiry', 'unverified guest'], email_ok: false, sms_ok: false, owner_user_id: seller.user.id });
    expect((await sys(`select count(*)::int n from crm_tasks where dedupe_key = $1 and assigned_to = $2`, ['guest-showcase:' + g[0].id, seller.user.id])).rows[0].n).toBe(1);
    expect((await sys(`select body from crm_activities where contact_id = $1`, [g[0].crm_contact_id])).rows[0].body).toMatch(/Unverified public inquiry for Storm roof check.*this week/);
    const n = (await sys(`select title, link from notifications where user_id = $1 and event_key = 'listing.guest_inquiry'`, [seller.user.id])).rows;
    expect(n).toEqual([{ title: 'New public inquiry for Storm roof check', link: '/portal/inquiries' }]);
    // A second request from the same email reuses the contact.
    await ask(id, { ...body, message: 'Also the gutters, please.' });
    expect((await sys('select count(distinct crm_contact_id)::int c, count(*)::int n from showcase_guest_inquiries where listing_id = $1', [id])).rows[0]).toEqual({ c: 1, n: 2 });
  });

  it('refuses members-only, draft and unknown listings, and bad input', async () => {
    const members = await listing({ visibility: 'members' });
    expect((await ask(members, { name: 'A', email: 'a@example.org', message: 'Hello there', consent: true })).statusCode).toBe(404);
    const draft = (await t.app.inject({ method: 'POST', url: '/v1/listings', headers: seller.user.auth, payload: { kind: 'service', name: 'Draft thing', category: 'Roofing',
      description: 'Not published yet at all.', pricingMode: 'request', primaryAction: 'request_quote', businessId: seller.business.id } })).json().id;
    expect((await ask(draft, { name: 'A', email: 'a@example.org', message: 'Hello there', consent: true })).statusCode).toBe(404);
    expect((await ask('00000000-0000-4000-8000-000000000000', { name: 'A', email: 'a@example.org', message: 'Hello there', consent: true })).statusCode).toBe(404);
    const pub = await listing({ name: 'Gutter cleaning' });
    expect((await ask(pub, { name: 'A', email: 'not-an-email', message: 'Hello there', consent: true })).statusCode).toBe(400);
    expect((await ask(pub, { name: 'A', email: 'a@example.org', message: 'Hi', consent: true })).statusCode).toBe(400);
  });

  it('only owners, managers and sales reps of the business read the requests', async () => {
    const id = await listing({ name: 'Skylight repair' });
    await ask(id, { name: 'Lee Guest', email: 'lee@example.org', message: 'Do you fix leaking skylights?', consent: true });
    const r = (await t.app.inject({ method: 'GET', url: `/v1/ecosystem/guest-inquiries?businessId=${seller.business.id}`, headers: seller.user.auth })).json();
    expect(r.inquiries.find((x: any) => x.listing.id === id)).toMatchObject({ name: 'Lee Guest', email: 'lee@example.org', verified: false });
    const other = await register(t, 'Someone Else');
    expect((await t.app.inject({ method: 'GET', url: `/v1/ecosystem/guest-inquiries?businessId=${seller.business.id}`, headers: other.auth })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: `/v1/ecosystem/guest-inquiries?businessId=${seller.business.id}` })).statusCode).toBe(401);
    const assoc = (await sys('select association_id x from businesses where id = $1', [seller.business.id])).rows[0].x;
    expect((await t.db.tx({ userId: other.id, mfa: false, associationId: assoc }, s => s.query('select count(*)::int n from showcase_guest_inquiries'))).rows[0].n).toBe(0);
  });
});
