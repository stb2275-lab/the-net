// RR-219 (C21-0042 local networking channels): members open a local room for one city. A local room needs a city, members whose
// business is in that city see it first marked nearMe, and ?city lists only that city's local rooms.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>; let b: Awaited<ReturnType<typeof makeActiveMember>>;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u.auth, payload: payload as any });
const town = 'Localton' + Date.now().toString(36);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Local Room Host Co'); b = await makeActiveMember(t, admin, 'Local Room Neighbor Co');
  await t.db.system(s => s.query('update businesses set city = $1 where id = any($2)', [town, [a.business.id, b.business.id]]));
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Local rooms', () => {
  it('a local room needs a city', async () => {
    const r = await inj(a.user, 'POST', '/rooms', { name: 'No city room', kind: 'local', businessId: a.business.id });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('city_required');
  });
  it('members in the same city see it first, marked as their city, and can join', async () => {
    const id = (await inj(a.user, 'POST', '/rooms', { name: `${town} business owners`, kind: 'local', city: town, businessId: a.business.id })).json().id;
    const list = (await inj(b.user, 'GET', '/rooms')).json();
    expect(list.myCities).toContain(town);
    const seen = list.rooms.find((r: any) => r.id === id);
    expect(seen).toMatchObject({ kind: 'local', city: town, nearMe: true, joined: false, openToJoin: true });
    const firstUnjoined = list.rooms.find((r: any) => !r.joined);
    expect(firstUnjoined.nearMe).toBe(true);
    expect((await inj(b.user, 'POST', `/rooms/${id}/join`, { businessId: b.business.id })).statusCode).toBe(200);
  });
  it('?city lists only that city\'s local rooms', async () => {
    await inj(a.user, 'POST', '/rooms', { name: 'Other town owners', kind: 'local', city: 'Elsewhere' + town, businessId: a.business.id });
    const rows = (await inj(b.user, 'GET', `/rooms?city=${town.toUpperCase()}`)).json().rooms;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r: any) => r.kind === 'local' && r.city.toLowerCase() === town.toLowerCase())).toBe(true);
  });
  it('a project room ignores a city', async () => {
    const id = (await inj(a.user, 'POST', '/rooms', { name: 'Project with stray city', kind: 'project', city: town, businessId: a.business.id })).json().id;
    const row = (await t.db.system(s => s.query('select city from collab_rooms where id = $1', [id]))).rows[0];
    expect(row.city).toBeNull();
  });
});
