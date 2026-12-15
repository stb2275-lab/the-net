import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u ? u.auth : {}, payload: payload as any });

beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, 'Delta Clips'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('latest member clips on the public site', () => {
  it('shows a clip only after the business approves it and chooses to show it publicly', async () => {
    const clip = (await inj(admin, 'POST', '/library', { businessId: a.business.id, kind: 'clip', title: 'Delta Clips in 45 seconds', url: 'https://video.example.com/delta' })).json().id;
    const photo = (await inj(a.user, 'POST', '/library', { businessId: a.business.id, kind: 'photo', title: 'Team photo', url: 'https://img.example.com/team.jpg' })).json().id;
    expect((await inj(a.user, 'POST', `/library/${clip}/public`, { show: true })).json().error).toBe('clip_not_approved');
    await inj(a.user, 'POST', `/library/${clip}/approve`, { approve: true });
    expect((await inj(null, 'GET', '/clips')).json().clips.some((c: any) => c.id === clip)).toBe(false);
    expect((await inj(a.user, 'POST', `/library/${clip}/public`, { show: true })).statusCode).toBe(200);
    expect((await inj(a.user, 'POST', `/library/${photo}/public`, { show: true })).json().error).toBe('clip_not_approved');
    const pub = (await inj(null, 'GET', '/clips')).json().clips;
    expect(pub.find((c: any) => c.id === clip)).toMatchObject({ title: 'Delta Clips in 45 seconds', business: { name: 'Delta Clips' } });
    await inj(a.user, 'POST', `/library/${clip}/public`, { show: false });
    expect((await inj(null, 'GET', '/clips')).json().clips.some((c: any) => c.id === clip)).toBe(false);
  });
});
