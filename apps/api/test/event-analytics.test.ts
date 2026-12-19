// RR-156 (S25-0305): event results for the host. Visits to the event page count once per visitor per Central day (bots and the host's own
// people are not counted); seats registered and checked in, attendance, waitlist, canceled, follow-up consent and guests come from the
// registrations. Only the host sees them.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let m1: M; let m2: M; let m3: M; let ev: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User | null, method: string, url: string, payload?: unknown, extra: Record<string, string> = {}) => t.app.inject({ method: method as any, url, headers: { ...(u ? u.auth : { 'x-thenet-association': 'the-net' }), ...extra }, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const browser = (ip: string) => ({ 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36', 'x-forwarded-for': ip });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeNetworkHost(t, admin, `Ev Host ${n}`); m1 = await makeActiveMember(t, admin, `Ev One ${n}`); m2 = await makeActiveMember(t, admin, `Ev Two ${n}`); m3 = await makeActiveMember(t, admin, `Ev Three ${n}`);
  const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'networking', title: `Ev Mixer ${n}`, description: 'Meet members',
    startsAt: inDays(5), endsAt: inDays(5, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' });
  expect(r.statusCode, r.body).toBe(201); ev = r.json().id;
  expect((await go(host.user, 'POST', `/v1/events/${ev}/publish`)).statusCode).toBeLessThan(300);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Event results', () => {
  it("counts page visits once per visitor per day, without bots or the host's own people", async () => {
    for (const [u, ip] of [[m1.user, '198.51.100.11'], [m1.user, '198.51.100.11'], [m2.user, '198.51.100.12'], [m3.user, '198.51.100.13']] as const)
      expect((await go(u, 'POST', '/v1/pages/views', { kind: 'event', eventId: ev }, browser(ip))).statusCode).toBe(204);
    expect((await go(host.user, 'POST', '/v1/pages/views', { kind: 'event', eventId: ev }, browser('198.51.100.14'))).statusCode).toBe(204);
    expect((await go(m1.user, 'POST', '/v1/pages/views', { kind: 'event', eventId: ev }, { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)', 'x-forwarded-for': '198.51.100.15' })).statusCode).toBe(204);
    expect((await go(m1.user, 'POST', '/v1/pages/views', { kind: 'event', slug: 'abc-def' }, browser('198.51.100.11'))).statusCode).toBe(400);
    expect((await go(m1.user, 'POST', '/v1/pages/views', { kind: 'event', eventId: '00000000-0000-4000-8000-000000000000' }, browser('198.51.100.11'))).statusCode).toBe(404);
    expect((await sys(`select count(*)::int n, min(business_id::text) b from page_views where kind = 'event' and ref_id = $1`, [ev])).rows[0]).toEqual({ n: 3, b: host.business.id });
  });

  it('gives the host registrations, attendance and the rest; nobody else', async () => {
    expect((await go(m1.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true, followupConsent: true, quantity: 2 })).statusCode).toBeLessThan(300);
    expect((await go(m2.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true })).statusCode).toBeLessThan(300);
    expect((await go(m3.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true, followupConsent: true })).statusCode).toBeLessThan(300);
    await sys(`insert into event_registrations(event_id, guest_name, guest_email, status, quantity) values ($1,'Pat Guest',$2,'confirmed',1)`, [ev, `pat.${n}@example.org`]);
    await sys(`update event_registrations set status = 'canceled' where event_id = $1 and user_id = $2`, [ev, m3.user.id]);
    await sys(`update event_registrations set checked_in_at = now() where event_id = $1 and user_id = $2`, [ev, m1.user.id]);
    expect((await go(m1.user, 'GET', `/v1/events/${ev}/analytics`)).statusCode).toBe(403);
    const r = await go(host.user, 'GET', `/v1/events/${ev}/analytics`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ visits: 3, visitsLast7Days: 3, registrations: 3, registered: 4, checkedIn: 2, attendancePct: 50, registeredFromVisitsPct: 100,
      waitlisted: 0, pendingPayment: 0, canceled: 1, followUpConsent: 1, fromPartners: 0, guests: 1 });
  });

  it('a new event with no visits or registrations shows no percentages', async () => {
    const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'networking', title: `Ev Empty ${n}`, description: 'Nothing yet',
      startsAt: inDays(9), endsAt: inDays(9, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' });
    const a = (await go(host.user, 'GET', `/v1/events/${r.json().id}/analytics`)).json();
    expect(a).toMatchObject({ visits: 0, registered: 0, attendancePct: null, registeredFromVisitsPct: null });
  });
});
