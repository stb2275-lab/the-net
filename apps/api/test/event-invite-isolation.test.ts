// V30 port (V30 0057): event registrations, invites and invite sends stay inside the event's association, and the invite audience
// function answers only for the event's host, for a published event that has not ended, with members of that association only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let m1: M; let other: M; let ev: string; let assoc: string; let assoc2: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const as = (u: User, a: string, q: string, p: unknown[] = []) => t.db.tx({ userId: u.id, mfa: false, associationId: a }, x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeNetworkHost(t, admin, `Iso Host ${n}`); m1 = await makeActiveMember(t, admin, `Iso One ${n}`); other = await makeActiveMember(t, admin, `Iso Other ${n}`);
  assoc = (await sys('select association_id x from businesses where id = $1', [host.business.id])).rows[0].x;
  assoc2 = (await sys(`insert into associations(slug, name) values ($1, $2) returning id`, [`iso-${n}`, `Iso Association ${n}`])).rows[0].id;
  const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'networking', title: `Iso Mixer ${n}`, description: 'Meet members',
    startsAt: inDays(2), endsAt: inDays(2, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' });
  expect(r.statusCode, r.body).toBe(201); ev = r.json().id;
  expect((await go(host.user, 'POST', `/v1/events/${ev}/publish`)).statusCode).toBeLessThan(300);
  expect((await go(host.user, 'POST', `/v1/events/${ev}/invites`, { audience: 'selected', userIds: [m1.user.id] })).statusCode).toBeLessThan(300);
  expect((await go(m1.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true })).statusCode).toBeLessThan(300);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Event invite isolation', () => {
  it('the host gets an audience; any other member gets none, even for the same event', async () => {
    const q = 'select * from app.invite_audience($1, $2, null, null, $3) id';
    const hostSees = (await as(host.user, assoc, q, [ev, 'selected', [m1.user.id, other.user.id]])).rows.map(r => r.id);
    expect(hostSees.sort()).toEqual([m1.user.id, other.user.id].sort());
    expect((await as(other.user, assoc, q, [ev, 'network', []])).rowCount).toBe(0);
  });
  it('from another association the event invites and registrations are not readable, and the audience is empty', async () => {
    expect((await as(m1.user, assoc, 'select id from event_invites where event_id = $1', [ev])).rowCount).toBe(1);
    expect((await as(m1.user, assoc2, 'select id from event_invites where event_id = $1', [ev])).rowCount).toBe(0);
    expect((await as(m1.user, assoc2, 'select id from event_registrations where event_id = $1', [ev])).rowCount).toBe(0);
    expect((await as(host.user, assoc2, 'select * from app.invite_audience($1, $2, null, null, $3) id', [ev, 'network', []])).rowCount).toBe(0);
  });
  it('a city with a pattern character does not widen the audience', async () => {
    expect((await as(host.user, assoc, 'select * from app.invite_audience($1, $2, null, $3, $4) id', [ev, 'city', '%alla%', []])).rowCount).toBe(0);
    expect((await as(host.user, assoc, 'select * from app.invite_audience($1, $2, null, $3, $4) id', [ev, 'city', 'dallas', []])).rowCount).toBeGreaterThan(0);
  });
  it('the invites route still works for the host', async () => {
    const r = await go(host.user, 'POST', `/v1/events/${ev}/invites`, { audience: 'selected', userIds: [other.user.id] });
    expect(r.statusCode, r.body).toBeLessThan(300);
  });
});
