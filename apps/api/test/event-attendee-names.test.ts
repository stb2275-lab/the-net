// RR-55 (mobile app thread, 17 December 2026 13:46 UTC): GET /v1/events/:id/attendees returned name and business null for every member registrant
// when the host read it, because row security hides other members' users and business_members rows. Names now come through app.event_attendee_names.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let host: Awaited<ReturnType<typeof makeActiveMember>>; let guest: Awaited<ReturnType<typeof makeActiveMember>>; let other: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); host = await makeNetworkHost(t, admin, 'Names Host'); guest = await makeActiveMember(t, admin, 'Names Guest'); other = await makeActiveMember(t, admin, 'Names Other'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

describe('event RSVP list names', () => {
  it('shows the host each member registrant\'s name and business, and nobody else', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/v1/events', headers: host.user.auth, payload: { organizerBusinessId: host.business.id, kind: 'networking', title: 'Names Mixer',
      description: 'Meet members', startsAt: inDays(5), endsAt: inDays(5, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' } });
    expect(r.statusCode, r.body).toBe(201); const id = r.json().id;
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/${id}/publish`, headers: host.user.auth })).statusCode).toBeLessThan(300);
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/${id}/register`, headers: guest.user.auth, payload: { policyAccepted: true } })).statusCode).toBeLessThan(300);
    const att = await t.app.inject({ method: 'GET', url: `/v1/events/${id}/attendees`, headers: host.user.auth });
    expect(att.statusCode).toBe(200);
    expect(att.json().attendees).toEqual([expect.objectContaining({ name: 'Names Guest Owner', business: 'Names Guest', status: 'confirmed' })]);
    expect((await t.app.inject({ method: 'GET', url: `/v1/events/${id}/attendees`, headers: other.user.auth })).statusCode).toBe(403);
    // The definer itself answers nothing to a member who does not host the event.
    const assoc = (await t.db.system(s => s.query("select id from associations where slug = 'the-net'"))).rows[0].id;
    const direct = await t.db.tx({ associationId: assoc, userId: other.user.id, mfa: false }, s => s.query('select * from app.event_attendee_names($1)', [id]));
    expect(direct.rowCount).toBe(0);
    const asHost = await t.db.tx({ associationId: assoc, userId: host.user.id, mfa: false }, s => s.query('select name, business from app.event_attendee_names($1)', [id]));
    expect(asHost.rows).toEqual([{ name: 'Names Guest Owner', business: 'Names Guest' }]);
  });
});
