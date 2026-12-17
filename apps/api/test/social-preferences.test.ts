// RR-61 (mobile app thread, 17 December 2026, V8 GET /v1/social/preferences): a member sees what they follow and mute, with names, so they can undo it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>; let b: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, 'Prefs Alpha'); b = await makeActiveMember(t, admin, 'Prefs Beta'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const post = (u: User, url: string, payload: any) => t.app.inject({ method: 'POST', url, headers: u.auth, payload });

describe('follows and mutes list', () => {
  it('lists the member\'s own follows and mutes with names, and only theirs', async () => {
    expect((await post(a.user, '/v1/social/follow', { targetType: 'business', targetId: b.business.id, follow: true })).statusCode).toBe(200);
    expect((await post(a.user, '/v1/social/follow', { targetType: 'user', targetId: b.user.id, follow: true })).statusCode).toBe(200);
    expect((await post(a.user, '/v1/social/mute', { targetType: 'business', targetKey: b.business.id, mute: true })).statusCode).toBe(200);
    expect((await post(a.user, '/v1/social/mute', { targetType: 'hashtag', targetKey: 'Roofing', mute: true })).statusCode).toBe(200);
    const r = await t.app.inject({ method: 'GET', url: '/v1/social/preferences', headers: a.user.auth });
    expect(r.statusCode, r.body).toBe(200);
    const slug = (await t.db.system(q => q.query('select slug from businesses where id = $1', [b.business.id]))).rows[0].slug;
    expect(r.json().follows).toEqual(expect.arrayContaining([
      expect.objectContaining({ targetType: 'business', targetId: b.business.id, name: 'Prefs Beta', slug }),
      expect.objectContaining({ targetType: 'user', targetId: b.user.id, name: 'Prefs Beta Owner', slug: null })]));
    expect(r.json().mutes).toEqual(expect.arrayContaining([
      { targetType: 'business', targetKey: b.business.id, name: 'Prefs Beta' }, { targetType: 'hashtag', targetKey: 'roofing', name: '#roofing' }]));
    // Another member sees none of these.
    const other = (await t.app.inject({ method: 'GET', url: '/v1/social/preferences', headers: b.user.auth })).json();
    expect(other).toEqual({ follows: [], mutes: [] });
    expect((await t.app.inject({ method: 'GET', url: '/v1/social/preferences' })).statusCode).toBe(401);
    // Undo both kinds and the list empties.
    await post(a.user, '/v1/social/follow', { targetType: 'business', targetId: b.business.id, follow: false });
    await post(a.user, '/v1/social/follow', { targetType: 'user', targetId: b.user.id, follow: false });
    await post(a.user, '/v1/social/mute', { targetType: 'business', targetKey: b.business.id, mute: false });
    await post(a.user, '/v1/social/mute', { targetType: 'hashtag', targetKey: 'roofing', mute: false });
    expect((await t.app.inject({ method: 'GET', url: '/v1/social/preferences', headers: a.user.auth })).json()).toEqual({ follows: [], mutes: [] });
  });
});
