// RR-162: the member-hosted event flow on the website. A member answers an invite with "I'm in" and agrees to follow-up; the host checks
// people in from the door list by name (no ticket scan); the follow-up list links each consenting attendee to their CRM contact, which
// shows Registered and Attended. Only the host checks in; only confirmed registrations can be checked in; checking in twice changes nothing.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let m1: M; let m2: M; let ev: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeNetworkHost(t, admin, `Door Host ${n}`); m1 = await makeActiveMember(t, admin, `Door One ${n}`); m2 = await makeActiveMember(t, admin, `Door Two ${n}`);
  const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'workshop', title: `Door Workshop ${n}`, description: 'Hands on',
    startsAt: inDays(2), endsAt: inDays(2, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' });
  expect(r.statusCode, r.body).toBe(201); ev = r.json().id;
  expect((await go(host.user, 'POST', `/v1/events/${ev}/publish`)).statusCode).toBeLessThan(300);
  const inv = await go(host.user, 'POST', `/v1/events/${ev}/invites`, { audience: 'selected', userIds: [m1.user.id, m2.user.id] });
  expect(inv.statusCode, inv.body).toBeLessThan(300);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

const inviteOf = async (u: M) => (await sys(`select id from event_invites where event_id = $1 and user_id = $2`, [ev, u.user.id])).rows[0].id;
const reg = async (u: M) => (await sys(`select id, followup_consent, consent_record_id, checked_in_at from event_registrations where event_id = $1 and user_id = $2`, [ev, u.user.id])).rows[0];

describe('Member-hosted event at the door', () => {
  it("I'm in with follow-up records consent; without it records none; consent can be added later", async () => {
    expect((await go(m1.user, 'POST', `/v1/events/invites/${await inviteOf(m1)}/respond`, { response: 'going', followupConsent: true })).statusCode).toBe(200);
    expect((await go(m2.user, 'POST', `/v1/events/invites/${await inviteOf(m2)}/respond`, { response: 'going' })).statusCode).toBe(200);
    expect(await reg(m1)).toMatchObject({ followup_consent: true, consent_record_id: expect.anything() });
    expect(await reg(m2)).toMatchObject({ followup_consent: false, consent_record_id: null });
    expect((await go(m2.user, 'POST', `/v1/events/invites/${await inviteOf(m2)}/respond`, { response: 'going' })).statusCode).toBe(200);
    expect((await reg(m2)).followup_consent).toBe(false);
  });

  it('the host checks people in by name; nobody else can; the follow-up list links the CRM contact', async () => {
    const r1 = await reg(m1); const r2 = await reg(m2);
    expect((await go(m2.user, 'POST', `/v1/events/${ev}/attendees/${r1.id}/check-in`)).statusCode).toBe(403);
    const c = await go(host.user, 'POST', `/v1/events/${ev}/attendees/${r1.id}/check-in`);
    expect(c.statusCode, c.body).toBe(200); expect(c.json().alreadyCheckedIn).toBe(false);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/attendees/${r1.id}/check-in`)).json().alreadyCheckedIn).toBe(true);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/attendees/${r2.id}/check-in`)).statusCode).toBe(200);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/attendees/00000000-0000-4000-8000-000000000000/check-in`)).statusCode).toBe(404);
    await sys(`update event_registrations set status = 'canceled' where id = $1`, [r2.id]);
    const r3 = await go(host.user, 'POST', `/v1/events/${ev}/attendees/${r2.id}/check-in`);
    expect(r3.statusCode).toBe(200); expect(r3.json().alreadyCheckedIn).toBe(true); // checked in before it was canceled: reported, not changed
    const a = (await go(host.user, 'GET', `/v1/events/${ev}/attendees`)).json().attendees;
    const one = a.find((x: any) => x.id === r1.id); const two = a.find((x: any) => x.id === r2.id);
    expect(one).toMatchObject({ followupConsent: true, checkedInAt: expect.any(String), crmContactId: expect.any(String) });
    expect(two.crmContactId).toBeNull();
    const contact = (await go(host.user, 'GET', `/v1/crm/${host.business.id}/contacts/${one.crmContactId}`)).json();
    const s = JSON.stringify(contact);
    expect(s).toContain(`Registered for Door Workshop ${n}`); expect(s).toContain(`Attended Door Workshop ${n}`);
    expect((await sys(`select count(*)::int n from point_ledger where user_id = $1 and event_key = 'event_attended'`, [m1.user.id])).rows[0].n).toBe(1);
  });

  it('a waitlisted or canceled registration that was never checked in cannot be checked in', async () => {
    const m3 = await makeActiveMember(t, admin, `Door Three ${n}`);
    const r = (await go(m3.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true })).json();
    await sys(`update event_registrations set status = 'waitlisted' where id = $1`, [r.registrationId]);
    const x = await go(host.user, 'POST', `/v1/events/${ev}/attendees/${r.registrationId}/check-in`);
    expect(x.statusCode).toBe(400); expect(x.json().error).toBe('ticket_not_confirmed');
  });
});
