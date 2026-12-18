// RR-138 (C21-0163 weekly business promotion; matching member app R-137). Members ask for a Monday week (Central time), once per week,
// and may withdraw until featured. The office makes one week per Monday, features up to 5 businesses that asked and are in good standing,
// publishes with at least one, unpublishes and removes, all audited. Home shows the published current week with a ready post per business.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let ms: M[] = []; let rep: User; let monday: string; let weekId: string;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const add = (d: string, k: number) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
const ask = (m: M, weekStart: string, note?: string) => go(m.user, 'POST', '/v1/promotions/requests', { businessId: m.business.id, weekStart, ...(note ? { note } : {}) });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  for (let i = 0; i < 8; i++) ms.push(await makeActiveMember(t, admin, `Promo ${i} ${n}`));
  await sys(`update businesses set services_text = 'Commercial roofing and repairs across North Texas.' where id = $1`, [ms[0]!.business.id]);
  await sys(`update businesses set services_text = null, summary = null where id = $1`, [ms[2]!.business.id]);
  rep = await register(t, 'Promo Rep');
  await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'sales_rep','active')`, [ms[0]!.business.id, rep.id]);
  monday = (await sys(`select to_char(date_trunc('week', (now() at time zone 'America/Chicago')::date), 'YYYY-MM-DD') d`)).rows[0].d;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Weekly business promotion', () => {
  it('members ask for this week or later, on a Monday, once per week; only the owner or a manager asks; only the business sees its requests', async () => {
    const [a, b] = ms as [M, M];
    expect((await ask(a, monday, 'Spring roofing special')).statusCode).toBe(201);
    expect((await ask(a, monday)).json().error).toBe('already_requested');
    expect((await ask(a, add(monday, -7))).json().error).toBe('week_past');
    expect((await ask(a, add(monday, 2))).json().error).toBe('week_start');
    expect((await ask(a, add(monday, 7), 'x'.repeat(201))).statusCode).toBe(400);
    expect((await go(rep, 'POST', '/v1/promotions/requests', { businessId: a.business.id, weekStart: add(monday, 7) })).statusCode).toBe(403);
    const mine = (await go(a.user, 'GET', `/v1/promotions/requests?businessId=${a.business.id}`)).json();
    expect(mine.canAsk).toBe(true); expect(mine.weeks[0]).toBe(monday); expect(mine.weeks).toHaveLength(12);
    expect(mine.requests).toEqual([expect.objectContaining({ weekStart: monday, weekEnd: add(monday, 6), note: 'Spring roofing special', status: 'requested' })]);
    expect((await go(rep, 'GET', `/v1/promotions/requests?businessId=${a.business.id}`)).json().canAsk).toBe(false);
    expect((await go(b.user, 'GET', `/v1/promotions/requests?businessId=${a.business.id}`)).statusCode).toBe(403);
    expect((await sys(`select count(*)::int n from promo_requests where business_id = $1`, [a.business.id])).rows[0].n).toBe(1);
  });

  it('a member withdraws and asks again; the office sees requests, members cannot use office routes', async () => {
    const [a] = ms as [M];
    const id = (await go(a.user, 'GET', `/v1/promotions/requests?businessId=${a.business.id}`)).json().requests[0].id;
    expect((await go(a.user, 'POST', `/v1/promotions/requests/${id}/withdraw`)).statusCode).toBe(200);
    expect((await go(a.user, 'POST', `/v1/promotions/requests/${id}/withdraw`)).json().error).toBe('not_withdrawable');
    expect((await ask(a, monday, 'Spring roofing special')).statusCode).toBe(201);
    for (const m of ms.slice(1, 7)) expect((await ask(m, monday)).statusCode).toBe(201);
    expect((await ask(ms[7]!, add(monday, 7))).statusCode).toBe(201);
    expect((await go(a.user, 'GET', '/v1/promotions/admin')).statusCode).toBe(403);
    expect((await go(a.user, 'POST', '/v1/promotions/admin/weeks', { weekStart: monday, theme: 'Mine' })).statusCode).toBe(403);
    const adm = (await go(admin, 'GET', '/v1/promotions/admin')).json();
    expect(adm.thisWeek).toBe(monday);
    expect(adm.unscheduled.filter((r: any) => r.business?.endsWith(n)).map((r: any) => r.weekStart).sort()).toEqual([...Array(7).fill(monday), add(monday, 7)]);
  });

  it('the office makes one week per Monday, features up to 5 who asked and are in standing, and publishes with at least one', async () => {
    const [a, , , , , , g, h] = ms as M[];
    expect((await go(admin, 'POST', '/v1/promotions/admin/weeks', { weekStart: add(monday, 1), theme: 'Tuesday' })).json().error).toBe('week_start');
    expect((await go(admin, 'POST', '/v1/promotions/admin/weeks', { weekStart: monday, theme: 'x'.repeat(81) })).statusCode).toBe(400);
    const w = await go(admin, 'POST', '/v1/promotions/admin/weeks', { weekStart: monday, theme: 'Building North Texas', note: 'Builders and trades this week.' });
    expect(w.statusCode).toBe(201); weekId = w.json().id;
    expect((await go(admin, 'POST', '/v1/promotions/admin/weeks', { weekStart: monday, theme: 'Again' })).json().error).toBe('week_exists');
    const base = `/v1/promotions/admin/weeks/${weekId}`;
    expect((await go(admin, 'POST', `${base}/publish`)).json().error).toBe('nothing_featured');
    expect((await go(admin, 'POST', `${base}/feature`, { businessId: h!.business.id })).json().error).toBe('not_requested');
    await sys(`update memberships set status = 'suspended', suspended_reason = 'Dues', updated_at = now() where business_id = $1`, [g!.business.id]);
    expect((await go(admin, 'POST', `${base}/feature`, { businessId: g!.business.id })).json().error).toBe('not_in_standing');
    for (const m of ms.slice(0, 5)) expect((await go(admin, 'POST', `${base}/feature`, { businessId: m.business.id })).statusCode).toBe(200);
    expect((await go(admin, 'POST', `${base}/feature`, { businessId: a!.business.id })).json().error).toBe('already_featured');
    expect((await go(admin, 'POST', `${base}/feature`, { businessId: ms[5]!.business.id })).json().error).toBe('week_full');
    const id = (await go(a!.user, 'GET', `/v1/promotions/requests?businessId=${a!.business.id}`)).json().requests[0];
    expect(id.status).toBe('featured');
    expect((await go(a!.user, 'POST', `/v1/promotions/requests/${id.id}/withdraw`)).json().error).toBe('not_withdrawable');
    expect((await go(ms[5]!.user, 'GET', '/v1/promotions/current')).json().week).toBeNull();
    expect((await go(admin, 'POST', `${base}/publish`)).statusCode).toBe(200);
  });

  it('Home shows the published week with a ready post per business still in standing; unpublish and remove work and everything is audited', async () => {
    const [a, b] = ms as [M, M];
    const c = (await go(ms[6]!.user, 'GET', '/v1/promotions/current')).json().week;
    expect(c).toMatchObject({ weekStart: monday, weekEnd: add(monday, 6), theme: 'Building North Texas', note: 'Builders and trades this week.' });
    expect(c.businesses.map((x: any) => x.name)).toEqual(ms.slice(0, 5).map(m => `Promo ${ms.indexOf(m)} ${n}`));
    expect(c.businesses[0].post).toMatch(new RegExp(`^This week THE NET is promoting Promo 0 ${n}: Commercial roofing and repairs across North Texas\\. https?://\\S+/m/\\S+$`));
    expect(c.businesses[1].post).toMatch(new RegExp(`^This week THE NET is promoting Promo 1 ${n}: Commercial roofing and repair\\. https?://\\S+/m/\\S+$`));
    expect(c.businesses[2].post).toMatch(new RegExp(`^This week THE NET is promoting Promo 2 ${n}\\. https?://\\S+/m/\\S+$`));
    await sys(`update memberships set status = 'suspended', suspended_reason = 'Dues', updated_at = now() where business_id = $1`, [b.business.id]);
    expect((await go(a.user, 'GET', '/v1/promotions/current')).json().week.businesses).toHaveLength(4);
    const base = `/v1/promotions/admin/weeks/${weekId}`;
    expect((await go(admin, 'POST', `${base}/unpublish`)).statusCode).toBe(200);
    expect((await go(a.user, 'GET', '/v1/promotions/current')).json().week).toBeNull();
    expect((await go(admin, 'POST', `${base}/remove`, { businessId: a.business.id })).statusCode).toBe(200);
    expect((await go(a.user, 'GET', `/v1/promotions/requests?businessId=${a.business.id}`)).json().requests[0].status).toBe('requested');
    expect((await go(admin, 'PUT', base, { theme: 'Builders week' })).statusCode).toBe(200);
    const acts = (await sys(`select action from audit_log where target_id = $1`, [weekId])).rows.map(r => r.action);
    expect(acts).toEqual(expect.arrayContaining(['promotion.week_created', 'promotion.featured', 'promotion.published', 'promotion.unpublished', 'promotion.removed', 'promotion.week_changed']));
  });
});
