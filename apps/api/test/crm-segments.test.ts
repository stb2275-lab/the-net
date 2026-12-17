// RR-77 (S25-0430): a business saves a contact search as a named segment, sees how many contacts it holds,
// opens the contact list through it, and deletes it. Other businesses cannot see or use it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>; let other: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Segment Co'); other = await makeActiveMember(t, admin, 'Other Segment Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Saved contact segments', () => {
  it('saves a filter, counts and lists its contacts, and deletes it', async () => {
    const base = `/v1/crm/${m.business.id}`; const h = m.user.auth;
    const add = (payload: object) => t.app.inject({ method: 'POST', url: `${base}/contacts`, headers: h, payload });
    expect((await add({ firstName: 'Ava', lastName: 'Vip', tags: ['vip'], source: 'event' })).statusCode).toBe(201);
    expect((await add({ firstName: 'Ben', lastName: 'Vip', tags: ['vip'], source: 'referral' })).statusCode).toBe(201);
    expect((await add({ firstName: 'Cal', lastName: 'Plain', tags: [], source: 'event' })).statusCode).toBe(201);

    expect((await t.app.inject({ method: 'POST', url: `${base}/segments`, headers: h, payload: { name: 'Nothing', filter: {} } })).json().error).toBe('segment_empty');
    const r = await t.app.inject({ method: 'POST', url: `${base}/segments`, headers: h, payload: { name: 'VIP from events', filter: { tag: 'vip', source: 'event' } } });
    expect(r.statusCode).toBe(201); const seg = r.json().segment;
    expect(seg.filter).toEqual({ tag: 'vip', source: 'event' });
    expect((await t.app.inject({ method: 'POST', url: `${base}/segments`, headers: h, payload: { name: 'vip FROM events', filter: { tag: 'vip' } } })).json().error).toBe('segment_name_taken');
    const vip = (await t.app.inject({ method: 'POST', url: `${base}/segments`, headers: h, payload: { name: 'All VIP', filter: { tag: 'vip' } } })).json().segment;

    const list = (await t.app.inject({ method: 'GET', url: `${base}/segments`, headers: h })).json().segments;
    expect(list.map((s: any) => [s.name, s.contactCount])).toEqual([['All VIP', 2], ['VIP from events', 1]]);

    const c1 = (await t.app.inject({ method: 'GET', url: `${base}/contacts?segmentId=${seg.id}`, headers: h })).json().contacts;
    expect(c1.map((c: any) => c.firstName)).toEqual(['Ava']);
    const c2 = (await t.app.inject({ method: 'GET', url: `${base}/contacts?segmentId=${vip.id}`, headers: h })).json().contacts;
    expect(c2.map((c: any) => c.firstName).sort()).toEqual(['Ava', 'Ben']);
    // A search typed on top of a segment narrows it further.
    expect((await t.app.inject({ method: 'GET', url: `${base}/contacts?segmentId=${vip.id}&q=Ben`, headers: h })).json().contacts.map((c: any) => c.firstName)).toEqual(['Ben']);

    // Another business cannot read the segments or use the id against its own contacts.
    expect((await t.app.inject({ method: 'GET', url: `${base}/segments`, headers: other.user.auth })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: `/v1/crm/${other.business.id}/contacts?segmentId=${seg.id}`, headers: other.user.auth })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'DELETE', url: `/v1/crm/${other.business.id}/segments/${seg.id}`, headers: other.user.auth })).statusCode).toBe(404);

    expect((await t.app.inject({ method: 'DELETE', url: `${base}/segments/${seg.id}`, headers: h })).json()).toEqual({ ok: true });
    expect((await t.app.inject({ method: 'GET', url: `${base}/segments`, headers: h })).json().segments.map((s: any) => s.name)).toEqual(['All VIP']);
    expect((await t.app.inject({ method: 'GET', url: `${base}/contacts?segmentId=${seg.id}`, headers: h })).statusCode).toBe(404);
  });
});
