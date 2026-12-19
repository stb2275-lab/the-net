// RR-207 (V30 0060 port): a member business asks THE NET to help with a grand opening, ribbon cutting or anniversary. The office
// schedules it, reserves a coordinator and invites a member ambassador, who accepts or declines. The member can turn a scheduled request
// into a member event draft (no tickets or registrations) or cancel it. Stale revisions and overlapping coordinator times are refused.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let owner: M; let amb: M; let other: M; let id: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const at = (d: number, h: number) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const rev = async () => (await sys('select revision from launch_requests where id = $1', [id])).rows[0].revision;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  owner = await makeActiveMember(t, admin, `Launch Owner ${n}`); amb = await makeActiveMember(t, admin, `Launch Ambassador ${n}`); other = await makeActiveMember(t, admin, `Launch Other ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Business launch requests', () => {
  it('the owner submits once per client key; other members cannot submit or see it', async () => {
    const key = randomUUID();
    const body = { clientKey: key, businessId: owner.business.id, kind: 'ribbon_cutting', packageKey: 'ceremony', title: `Ribbon cutting ${n}`, address: '200 Elm St, Dallas, TX',
      details: 'New storefront', preferredStart: at(20, 17), preferredEnd: at(20, 19) };
    expect((await go(owner.user, 'POST', '/v1/events/launches', { ...body, preferredEnd: at(22, 19) })).statusCode).toBe(400);
    const a = await go(owner.user, 'POST', '/v1/events/launches', body); expect(a.statusCode, a.body).toBe(201); id = a.json().id;
    expect((await go(owner.user, 'POST', '/v1/events/launches', body)).json().id).toBe(id);
    expect((await go(other.user, 'POST', '/v1/events/launches', { ...body, clientKey: randomUUID() })).statusCode).toBe(403);
    expect((await go(other.user, 'GET', '/v1/events/launches')).json().requests.find((r: any) => r.id === id)).toBeUndefined();
    const mine = (await go(owner.user, 'GET', '/v1/events/launches')).json();
    expect(mine.requests.find((r: any) => r.id === id)).toMatchObject({ status: 'submitted', canManage: true });
    expect(mine.packages.map((p: any) => p.key)).toEqual(['ceremony', 'showcase', 'network_launch']);
  });

  it('only the office schedules; a stale revision is refused; the ambassador answers', async () => {
    const sched = { action: 'schedule', revision: await rev(), scheduledStart: at(21, 17), scheduledEnd: at(21, 18), ambassadorId: amb.user.id, note: 'Office will bring the ribbon' };
    expect((await go(owner.user, 'POST', `/v1/events/launches/${id}/action`, sched)).statusCode).toBe(403);
    expect((await go(admin, 'POST', `/v1/events/launches/${id}/action`, { ...sched, revision: 99 })).statusCode).toBe(409);
    const s = await go(admin, 'POST', `/v1/events/launches/${id}/action`, sched); expect(s.statusCode, s.body).toBe(200);
    expect((await go(other.user, 'POST', `/v1/events/launches/${id}/action`, { action: 'accept_assignment', revision: await rev() })).statusCode).toBe(404);
    const ok = await go(amb.user, 'POST', `/v1/events/launches/${id}/action`, { action: 'accept_assignment', revision: await rev() }); expect(ok.statusCode, ok.body).toBe(200);
    const row = (await sys('select status, ambassador_response, coordinator_id from launch_requests where id = $1', [id])).rows[0];
    expect(row).toMatchObject({ status: 'scheduled', ambassador_response: 'accepted', coordinator_id: admin.id });
    expect((await sys(`select count(*)::int c from notifications where user_id = $1 and title = 'Your launch has been scheduled'`, [owner.user.id])).rows[0].c).toBe(1);
  });

  it('the coordinator cannot be double-booked', async () => {
    const r2 = await go(owner.user, 'POST', '/v1/events/launches', { clientKey: randomUUID(), businessId: owner.business.id, kind: 'anniversary', packageKey: 'showcase', title: `Anniversary ${n}`,
      address: '200 Elm St, Dallas, TX', preferredStart: at(21, 17), preferredEnd: at(21, 18) });
    expect(r2.statusCode).toBe(201);
    const x = await go(admin, 'POST', `/v1/events/launches/${r2.json().id}/action`, { action: 'schedule', revision: 0, scheduledStart: at(21, 17), scheduledEnd: at(21, 19) });
    expect(x.statusCode).toBe(409); expect(x.json().code ?? x.json().error).toMatch(/launch_calendar_conflict|Conflict/);
  });

  it('the owner makes a member event draft with no tickets, once', async () => {
    const e = await go(owner.user, 'POST', `/v1/events/launches/${id}/action`, { action: 'create_event', revision: await rev() }); expect(e.statusCode, e.body).toBe(200);
    const ev = e.json().eventId; expect(ev).toBeTruthy();
    const row = (await sys('select kind, status, organizer_business_id, network_event from events where id = $1', [ev])).rows[0];
    expect(row).toMatchObject({ kind: 'ribbon_cutting', status: 'draft', organizer_business_id: owner.business.id, network_event: false });
    expect((await sys('select count(*)::int c from ticket_types where event_id = $1', [ev])).rows[0].c).toBe(0);
    expect((await go(owner.user, 'POST', `/v1/events/launches/${id}/action`, { action: 'create_event', revision: await rev() })).json().eventId).toBe(ev);
    const moved = await go(admin, 'POST', `/v1/events/launches/${id}/action`, { action: 'schedule', revision: await rev(), scheduledStart: at(22, 17), scheduledEnd: at(22, 18) });
    expect(moved.statusCode).toBe(409);
  });

  it('the owner cancels with a reason; the ambassador is told', async () => {
    const c = await go(owner.user, 'POST', `/v1/events/launches/${id}/action`, { action: 'cancel', revision: await rev(), note: 'Opening moved to spring' });
    expect(c.statusCode, c.body).toBe(200);
    expect((await sys(`select count(*)::int c from notifications where user_id = $1 and title = 'Launch assignment canceled'`, [amb.user.id])).rows[0].c).toBe(1);
  });
});
