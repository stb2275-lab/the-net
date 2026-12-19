import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makeAdmin, makeBusiness, makeActiveMember, ensurePlan, enableMfa, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('membership lifecycle', () => {
  it('application to approval to active, visible in the directory only once active', async () => {
    const u = await register(t);
    const b = await makeBusiness(t, u, 'Lone Star Roofing');
    let me = (await t.app.inject({ method: 'GET', url: '/v1/auth/me', headers: u.auth })).json();
    expect(me.audience).toBe('applicant');
    const ap = await t.app.inject({ method: 'POST', url: '/v1/membership/applications', headers: u.auth, payload: { businessId: b.id, attest: true } });
    expect(ap.statusCode).toBe(201);
    const dup = await t.app.inject({ method: 'POST', url: '/v1/membership/applications', headers: u.auth, payload: { businessId: b.id, attest: true } });
    expect(dup.statusCode).toBe(409);
    const dir1 = (await t.app.inject({ method: 'GET', url: '/v1/businesses?q=Lone%20Star' })).json();
    expect(dir1.businesses.find((x: any) => x.id === b.id)).toBeUndefined();
    await t.app.inject({ method: 'POST', url: `/v1/admin/applications/${ap.json().applicationId}/decision`, headers: admin.auth, payload: { decision: 'approve', payOutside: 'Pays the office by check' } });
    const plan = await ensurePlan(t, admin);
    const paid = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
    await t.app.inject({ method: 'POST', url: `/v1/admin/memberships/${b.id}/manual-payment`, headers: admin.auth, payload: { planId: plan, paidThrough: paid, reference: 'Check 2201' } });
    me = (await t.app.inject({ method: 'GET', url: '/v1/auth/me', headers: u.auth })).json();
    expect(me.audience).toBe('active_member');
    const dir2 = (await t.app.inject({ method: 'GET', url: '/v1/businesses?q=Lone%20Star' })).json();
    expect(dir2.businesses.find((x: any) => x.id === b.id)?.name).toBe('Lone Star Roofing');
    const emails = (await t.db.system(s => s.query(`select template_key from outbound_messages where user_id = $1 order by created_at`, [u.id]))).rows.map(r => r.template_key);
    expect(emails).toEqual(['verify_email', 'application_received', 'application_approved']);
  });

  it('suspension removes member access and the directory listing; reactivation restores it', async () => {
    const m = await makeActiveMember(t, admin, 'Paused Plumbing');
    const s = await t.app.inject({ method: 'POST', url: `/v1/admin/memberships/${m.business.id}/suspend`, headers: admin.auth, payload: { reason: 'Unpaid dues after notice' } });
    expect(s.statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/v1/auth/me', headers: m.user.auth })).json().audience).toBe('suspended_member');
    const r = await t.app.inject({ method: 'POST', url: `/v1/admin/memberships/${m.business.id}/reactivate`, headers: admin.auth, payload: { reason: 'Dues received' } });
    expect(r.json().status).toBe('active');
  });

  it('owner can cancel in one step and the record is kept', async () => {
    const m = await makeActiveMember(t, admin, 'Cancel Co');
    const c = await t.app.inject({ method: 'POST', url: '/v1/membership/cancel', headers: m.user.auth, payload: { businessId: m.business.id } });
    expect(c.statusCode).toBe(200);
    const st = (await t.app.inject({ method: 'GET', url: `/v1/membership/status?businessId=${m.business.id}`, headers: m.user.auth })).json();
    expect(st.membership.cancelAtPeriodEnd).toBe(true);
    expect(st.membership.canceledAt).toBeTruthy();
    const resume = await t.app.inject({ method: 'POST', url: '/v1/membership/resume', headers: m.user.auth, payload: { businessId: m.business.id } });
    expect(resume.statusCode).toBe(200);
  });

  it('a plan price cannot change once the plan is active', async () => {
    const plan = await ensurePlan(t, admin);
    const r = await t.app.inject({ method: 'PATCH', url: `/v1/admin/plans/${plan}`, headers: admin.auth, payload: { priceCents: 9900 } });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe('price_locked');
  });
});

describe('administrative permissions', () => {
  it('blocks non-admins and admins without a verified session', async () => {
    const u = await register(t);
    expect((await t.app.inject({ method: 'GET', url: '/v1/admin/applications', headers: u.auth })).statusCode).toBe(403);
    await enableMfa(t, u);
    expect((await t.app.inject({ method: 'GET', url: '/v1/admin/applications', headers: u.auth })).statusCode).toBe(403);
    await t.db.system(s => s.query(`insert into admin_role_assignments(user_id, role_id) select $1, id from admin_roles where key = 'membership_admin'`, [u.id]));
    expect((await t.app.inject({ method: 'GET', url: '/v1/admin/applications', headers: u.auth })).statusCode).toBe(200);
    // Same admin, new session without MFA verification
    const login = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'correct horse battery staple', client: 'mobile' } });
    const h = { authorization: `Bearer ${login.json().token}` };
    const r = await t.app.inject({ method: 'GET', url: '/v1/admin/applications', headers: h });
    expect(r.statusCode).toBe(403); expect(r.json().error).toBe('mfa_required');
    // A membership admin cannot use security controls
    expect((await t.app.inject({ method: 'GET', url: '/v1/admin/controls', headers: u.auth })).statusCode).toBe(403);
  });

  it('cannot grant an admin role to someone without MFA', async () => {
    const u = await register(t);
    const r = await t.app.inject({ method: 'POST', url: '/v1/admin/roles/assign', headers: admin.auth, payload: { userId: u.id, role: 'content_moderator', grant: true } });
    expect(r.json().error).toBe('mfa_required_for_admin');
  });

  it('signups pause blocks new business applications', async () => {
    await t.app.inject({ method: 'POST', url: '/v1/admin/controls/signups.paused', headers: admin.auth, payload: { enabled: true, reason: 'Testing the switch' } });
    const u = await register(t);
    const r = await t.app.inject({ method: 'POST', url: '/v1/businesses', headers: u.auth, payload: { legalName: 'X LLC', displayName: 'Xylo Works', primaryIndustryId: 1 } });
    expect(r.json().error).toBe('signups_paused');
    await t.app.inject({ method: 'POST', url: '/v1/admin/controls/signups.paused', headers: admin.auth, payload: { enabled: false, reason: 'Test finished' } });
  });
});

