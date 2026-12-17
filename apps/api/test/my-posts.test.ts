// RR-70: My posts lists a member's own posts by status; an edit that sends only the text keeps the post's media and member mentions;
// a removed post leaves the list and the feed.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>; let b: Awaited<ReturnType<typeof makeActiveMember>>;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/social' + url, headers: u.auth, payload: payload as any });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, 'My Posts Author Co'); b = await makeActiveMember(t, admin, 'My Posts Other Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('My posts', () => {
  it('lists own posts by status, keeps mentions and media on a text-only edit, and removes a post', async () => {
    const asset = (await t.db.system(s => s.query(`insert into media_assets(uploaded_by, kind, mime_type, byte_size, storage_key, status, visibility) values ($1,'image','image/png',10,$2,'ready','members') returning id`, [a.user.id, 'test/' + a.user.id + '.png']))).rows[0].id;
    const pub = (await inj(a.user, 'POST', '/posts', { kind: 'text', body: 'Thanks to our partner for the job', mentionUserIds: [b.user.id], mediaAssetIds: [asset] })).json().id;
    const draft = (await inj(a.user, 'POST', '/posts', { kind: 'text', body: 'Draft about next week', action: 'draft' })).json().id;
    await inj(b.user, 'POST', '/posts', { kind: 'text', body: 'Someone else post' });
    const all = (await inj(a.user, 'GET', '/posts/mine')).json().posts;
    expect(all.map((p: any) => p.id).sort()).toEqual([pub, draft].sort());
    expect(all.every((p: any) => p.canEdit)).toBe(true);
    expect((await inj(a.user, 'GET', '/posts/mine?status=draft')).json().posts.map((p: any) => p.id)).toEqual([draft]);
    expect((await inj(a.user, 'PUT', `/posts/${pub}`, { body: 'Thanks to our partner for the roofing job', visibility: 'members' })).json()).toMatchObject({ ok: true, status: 'published' });
    const after = (await inj(a.user, 'GET', `/posts/${pub}`)).json().post;
    expect(after.body).toBe('Thanks to our partner for the roofing job'); expect(after.editedAt).not.toBeNull();
    expect(after.mediaAssetIds).toEqual([asset]);
    expect((await t.db.system(s => s.query('select user_id from post_mentions where post_id = $1 and user_id is not null', [pub]))).rows.map(r => r.user_id)).toEqual([b.user.id]);
    expect((await inj(a.user, 'PUT', `/posts/${pub}`, { body: 'No photo now', visibility: 'members', mediaAssetIds: [] })).statusCode).toBe(200);
    expect((await inj(a.user, 'GET', `/posts/${pub}`)).json().post.mediaAssetIds).toEqual([]);
    expect((await inj(b.user, 'PUT', `/posts/${pub}`, { body: 'Not mine', visibility: 'members' })).statusCode).toBe(404);
    expect((await inj(b.user, 'DELETE', `/posts/${pub}`)).statusCode).toBe(404);
    expect((await inj(a.user, 'DELETE', `/posts/${pub}`)).statusCode).toBe(200);
    expect((await inj(a.user, 'GET', '/posts/mine')).json().posts.map((p: any) => p.id)).toEqual([draft]);
    expect((await inj(b.user, 'GET', `/posts/${pub}`)).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: '/v1/social/posts/mine' })).statusCode).toBe(401);
  });

  it('saved exchange posts and discussions link to the item on the right tab', async () => {
    const net = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
    const ex = await net(a.user, 'POST', '/network/exchange', { businessId: a.business.id, kind: 'barter', title: 'Trade signs for printing', details: 'Signs for a print run', offering: 'Yard signs', seeking: 'Printing' });
    expect(ex.statusCode).toBe(201);
    const d = await net(a.user, 'POST', '/network/discussions', { category: 'general', title: 'Who does payroll', body: 'Looking for a payroll firm' });
    expect(d.statusCode).toBe(201);
    await net(b.user, 'POST', '/ecosystem/saved', { kind: 'exchange', refId: ex.json().id });
    await net(b.user, 'POST', '/ecosystem/saved', { kind: 'discussion', refId: d.json().id });
    const items = (await net(b.user, 'GET', '/ecosystem/saved')).json().items;
    const href = (k: string) => items.find((i: any) => i.kind === k).href;
    expect(href('exchange')).toBe(`/portal/network?tab=barter&id=${ex.json().id}`);
    expect(href('discussion')).toBe(`/portal/network?tab=discussions&id=${d.json().id}`);
  });
});
