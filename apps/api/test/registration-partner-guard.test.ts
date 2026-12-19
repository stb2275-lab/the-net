// RR-169 (verifier note on RR-165): at the database, under the runtime role, the host of an event cannot change which partner link a
// registration came through (so a host cannot hand another partner a lead), while the host can still check people in.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let m1: M; let ev: string; let assoc: string;
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const as = (u: User, q: string, p: unknown[] = []) => t.db.tx({ userId: u.id, mfa: false, associationId: assoc }, x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeNetworkHost(t, admin, 'Link Guard Host'); m1 = await makeActiveMember(t, admin, 'Link Guard Guest');
  assoc = (await sys('select association_id x from businesses where id = $1', [host.business.id])).rows[0].x;
  const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'workshop', title: 'Link guard workshop', description: 'x',
    startsAt: inDays(3), endsAt: inDays(3, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' });
  ev = r.json().id;
  await go(host.user, 'POST', `/v1/events/${ev}/publish`);
  expect((await go(m1.user, 'POST', `/v1/events/${ev}/register`, { quantity: 1, policyAccepted: true })).statusCode).toBeLessThan(300);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('registration partner link guard', () => {
  it('the host cannot set or change the partner link; check-in still works', async () => {
    const reg = (await sys('select id from event_registrations where event_id = $1 and user_id = $2', [ev, m1.user.id])).rows[0].id;
    await expect(as(host.user, `update event_registrations set partner_link_id = '00000000-0000-4000-8000-000000000001' where id = $1`, [reg])).rejects.toThrow(/partner link of a registration cannot change/);
    await expect(as(m1.user, `update event_registrations set partner_link_id = '00000000-0000-4000-8000-000000000001' where id = $1`, [reg])).rejects.toThrow(/partner link|permission|row-level/);
    expect((await sys('select partner_link_id from event_registrations where id = $1', [reg])).rows[0].partner_link_id).toBeNull();
    expect((await go(host.user, 'POST', `/v1/events/${ev}/attendees/${reg}/check-in`)).statusCode).toBe(200);
  });
});
