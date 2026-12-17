// RR-87 (S25-0233, S25-0236, S25-0237, S25-0258), matched with the member app: business size, referral preferences and availability
// filters on Find me someone like this (a business that set none only shows with Any), and Invite to collaborate into a collaboration room.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let s: M; let a: M; let b: M; let c: M;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
const word = 'zeppelinweld' + Math.random().toString(36).slice(2, 7);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  [s, a, b, c] = [await makeActiveMember(t, admin, 'Filter Seed Welding'), await makeActiveMember(t, admin, 'Filter Alpha Welding'), await makeActiveMember(t, admin, 'Filter Beta Welding'), await makeActiveMember(t, admin, 'Filter Gamma Welding')];
  await t.db.system(x => x.query(`update businesses set services_text = $2 where id = any($1)`, [[s, a, b, c].map(m => m.business.id), `Custom ${word} for trailers`]));
});
afterAll(async () => { await t.app.close(); await t.db.close(); });
const ids = async (qs = '') => ((await inj(s.user, 'GET', `/matchmaker/like-this?kind=business&id=${s.business.id}&limit=40${qs}`)).json().matches as any[])
  .filter(m => [a, b, c].some(x => x.business.id === m.businessId));
const names = async (qs = '') => (await ids(qs)).map(m => m.name).sort();

describe('Matchmaker filters', () => {
  it('owners set size, referrals wanted and availability; the filters keep businesses that set none out unless Any', async () => {
    expect((await inj(a.user, 'PATCH', `/businesses/${a.business.id}`, { availabilityStatus: 'maybe' })).statusCode).toBe(400);
    await t.db.system(x => x.query(`update businesses set service_scope = 'national', country = 'MX' where id = $1`, [a.business.id]));
    expect((await inj(a.user, 'PATCH', `/businesses/${a.business.id}`, { businessSize: '2_10', availabilityStatus: 'open', referralPreferences: 'Commercial roofing jobs in Plano' })).statusCode).toBe(200);
    // Saving these fields leaves everything else as it was.
    expect((await t.db.system(x => x.query('select service_scope, country from businesses where id = $1', [a.business.id]))).rows[0]).toEqual({ service_scope: 'national', country: 'MX' });
    expect((await inj(b.user, 'PATCH', `/businesses/${b.business.id}`, { businessSize: '11_50', availabilityStatus: 'limited', referralPreferences: 'Kitchen remodels' })).statusCode).toBe(200);
    expect(await names()).toEqual(['Filter Alpha Welding', 'Filter Beta Welding', 'Filter Gamma Welding']);
    expect(await names('&size=2_10')).toEqual(['Filter Alpha Welding']);
    expect(await names('&size=51_200')).toEqual([]);
    expect(await names('&availability=open')).toEqual(['Filter Alpha Welding']);
    expect(await names('&availability=open_or_limited')).toEqual(['Filter Alpha Welding', 'Filter Beta Welding']);
    expect(await names('&wants=kitchen')).toEqual(['Filter Beta Welding']);
    expect(await names('&wants=' + encodeURIComponent('roofing Plano'))).toEqual(['Filter Alpha Welding']);
    expect(await names('&wants=plumbing')).toEqual([]);
    expect((await inj(s.user, 'GET', `/matchmaker/like-this?kind=business&id=${s.business.id}&size=huge`)).statusCode).toBe(400);
    const all = await ids();
    const byName = (n: string) => all.find(m => m.name === n);
    expect(byName('Filter Alpha Welding')).toMatchObject({ businessSize: '2_10', availability: 'open', referralsWanted: 'Commercial roofing jobs in Plano' });
    expect(byName('Filter Gamma Welding')).toMatchObject({ businessSize: null, availability: null, referralsWanted: null });
    expect(byName('Filter Alpha Welding').actions.inviteToCollaborate).toBe(`/portal/rooms?invite=${a.business.id}`);
    const pub = (await inj(s.user, 'GET', `/businesses/by-slug/${byName('Filter Alpha Welding').slug}`)).json().business;
    expect((await inj(s.user, 'GET', `/businesses/${a.business.id}`)).json().business).toMatchObject({ name: 'Filter Alpha Welding', availabilityStatus: 'open' });
    expect(pub).toMatchObject({ businessSize: '2_10', availabilityStatus: 'open', referralPreferences: 'Commercial roofing jobs in Plano' });
  });
});

describe('Invite to collaborate', () => {
  it('a room host invites a member business; its team accepts and joins, or declines; others cannot invite', async () => {
    const room = (await inj(s.user, 'POST', '/spotlight/rooms', { name: 'Trailer welding project', kind: 'project', openToJoin: false, businessId: s.business.id, inviteBusinessId: a.business.id })).json().id;
    expect((await inj(a.user, 'GET', `/spotlight/rooms/${room}`)).statusCode).toBe(404);
    const got = (await inj(a.user, 'GET', '/spotlight/room-invites')).json();
    const inv = got.received.find((x: any) => x.roomId === room);
    expect(inv).toMatchObject({ roomName: 'Trailer welding project', status: 'pending', business: { id: a.business.id }, from: { business: 'Filter Seed Welding' } });
    expect((await t.db.system(x => x.query(`select title, link from notifications where user_id = $1 and event_key = 'room.invite'`, [a.user.id]))).rows)
      .toEqual([{ title: 'Filter Seed Welding invited you to collaborate in Trailer welding project', link: '/portal/rooms?tab=invites' }]);
    expect((await inj(s.user, 'GET', '/spotlight/room-invites')).json().sent.map((x: any) => x.id)).toContain(inv.id);
    expect((await inj(b.user, 'POST', `/spotlight/rooms/${room}/invites`, { businessId: c.business.id })).statusCode).toBe(403);
    expect((await inj(b.user, 'POST', `/spotlight/room-invites/${inv.id}`, { accept: true })).statusCode).toBe(404);
    expect((await inj(a.user, 'POST', `/spotlight/room-invites/${inv.id}`, { accept: true })).json()).toEqual({ ok: true, roomId: room });
    const r = (await inj(a.user, 'GET', `/spotlight/rooms/${room}`)).json();
    expect(r.members.map((m: any) => m.business)).toEqual(['Filter Seed Welding', 'Filter Alpha Welding']);
    expect((await inj(a.user, 'POST', `/spotlight/room-invites/${inv.id}`, { accept: true })).statusCode).toBe(404);
    expect((await inj(a.user, 'GET', '/spotlight/rooms')).json().rooms.find((x: any) => x.id === room)).toMatchObject({ joined: true, host: false });
    const i2 = (await inj(s.user, 'POST', `/spotlight/rooms/${room}/invites`, { businessId: c.business.id, note: 'Need a second welder' })).json();
    expect(i2.status).toBe('pending');
    expect((await inj(c.user, 'POST', `/spotlight/room-invites/${i2.id}`, { accept: false })).json()).toEqual({ ok: true, roomId: null });
    expect((await inj(c.user, 'GET', `/spotlight/rooms/${room}`)).statusCode).toBe(404);
    expect((await inj(c.user, 'GET', '/spotlight/room-invites')).json().received.find((x: any) => x.id === i2.id)).toMatchObject({ status: 'declined', note: 'Need a second welder' });
    expect((await inj(s.user, 'POST', `/spotlight/rooms/${room}/invites`, { businessId: '00000000-0000-4000-8000-000000000000' })).statusCode).toBe(404);
  });
});
