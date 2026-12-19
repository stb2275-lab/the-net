// RR-164 (E-03, E-04, E-14): Anyone can come needs The public site; a host can edit details after saving; moving a live members event to
// the public site sends it to THE NET for approval, and moving a waiting public event back to members puts it live at once.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let other: M;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const base = () => ({ organizerBusinessId: host.business.id, kind: 'workshop', title: `Edit Workshop ${n}`, startsAt: inDays(4), endsAt: inDays(4, 20), timeZone: 'America/Chicago', address: '1 Main St, Dallas, TX' });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); host = await makeActiveMember(t, admin, `Edit Host ${n}`); other = await makeActiveMember(t, admin, `Edit Other ${n}`); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Event details and who can see it', () => {
  it('Anyone can come needs The public site, on create and on edit', async () => {
    const bad = await go(host.user, 'POST', '/v1/events', { ...base(), guestEligibility: 'public', visibility: 'members' });
    expect(bad.statusCode).toBe(400); expect(bad.json().error).toBe('public_guests_need_public_site');
    const ok = await go(host.user, 'POST', '/v1/events', { ...base(), guestEligibility: 'members_and_guests' });
    expect(ok.statusCode).toBe(201);
    const e = ok.json().id;
    expect((await go(host.user, 'PATCH', `/v1/events/${e}`, { guestEligibility: 'public' })).json().error).toBe('public_guests_need_public_site');
    expect((await go(host.user, 'PATCH', `/v1/events/${e}`, { endsAt: inDays(3) })).json().error).toBe('end_before_start');
  });

  it('edits details; a live members event moved to the public site waits for approval, and back to members goes live', async () => {
    const e = (await go(host.user, 'POST', '/v1/events', base())).json().id;
    expect((await go(host.user, 'POST', `/v1/events/${e}/publish`)).json().status).toBe('published');
    const ed = await go(host.user, 'PATCH', `/v1/events/${e}`, { title: `Edited ${n}`, capacity: 20 });
    expect(ed.statusCode, ed.body).toBe(200); expect(ed.json().status).toBe('published');
    expect((await go(other.user, 'PATCH', `/v1/events/${e}`, { title: 'Hijack' })).statusCode).toBe(404);
    const pub = await go(host.user, 'PATCH', `/v1/events/${e}`, { visibility: 'public' });
    expect(pub.json().status).toBe('pending_approval');
    expect((await go(host.user, 'GET', `/v1/events/${e}`)).json().event).toMatchObject({ title: `Edited ${n}`, capacity: null, visibility: 'public', status: 'pending_approval' }); // RR-184: member events keep no seat limit
    const back = await go(host.user, 'PATCH', `/v1/events/${e}`, { visibility: 'members' });
    expect(back.json().status).toBe('published');
  });
});
