// RR-184: member events are for collaboration (Steven, Dec 19). A member announces an event, invites members and partners with other
// members as co-hosts. To attend, people contact the host. THE NET registers nobody for a member event: no sign-up, tickets, seat limit,
// check-in, thank-you or survey. THE NET's own events, posted by THE NET's events office, keep registration.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let partner: M; let guest: M; let office: M; let ev: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u ? u.auth : {}, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const body = (biz: string, extra: Record<string, unknown> = {}) => ({ organizerBusinessId: biz, kind: 'workshop', title: `Co-hosted Workshop ${n}`, description: 'Two members, one room',
  startsAt: inDays(4), endsAt: inDays(4, 20), timeZone: 'America/Chicago', address: '300 Elm St, Dallas, TX', visibility: 'members', ...extra });

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeActiveMember(t, admin, `Collab Host ${n}`); partner = await makeActiveMember(t, admin, `Collab Partner ${n}`);
  guest = await makeActiveMember(t, admin, `Collab Guest ${n}`); office = await makeNetworkHost(t, admin, `Collab Office ${n}`);
  const r = await go(host.user, 'POST', '/v1/events', body(host.business.id, { capacity: 20, registrationDeadline: inDays(3), refundPolicy: 'None',
    tickets: [{ name: 'Paid seat', priceCents: 2500 }] }));
  expect(r.statusCode, r.body).toBe(201); ev = r.json().id; expect(r.json().networkEvent).toBe(false);
  expect((await go(host.user, 'POST', `/v1/events/${ev}/publish`)).statusCode).toBeLessThan(300);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Member events: announce, invite, partner, contact the host', () => {
  it('a member event keeps no tickets, seat limit or sign-up deadline, and a member cannot mark it a THE NET event', async () => {
    const row = (await sys('select network_event, capacity, registration_deadline, refund_policy from events where id = $1', [ev])).rows[0];
    expect(row).toMatchObject({ network_event: false, capacity: null, registration_deadline: null, refund_policy: '' });
    expect((await sys('select count(*)::int n from ticket_types where event_id = $1', [ev])).rows[0].n).toBe(0);
    const no = await go(host.user, 'POST', '/v1/events', body(host.business.id, { networkEvent: true }));
    expect(no.statusCode).toBe(403); expect(no.body).toContain('network_event_staff_only');
  });

  it('nobody can register: member, guest, or a row written straight to the database', async () => {
    const r = await go(guest.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true });
    expect(r.statusCode).toBe(400); expect(r.body).toContain('contact_host');
    const g = await go(null, 'POST', `/v1/events/${ev}/register-guest`, { name: 'Walk In', email: `walkin-${n}@example.com`, policyAccepted: true });
    expect(g.statusCode).toBeGreaterThanOrEqual(400); // a members event is closed to guests, and no one is registered either way
    await expect(sys(`insert into event_registrations(event_id, user_id, status, quantity, qr_token_hash) values ($1,$2,'confirmed',1,'x')`, [ev, guest.user.id])).rejects.toThrow(/member_event_no_registration/);
    await expect(sys(`insert into ticket_types(event_id, name, price_cents) values ($1,'Sneaky',0)`, [ev])).rejects.toThrow(/member_event_no_registration/);
  });

  it('the event page shows how to reach the host and the co-hosting members', async () => {
    await go(host.user, 'PUT', '/v1/cards/mine', { businessId: host.business.id, personName: 'Hana Host', phone: '214-555-0177', phoneLevel: 'members', email: `hana-${n}@example.com`, emailLevel: 'members' });
    await go(host.user, 'PUT', `/v1/businesses/${host.business.id}/social-handles`, { instagram: `collabhost${n}` });
    const inv = await go(host.user, 'POST', `/v1/event-partners/events/${ev}`, { businessId: partner.business.id });
    expect(inv.statusCode, inv.body).toBeLessThan(300);
    expect((await go(partner.user, 'POST', `/v1/event-partners/${inv.json().id}`, { action: 'approve' })).json().status).toBe('approved');
    const d = (await go(guest.user, 'GET', `/v1/events/${ev}`)).json();
    expect(d.event.networkEvent).toBe(false); expect(d.event.attend).toBe('contact_host');
    expect(d.tickets).toEqual([]);
    expect(d.host.attendLine).toBe('To attend, contact the host.');
    expect(d.host.contact.phone).toBe('214-555-0177');
    expect(d.host.socialHandles.instagram).toBe(`collabhost${n}`);
    expect(d.cohosts.map((c: any) => c.name)).toEqual([`Collab Partner ${n}`]);
  });

  it("an invite answer is only the member's answer to the host; nobody is registered", async () => {
    const s = await go(host.user, 'POST', `/v1/events/${ev}/invites`, { audience: 'selected', userIds: [guest.user.id] });
    expect(s.json().sent).toBe(1);
    const mine = (await go(guest.user, 'GET', '/v1/events/invites/mine')).json().invites.find((i: any) => i.eventId === ev);
    const a = (await go(guest.user, 'POST', `/v1/events/invites/${mine.id}/respond`, { response: 'going', followupConsent: true })).json();
    expect(a).toMatchObject({ ok: true, response: 'going', registration: null, attend: 'contact_host' });
    expect((await sys('select count(*)::int n from event_registrations where event_id = $1', [ev])).rows[0].n).toBe(0);
    expect((await sys(`select count(*)::int n from consent_records where purpose = $1`, ['event:' + ev])).rows[0].n).toBe(0);
    expect((await go(host.user, 'GET', `/v1/events/${ev}/invites/summary`)).json().going).toBe(1);
  });

  it('thank-you notes and surveys are not offered on a member event', async () => {
    expect((await go(host.user, 'POST', `/v1/events/${ev}/after/thank-you`, { message: 'Thanks for coming' })).body).toContain('member_event');
    expect((await go(host.user, 'PUT', `/v1/events/${ev}/survey`, { questions: [{ id: 'q1', text: 'How was it', type: 'rating' }] })).body).toContain('member_event');
  });

  it("THE NET's events office posts THE NET events, which keep registration", async () => {
    const r = await go(office.user, 'POST', '/v1/events', body(office.business.id, { title: `THE NET Mixer ${n}` }));
    expect(r.json().networkEvent).toBe(true);
    await go(office.user, 'POST', `/v1/events/${r.json().id}/publish`);
    const reg = await go(guest.user, 'POST', `/v1/events/${r.json().id}/register`, { policyAccepted: true });
    expect(reg.statusCode, reg.body).toBeLessThan(300); expect(reg.json().status).toBe('confirmed');
    expect((await go(guest.user, 'GET', `/v1/events/${r.json().id}`)).json().event.attend).toBe('register');
  });
});

describe("THE NET takes on a member's event", () => {
  it('only the events office can, and the event then takes sign-ups', async () => {
    const r = await go(host.user, 'POST', '/v1/events', body(host.business.id, { title: `Taken On ${n}` }));
    const id = r.json().id; await go(host.user, 'POST', `/v1/events/${id}/publish`);
    expect((await go(host.user, 'POST', `/v1/events/${id}/network`, { networkEvent: true })).statusCode).toBe(403);
    const take = await go(office.user, 'POST', `/v1/events/${id}/network`, { networkEvent: true }); expect(take.json().networkEvent, take.body).toBe(true);
    const reg = await go(guest.user, 'POST', `/v1/events/${id}/register`, { policyAccepted: true });
    expect(reg.statusCode, reg.body).toBeLessThan(300);
    expect((await go(office.user, 'POST', `/v1/events/${id}/network`, { networkEvent: false })).statusCode).toBe(409);
  });
});