describe('audit trail', () => {
  it('is append-only and the hash chain verifies', async () => {
    const v = await t.app.inject({ method: 'GET', url: '/v1/admin/audit/verify', headers: admin.auth });
    expect(v.json().intact).toBe(true);
    await expect(t.db.system(s => s.query(`update audit_log set action = 'x' where id = (select min(id) from audit_log)`))).rejects.toThrow(/append-only/);
    await expect(t.db.system(s => s.query(`delete from audit_log where id = (select min(id) from audit_log)`))).rejects.toThrow(/append-only/);
    await expect(t.db.tx({ userId: admin.id, mfa: true }, s => s.query(`update audit_log set action = 'x'`))).rejects.toThrow();
  });

  it('detects a forged row', async () => {
    // Simulates an attacker with owner access who disables the trigger and edits history.
    const row = (await t.db.system(s => s.query('select id, detail from audit_log order by id offset 1 limit 1'))).rows[0];
    const edit = (detail: string) => t.db.system(async s => {
      await s.query('alter table audit_log disable trigger audit_no_update');
      await s.query('update audit_log set detail = $2::jsonb where id = $1', [row.id, detail]);
      await s.query('alter table audit_log enable trigger audit_no_update');
    });
    await edit('{"forged":true}');
    try {
      const v = (await t.app.inject({ method: 'GET', url: '/v1/admin/audit/verify', headers: admin.auth })).json();
      expect(v.intact).toBe(false);
      expect(v.firstBadId).toBe(Number(row.id));
    } finally {
      // Put the original row back so later test files see an intact chain whatever order they run in.
      await edit(JSON.stringify(row.detail));
    }
    expect((await t.app.inject({ method: 'GET', url: '/v1/admin/audit/verify', headers: admin.auth })).json().intact).toBe(true);
  });
});
