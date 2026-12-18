// RR-143 (C21-0033): the office pins published posts to the top of the feed, three at most, with an optional last day in Central time.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M;
const n = Math.random().toString(36).slice(2, 8);
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/social' + url, headers: u.auth, payload: payload as any });
const day = (k: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + k * 864e5));
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, `Pin Writer ${n}`); b = await makeActiveMember(t, admin, `Pin Reader ${n}`); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('pinned announcements', () => {
  const ids: string[] = [];
  it('only the office pins; a pinned post leads the All view once and carries pinned; three at most; drafts cannot be pinned', async () => {
    for (const i of [1, 2, 3, 4]) ids.push((await inj(a.user, 'POST', '/posts', { kind: 'announcement', body: `Notice ${i} ${n}`, businessId: a.business.id })).json().id);
    const draft = (await inj(a.user, 'POST', '/posts', { kind: 'announcement', body: `Draft ${n}`, action: 'draft' })).json().id;
    expect((await inj(a.user, 'POST', `/posts/${ids[0]}/pin`, { pinned: true })).statusCode).toBe(403);
    expect((await inj(admin, 'POST', `/posts/${draft}/pin`, { pinned: true })).json().error).toBe('not_published');
    expect((await inj(admin, 'POST', `/posts/${ids[0]}/pin`, { pinned: true, until: day(-1) })).json().error).toBe('pin_until_past');
    expect((await inj(admin, 'POST', `/posts/${ids[0]}/pin`, { pinned: true, until: day(3) })).json()).toEqual({ ok: true });
    let f = (await inj(b.user, 'GET', '/feed?filter=all&limit=50')).json();
    expect(f.pinned.map((p: any) => p.id)).toEqual([ids[0]]);
    expect(f.pinned[0].pinned).toEqual({ at: expect.any(String), until: day(3) });
    expect(f.posts.map((p: any) => p.id)).not.toContain(ids[0]);
    expect(f.posts.find((p: any) => p.id === ids[1]).pinned).toBeNull();
    expect(f.canPin).toBe(false);
    expect((await inj(admin, 'GET', '/feed?filter=all&limit=5')).json().canPin).toBe(true);
    expect((await inj(b.user, 'GET', '/feed?filter=all&offset=5')).json().pinned).toEqual([]);
    expect((await inj(b.user, 'GET', `/feed?filter=all&q=${n}`)).json().pinned).toEqual([]);
    expect((await inj(b.user, 'GET', `/posts/${ids[0]}`)).json().post.pinned.until).toBe(day(3));
    for (const i of [1, 2]) expect((await inj(admin, 'POST', `/posts/${ids[i]}/pin`, { pinned: true })).json()).toEqual({ ok: true });
    expect((await inj(admin, 'POST', `/posts/${ids[3]}/pin`, { pinned: true })).json().error).toBe('pin_limit');
    f = (await inj(b.user, 'GET', '/feed?filter=all&limit=50')).json();
    expect(f.pinned.map((p: any) => p.id)).toEqual([ids[2], ids[1], ids[0]]);
    const log = (await t.db.system(s => s.query(`select action from audit_log where target_id = $1 order by id`, [ids[0]]))).rows.map(r => r.action);
    expect(log).toContain('post.pin');
  });

  it('unpin frees a place; an expired pin and a removed post no longer show or count', async () => {
    expect((await inj(admin, 'POST', `/posts/${ids[1]}/pin`, { pinned: false })).json()).toEqual({ ok: true });
    expect((await inj(admin, 'POST', `/posts/${ids[3]}/pin`, { pinned: true })).json()).toEqual({ ok: true });
    await t.db.system(s => s.query(`update posts set pin_until = (now() at time zone 'America/Chicago')::date - 1 where id = $1`, [ids[0]]));
    let f = (await inj(b.user, 'GET', '/feed?filter=all&limit=50')).json();
    expect(f.pinned.map((p: any) => p.id)).toEqual([ids[3], ids[2]]);
    expect(f.posts.find((p: any) => p.id === ids[0]).pinned).toBeNull();
    expect((await inj(admin, 'POST', `/posts/${ids[1]}/pin`, { pinned: true })).json()).toEqual({ ok: true });
    expect((await inj(a.user, 'DELETE', `/posts/${ids[2]}`, {})).statusCode).toBe(200);
    f = (await inj(b.user, 'GET', '/feed?filter=all&limit=50')).json();
    expect(f.pinned.map((p: any) => p.id)).toEqual([ids[1], ids[3]]);
    for (const id of ids) await inj(admin, 'POST', `/posts/${id}/pin`, { pinned: false });
    expect((await t.db.system(s => s.query(`select action from audit_log where target_id = $1 and action = 'post.unpin'`, [ids[1]]))).rows.length).toBeGreaterThan(0);
  });
});
