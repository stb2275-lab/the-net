// RR-126 (S25-0569; matching member app R-128): dues grace period. The office sets 0 to 90 days after the paid-through date. During the
// grace period the membership stays in good standing (status grace, page listed); the roster, the member's own status and a CRM member
// record inside the member's own business show since when dues are past due and the last grace day. After it the membership lapses (expired). Complimentary memberships
// and memberships with a future paid-through date are left alone; a payment brings a grace membership back to active.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, ensurePlan, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let viewer: M; let today: string;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const day = (k: number) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const setPaid = (m: M, k: number) => sys('update memberships set paid_through = $2::date, status = \'active\', grace_until = null where business_id = $1', [m.business.id, day(k)]);
const status = async (m: M) => (await go(m.user, 'GET', `/v1/membership/status?businessId=${m.business.id}`)).json().membership;
const listed = async (m: M) => (await sys('select app.biz_listed($1) x', [m.business.id])).rows[0].x as boolean;
const grace = (g: number) => go(admin, 'POST', '/v1/admin/membership/settings', { graceDays: g });

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Grace Alpha ${n}`); b = await makeActiveMember(t, admin, `Grace Beta ${n}`); viewer = await makeActiveMember(t, admin, `Grace Viewer ${n}`);
  today = (await sys(`select to_char((now() at time zone 'America/Chicago')::date, 'YYYY-MM-DD') d`)).rows[0].d;
});
afterAll(async () => { await grace(0); await t.app.close(); await t.db.close(); });

describe('Dues grace period', () => {
  it('only the office sets it, from 0 to 90 days', async () => {
    expect((await go(a.user, 'POST', '/v1/admin/membership/settings', { graceDays: 10 })).statusCode).toBe(403);
    expect((await grace(91)).statusCode).toBe(400);
    expect((await grace(-1)).statusCode).toBe(400);
    expect((await go(admin, 'POST', '/v1/admin/membership/settings', {})).statusCode).toBe(400);
    expect((await grace(10)).statusCode).toBe(200);
    const r = (await go(admin, 'GET', `/v1/admin/membership?q=${encodeURIComponent('Grace Alpha ' + n)}`)).json();
    expect(r.graceDays).toBe(10);
  });

  it('keeps a member in good standing during the grace period and shows the dates', async () => {
    await grace(10); await setPaid(a, -3);
    const m = await status(a);
    expect(m.status).toBe('grace');
    expect(m.grace).toEqual({ pastDueSince: day(-2), lastDay: day(7) });
    expect(await listed(a)).toBe(true);
    const ro = (await go(admin, 'GET', `/v1/admin/membership?q=${encodeURIComponent('Grace Alpha ' + n)}`)).json().members[0];
    expect(ro.status).toBe('grace');
    expect(ro.duesStatus).toBe(`Grace period until ${day(7)}`);
    expect(ro.grace).toEqual({ pastDueSince: day(-2), lastDay: day(7) });
  });

  it('a CRM member record shows the grace dates only inside the member\'s own business; another business sees good standing only (RR-137)', async () => {
    const c = (await go(viewer.user, 'POST', `/v1/crm/${viewer.business.id}/contacts`, { firstName: 'Gia', lastName: 'Grace', email: `gia-${n}@example.org` })).json();
    const id = (c.contact?.id ?? c.id) as string;
    await sys('update crm_contacts set linked_user_id = $2, linked_business_id = $3 where id = $1', [id, a.user.id, a.business.id]);
    const r = (await go(viewer.user, 'GET', `/v1/crm/${viewer.business.id}/contacts/${id}/member-record`)).json();
    expect(r.membership).toBe('in_good_standing');
    expect(r.duesGrace).toEqual([]);
    const mate = await register(t, 'Grace Colleague');
    await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'manager','active')`, [a.business.id, mate.id]);
    const c2 = (await go(mate, 'POST', `/v1/crm/${a.business.id}/contacts`, { firstName: 'Own', lastName: 'Owner', email: `own-${n}@example.org` })).json();
    const id2 = (c2.contact?.id ?? c2.id) as string;
    await sys('update crm_contacts set linked_user_id = $2, linked_business_id = $3 where id = $1', [id2, a.user.id, a.business.id]);
    const r2 = (await go(mate, 'GET', `/v1/crm/${a.business.id}/contacts/${id2}/member-record`)).json();
    expect(r2.duesGrace).toEqual([{ business: `Grace Alpha ${n}`, pastDueSince: day(-2), lastDay: day(7) }]);
  });

  it('lapses the membership after the last grace day, and right after the paid-through date when the grace period is 0; a longer grace period set later brings it back', async () => {
    await grace(10); await setPaid(b, -11);
    expect((await status(b)).status).toBe('expired');
    expect(await listed(b)).toBe(false);
    await grace(0); await setPaid(b, -1);
    expect((await status(b)).status).toBe('expired');
    await grace(5);
    expect((await status(b)).status).toBe('grace');
    await grace(0);
    expect((await status(b)).status).toBe('expired');
    await setPaid(b, 0);
    expect((await status(b)).status).toBe('active');
  });

  it('shortening the grace period lapses members past the new last day; a payment brings a grace member back to active', async () => {
    await grace(10); await setPaid(a, -3);
    expect((await status(a)).status).toBe('grace');
    await grace(2);
    expect((await sys('select status from memberships where business_id = $1', [a.business.id])).rows[0].status).toBe('expired');
    await grace(10); await setPaid(a, -3);
    expect((await status(a)).status).toBe('grace');
    const plan = await ensurePlan(t, admin);
    expect((await go(admin, 'POST', `/v1/admin/memberships/${a.business.id}/manual-payment`, { planId: plan, paidThrough: day(30), reference: 'Check 2207' })).statusCode).toBe(200);
    const m = await status(a);
    expect(m.status).toBe('active'); expect(m.grace).toBeNull(); expect(m.graceUntil).toBeNull();
  });

  it('leaves complimentary memberships and memberships with no paid-through date alone', async () => {
    await grace(0);
    await sys(`update memberships set complimentary = true, paid_through = $2::date, status = 'active' where business_id = $1`, [b.business.id, day(-40)]);
    expect((await status(b)).status).toBe('active');
    await sys(`update memberships set complimentary = false, paid_through = null, status = 'active' where business_id = $1`, [b.business.id]);
    expect((await status(b)).status).toBe('active');
  });
});
