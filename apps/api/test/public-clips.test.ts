import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u ? u.auth : {}, payload: payload as any });
const inGallery = async (id: string) => (await inj(null, 'GET', '/clips')).json().clips.some((c: any) => c.id === id);

beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, 'Delta Clips'); b = await makeActiveMember(t, admin, 'Echo Media'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Event Gallery: clips post right away, administrators moderate after posting', () => {
  it('shows a member clip in the gallery as soon as it is posted, with no approval step', async () => {
    const clip = (await inj(a.user, 'POST', '/library', { businessId: a.business.id, kind: 'clip', title: 'Delta Clips ribbon cutting', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })).json().id;
    const pub = (await inj(null, 'GET', '/clips')).json().clips;
    expect(pub.find((c: any) => c.id === clip)).toMatchObject({ title: 'Delta Clips ribbon cutting', business: { name: 'Delta Clips' } });
    const photo = (await inj(a.user, 'POST', '/library', { businessId: a.business.id, kind: 'photo', title: 'Team photo', url: 'https://img.example.com/team.jpg' })).json().id;
    expect(await inGallery(photo)).toBe(false);
    expect((await inj(a.user, 'POST', `/library/${photo}/public`, { show: true })).json().error).toBe('not_a_clip');
    await inj(a.user, 'POST', `/library/${clip}/public`, { show: false });
    expect(await inGallery(clip)).toBe(false);
    await inj(a.user, 'POST', `/library/${clip}/public`, { show: true });
    expect(await inGallery(clip)).toBe(true);
  });

  it('lets an administrator take a clip down with a reason, tells the poster, and restore it', async () => {
    const clip = (await inj(a.user, 'POST', '/library', { businessId: a.business.id, kind: 'clip', title: 'Delta Clips mixer', url: 'https://vimeo.com/76979871' })).json().id;
    expect((await inj(b.user, 'POST', `/gallery/clips/${clip}/take-down`, { reason: 'Not allowed' })).statusCode).toBe(403);
    expect((await inj(admin, 'POST', `/gallery/clips/${clip}/take-down`, { reason: 'Shows a guest who did not give photo permission' })).statusCode).toBe(200);
    expect(await inGallery(clip)).toBe(false);
    const mine = (await inj(a.user, 'GET', `/library?businessId=${a.business.id}`)).json();
    const item = (mine.items ?? mine).find((i: any) => i.id === clip);
    expect(item.takenDown.reason).toBe('Shows a guest who did not give photo permission');
    expect((await inj(a.user, 'POST', `/library/${clip}/public`, { show: true })).statusCode).toBeGreaterThanOrEqual(400);
    const n = await t.db.system(s => s.query(`select title, body from notifications where user_id = $1 and event_key = 'gallery.moderation'`, [a.user.id]));
    expect(n.rows.some((r: any) => r.body.includes('photo permission'))).toBe(true);
    expect((await inj(admin, 'POST', `/gallery/clips/${clip}/restore`, { reason: 'Guest gave permission in writing' })).statusCode).toBe(200);
    expect(await inGallery(clip)).toBe(true);
  });

  it('lets an administrator restrict a business from posting clips and lift it, all logged', async () => {
    expect((await inj(b.user, 'POST', '/gallery/restrictions', { businessId: a.business.id, reason: 'Not allowed' })).statusCode).toBe(403);
    const r = await inj(admin, 'POST', '/gallery/restrictions', { businessId: b.business.id, reason: 'Posted unrelated advertising clips' });
    expect(r.statusCode).toBe(201);
    expect((await inj(admin, 'POST', '/gallery/restrictions', { businessId: b.business.id, reason: 'Second time' })).json().error).toBe('already_restricted');
    const denied = await inj(b.user, 'POST', '/library', { businessId: b.business.id, kind: 'clip', title: 'Echo promo', url: 'https://www.youtube.com/watch?v=abcdefghijk' });
    expect(denied.json().error).toBe('gallery_restricted');
    expect((await inj(b.user, 'POST', '/library', { businessId: b.business.id, kind: 'photo', title: 'Office', url: 'https://img.example.com/o.jpg' })).statusCode).toBe(201);
    expect((await inj(admin, 'POST', `/gallery/restrictions/${r.json().id}/lift`, { reason: 'Talked with the owner, rules understood' })).statusCode).toBe(200);
    expect((await inj(b.user, 'POST', '/library', { businessId: b.business.id, kind: 'clip', title: 'Echo open house', url: 'https://www.youtube.com/watch?v=abcdefghijk' })).statusCode).toBe(201);
    const mod = (await inj(admin, 'GET', '/gallery/moderation')).json();
    expect(mod.log.map((l: any) => l.action)).toEqual(expect.arrayContaining(['take_down', 'restore', 'restrict', 'lift']));
    expect((await inj(b.user, 'GET', '/gallery/moderation')).statusCode).toBe(403);
  });
});
