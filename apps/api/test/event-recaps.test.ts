// RR-210 (V30 0058 port): after an event ends, the host adds photos and videos from the business media library to a recap, with a caption
// and a confirmation that they have the rights. Members see the recap once the event is over; the host can withdraw an item and THE NET
// can remove one. Only ready assets of the hosting business with the same audience as the event can be added. No outside video links.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let viewer: M; let ev: string; let photo: string; let other: string; let priv: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const asset = async (biz: string, by: string, kind: string, vis: string) => (await sys(`insert into media_assets (uploaded_by, business_id, kind, mime_type, byte_size, storage_key, status, visibility, original_name)
  values ($1,$2,$3,$4,10,$5,'ready',$6,$7) returning id`, [by, biz, kind, kind === 'image' ? 'image/png' : 'video/mp4', `test/${n}/${Math.random()}`, vis, `recap-${n}.${kind === 'image' ? 'png' : 'mp4'}`])).rows[0].id;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeActiveMember(t, admin, `Recap Host ${n}`); viewer = await makeActiveMember(t, admin, `Recap Viewer ${n}`);
  const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'workshop', title: `Recap Workshop ${n}`, description: 'Hands on',
    startsAt: inDays(2), endsAt: inDays(2, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' });
  expect(r.statusCode, r.body).toBe(201); ev = r.json().id;
  expect((await go(host.user, 'POST', `/v1/events/${ev}/publish`)).statusCode).toBeLessThan(300);
  photo = await asset(host.business.id, host.user.id, 'image', 'members');
  other = await asset(viewer.business.id, viewer.user.id, 'image', 'members');
  priv = await asset(host.business.id, host.user.id, 'image', 'private');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Event recaps', () => {
  it('nothing can be added before the event ends', async () => {
    expect((await go(host.user, 'POST', `/v1/events/${ev}/media`, { assetId: photo, kind: 'photo', caption: 'Group photo', rightsConfirmed: true })).statusCode).toBe(404);
    expect((await go(viewer.user, 'GET', `/v1/events/${ev}/recap`)).statusCode).toBe(404);
  });

  it('after the event the host adds own ready photos with rights; others are refused', async () => {
    await sys(`update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id = $1`, [ev]);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/media`, { assetId: photo, kind: 'photo', caption: 'Group photo' })).statusCode).toBe(400);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/media`, { assetId: other, kind: 'photo', rightsConfirmed: true })).statusCode).toBe(400);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/media`, { assetId: priv, kind: 'photo', rightsConfirmed: true })).statusCode).toBe(400);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/media`, { assetId: photo, kind: 'video', rightsConfirmed: true })).statusCode).toBe(400);
    expect((await go(viewer.user, 'POST', `/v1/events/${ev}/media`, { assetId: other, kind: 'photo', rightsConfirmed: true })).statusCode).toBe(403);
    const a = await go(host.user, 'POST', `/v1/events/${ev}/media`, { assetId: photo, kind: 'photo', caption: 'Group photo', rightsConfirmed: true });
    expect(a.statusCode, a.body).toBe(201);
    const opts = (await go(host.user, 'GET', `/v1/events/${ev}/recap/options`)).json().assets.map((x: any) => x.id);
    expect(opts).toContain(photo); expect(opts).not.toContain(priv); expect(opts).not.toContain(other);
  });

  it('members see the recap; the host withdraws an item; recording links do not exist', async () => {
    const v = (await go(viewer.user, 'GET', `/v1/events/${ev}/recap`)).json();
    expect(v).toMatchObject({ canManage: false, assets: [{ id: photo, kind: 'photo', caption: 'Group photo', name: null }] });
    expect(v.recordings).toBeUndefined();
    expect((await go(host.user, 'POST', `/v1/events/${ev}/recap/recordings`, { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'x', rightsConfirmed: true, externalSharingAccepted: true })).statusCode).toBe(404);
    expect((await go(viewer.user, 'POST', `/v1/events/${ev}/recap/asset/${photo}/remove`, { reason: 'Not mine' })).statusCode).toBe(403);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/recap/asset/${photo}/remove`, { reason: 'Wrong photo' })).statusCode).toBe(200);
    expect((await go(viewer.user, 'GET', `/v1/events/${ev}/recap`)).json().assets).toEqual([]);
    expect((await go(host.user, 'GET', `/v1/events/${ev}/recap`)).json().assets[0]).toMatchObject({ id: photo, state: 'withdrawn', reason: 'Wrong photo' });
    const again = await go(host.user, 'POST', `/v1/events/${ev}/media`, { assetId: photo, kind: 'photo', caption: 'Right photo', rightsConfirmed: true });
    expect(again.statusCode).toBe(201);
  });

  it('THE NET removes an item for good; the host cannot put it back', async () => {
    const r = await go(admin, 'POST', `/v1/events/${ev}/recap/asset/${photo}/remove`, { reason: 'Shows a guest who asked to be left out', moderation: true });
    expect(r.statusCode, r.body).toBe(200);
    expect((await go(viewer.user, 'POST', `/v1/events/${ev}/recap/asset/${photo}/remove`, { reason: 'Trying moderation', moderation: true })).statusCode).toBe(403);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/media`, { assetId: photo, kind: 'photo', rightsConfirmed: true })).statusCode).toBe(409);
  });
});
