// RR-225 (S25-0847): a canceled membership ends as canceled the day after its paid-through date, with no grace period, while unpaid dues
// still get the grace period. Resuming before the end keeps it going.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { applyDuesGrace } from '../src/routes/v1/membership-program.js';

let t: TestApp; let admin: User;
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const go = (u: User, url: string, payload: unknown) => t.app.inject({ method: 'POST', url, headers: u.auth, payload: payload as any });
let graceBefore: number | null = null;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  graceBefore = (await q(`select grace_days from membership_settings limit 1`))[0]?.grace_days ?? null;
  await q(`update membership_settings set grace_days = 14`);
});
afterAll(async () => { if (graceBefore != null) await q('update membership_settings set grace_days = $1', [graceBefore]); await t.app.close(); await t.db.close(); });

describe('membership cancellation journey', () => {
  it('cancel, resume, cancel: the membership stays active through the paid period, then ends as canceled', async () => {
    const m = await makeActiveMember(t, admin, 'Cancel Journey Signs');
    await q(`update memberships set paid_through = current_date + 5, current_period_end = now() + interval '6 days' where business_id = $1`, [m.business.id]);
    const c = await go(m.user, '/v1/membership/cancel', { businessId: m.business.id, reason: 'Retiring' });
    expect(c.statusCode, c.body).toBe(200); expect(c.json().status).toBe('active');
    expect((await go(m.user, '/v1/membership/resume', { businessId: m.business.id })).statusCode).toBe(200);
    expect((await q('select cancel_at_period_end c from memberships where business_id = $1', [m.business.id]))[0].c).toBe(false);
    expect((await go(m.user, '/v1/membership/cancel', { businessId: m.business.id })).statusCode).toBe(200);
    await t.db.system(s => applyDuesGrace(s));
    expect((await q('select status from memberships where business_id = $1', [m.business.id]))[0].status).toBe('active');
    await q(`update memberships set paid_through = current_date - 1 where business_id = $1`, [m.business.id]);
    await t.db.system(s => applyDuesGrace(s));
    expect((await q('select status, grace_until from memberships where business_id = $1', [m.business.id]))[0]).toEqual({ status: 'canceled', grace_until: null });
    expect((await go(m.user, '/v1/membership/resume', { businessId: m.business.id })).json().error).toBe('nothing_to_resume');
  });
  it('unpaid dues without a cancellation still get the grace period', async () => {
    const m = await makeActiveMember(t, admin, 'Grace Still Plumbing');
    await q(`update memberships set paid_through = current_date - 1 where business_id = $1`, [m.business.id]);
    await t.db.system(s => applyDuesGrace(s));
    const row = (await q('select status, grace_until from memberships where business_id = $1', [m.business.id]))[0];
    expect(row.status).toBe('grace'); expect(row.grace_until).not.toBeNull();
  });
});
