// RR-58 (mobile app thread asks, 17 December 2026): a read of follow state for one business or member, and a member's own registration id on
// GET /v1/events?mine=true so the website and apps can cancel a registration from a list.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let host: Awaited<ReturnType<typeof makeActiveMember>>; let fan: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); host = await makeNetworkHost(t, admin, 'Follow Host'); fan = await makeActiveMember(t, admin, 'Follow Fan'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

describe('follow state', () => {
  it('reports following and the follower count, before and after follow and unfollow', async () => {
    const url = `/v1/social/following?targetType=business&targetId=${host.business.id}`;
    let r = await t.app.inject({ method: 'GET', url, headers: fan.user.auth });
    expect(r.statusCode, r.body).toBe(200); expect(r.json()).toMatchObject({ following: false, followers: 0 });
    expect((await t.app.inject({ method: 'POST', url: '/v1/social/follow', headers: fan.user.auth, payload: { targetType: 'business', targetId: host.business.id, follow: true } })).statusCode).toBe(200);
    r = await t.app.inject({ method: 'GET', url, headers: fan.user.auth }); expect(r.json()).toMatchObject({ following: true, followers: 1 });
    // Signed out: never following, count still shown.
    r = await t.app.inject({ method: 'GET', url }); expect(r.statusCode).toBe(200); expect(r.json()).toMatchObject({ following: false, followers: 1 });
    // The host does not follow its own business.
    r = await t.app.inject({ method: 'GET', url, headers: host.user.auth }); expect(r.json().following).toBe(false);
    expect((await t.app.inject({ method: 'POST', url: '/v1/social/follow', headers: fan.user.auth, payload: { targetType: 'business', targetId: host.business.id, follow: false } })).statusCode).toBe(200);
    r = await t.app.inject({ method: 'GET', url, headers: fan.user.auth }); expect(r.json()).toMatchObject({ following: false, followers: 0 });
  });
});

describe('follow notice (RR-60)', () => {
  it('tells the followed business\'s owner, with a link to the follower\'s business page', async () => {
    await t.app.inject({ method: 'POST', url: '/v1/social/follow', headers: fan.user.auth, payload: { targetType: 'business', targetId: host.business.id, follow: false } });
    await t.db.system(q => q.query(`delete from notifications where event_key = 'follower.new' and user_id = $1`, [host.user.id]));
    expect((await t.app.inject({ method: 'POST', url: '/v1/social/follow', headers: fan.user.auth, payload: { targetType: 'business', targetId: host.business.id, follow: true } })).statusCode).toBe(200);
    const slug = (await t.db.system(q => q.query('select slug from businesses where id = $1', [fan.business.id]))).rows[0].slug;
    const n = (await t.db.system(q => q.query(`select title, link from notifications where event_key = 'follower.new' and user_id = $1`, [host.user.id]))).rows;
    expect(n).toEqual([{ title: expect.stringMatching(/started following your business$/), link: `/m/${slug}` }]);
    // A member following their own business gets no notice.
    await t.app.inject({ method: 'POST', url: '/v1/social/follow', headers: host.user.auth, payload: { targetType: 'business', targetId: host.business.id, follow: true } });
    expect((await t.db.system(q => q.query(`select count(*)::int n from notifications where event_key = 'follower.new' and user_id = $1`, [host.user.id]))).rows[0].n).toBe(1);
    await t.app.inject({ method: 'POST', url: '/v1/social/follow', headers: host.user.auth, payload: { targetType: 'business', targetId: host.business.id, follow: false } });
    await t.app.inject({ method: 'POST', url: '/v1/social/follow', headers: fan.user.auth, payload: { targetType: 'business', targetId: host.business.id, follow: false } });
  });
});

describe('my registrations list', () => {
  it('gives the member\'s own registration id, which cancels the registration', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/v1/events', headers: host.user.auth, payload: { organizerBusinessId: host.business.id, kind: 'networking', title: 'Cancel Mixer',
      description: 'Meet members', startsAt: inDays(6), endsAt: inDays(6, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' } });
    expect(r.statusCode, r.body).toBe(201); const id = r.json().id;
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/${id}/publish`, headers: host.user.auth })).statusCode).toBeLessThan(300);
    const reg = await t.app.inject({ method: 'POST', url: `/v1/events/${id}/register`, headers: fan.user.auth, payload: { policyAccepted: true } });
    expect(reg.statusCode, reg.body).toBeLessThan(300); const regId = reg.json().registrationId;
    let list = (await t.app.inject({ method: 'GET', url: '/v1/events?mine=true&limit=100', headers: fan.user.auth })).json().events;
    expect(list.find((e: any) => e.id === id)).toMatchObject({ myRegistrationId: regId, myRegistrationStatus: 'confirmed' });
    // The plain list does not carry the field.
    const plain = (await t.app.inject({ method: 'GET', url: '/v1/events?limit=100', headers: fan.user.auth })).json().events.find((e: any) => e.id === id);
    expect(plain).not.toHaveProperty('myRegistrationId');
    // Someone else cannot cancel it.
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/registrations/${regId}/cancel`, headers: host.user.auth })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/registrations/${regId}/cancel`, headers: fan.user.auth })).statusCode).toBe(200);
    list = (await t.app.inject({ method: 'GET', url: '/v1/events?mine=true&limit=100', headers: fan.user.auth })).json().events;
    expect(list.find((e: any) => e.id === id)).toBeUndefined();
    const ev = (await t.app.inject({ method: 'GET', url: `/v1/events/${id}`, headers: fan.user.auth })).json();
    expect(ev.myRegistration).toBeNull(); expect(ev.event.confirmed).toBe(0);
  });
});
