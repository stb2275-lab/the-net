// RR-78: an active member can open an invite-only collaboration room (openToJoin false). Before 0075 the insert failed
// because the creator could not read the room back before the host row existed. Others still cannot read it or join it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>; let b: Awaited<ReturnType<typeof makeActiveMember>>;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u.auth, payload: payload as any });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, 'Invite Room Host Co'); b = await makeActiveMember(t, admin, 'Invite Room Other Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Invite-only collaboration rooms', () => {
  it('a member opens one, is its host, and others cannot read or join it', async () => {
    const r = await inj(a.user, 'POST', '/rooms', { name: 'Invite only bid team', kind: 'project', businessId: a.business.id, openToJoin: false });
    expect(r.statusCode).toBe(201);
    const id = r.json().id;
    expect((await inj(a.user, 'GET', `/rooms/${id}`)).statusCode).toBe(200);
    expect((await inj(a.user, 'POST', `/rooms/${id}/posts`, { body: 'Kickoff Tuesday' })).statusCode).toBe(201);
    expect((await inj(b.user, 'GET', `/rooms/${id}`)).statusCode).toBe(404); // not visible to others
    expect((await inj(b.user, 'POST', `/rooms/${id}/join`, { businessId: b.business.id })).statusCode).not.toBe(200);
    const host = (await t.db.system(s => s.query(`select role from collab_room_members where room_id = $1 and user_id = $2`, [id, a.user.id]))).rows[0];
    expect(host.role).toBe('host');
  });
});
