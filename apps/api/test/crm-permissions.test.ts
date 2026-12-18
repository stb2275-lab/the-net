// RR-118 (PROMPT 18 S25-0598): central management of CRM permissions. The console shows what each CRM role can do, every business team
// with each person's role, and break-glass access grants. A membership administrator changes a role or removes a person with a written
// reason kept in the audit log, never the owner; a security administrator ends another administrator's access grant early, and nothing
// else about a grant can change. Members and administrators without the permissions are refused.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let membership: User; let support: User; let security: User; let moderator: User; let a: M; let rep: User; let helper: User;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); membership = await makeAdmin(t, 'membership_admin'); support = await makeAdmin(t, 'support_agent');
  security = await makeAdmin(t, 'security_admin'); moderator = await makeAdmin(t, 'content_moderator');
  a = await makeActiveMember(t, admin, `Perm Alpha ${n}`);
  rep = await register(t, `Rep Person ${n}`); helper = await register(t, `Helper Person ${n}`);
  await sys(`insert into business_members(business_id, user_id, role) values ($1, $2, 'sales_rep'), ($1, $3, 'assistant')`, [a.business.id, rep.id, helper.id]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('CRM permissions console', () => {
  it('shows the role table and every team with roles to members.read, and refuses others', async () => {
    const r = await go(support, 'GET', `/v1/admin/crm-permissions?q=${encodeURIComponent(`Perm Alpha ${n}`)}`);
    expect(r.statusCode).toBe(200);
    const d = r.json();
    expect(d.roles.map((x: any) => x.role)).toEqual(['owner', 'manager', 'sales_rep', 'assistant', 'finance']);
    expect(d.roles.find((x: any) => x.role === 'sales_rep')).toMatchObject({ read: 'Records assigned to them or to no one', write: 'Records assigned to them or to no one' });
    expect(d.teams).toHaveLength(1);
    expect(d.teams[0].people.map((p: any) => [p.name, p.role])).toEqual([[`Perm Alpha ${n} Owner`, 'owner'], [`Rep Person ${n}`, 'sales_rep'], [`Helper Person ${n}`, 'assistant']]);
    expect(d).toMatchObject({ canSeeTeams: true, canChange: false, canRevokeGrants: false });
    expect(d.counts.owner).toBeGreaterThan(0);
    expect((await go(moderator, 'GET', '/v1/admin/crm-permissions')).statusCode).toBe(403);
    expect((await go(a.user, 'GET', '/v1/admin/crm-permissions')).statusCode).toBe(403);
    const sec = (await go(security, 'GET', '/v1/admin/crm-permissions')).json();
    expect(sec).toMatchObject({ canSeeTeams: false, teams: [], canRevokeGrants: true });
  });

  it('changes a role or removes a person with a reason kept in the audit log, never the owner, members.approve only', async () => {
    const post = (u: User, body: any) => go(u, 'POST', '/v1/admin/crm-permissions/members', { businessId: a.business.id, reason: 'Owner asked the office by phone on Tuesday', ...body });
    expect((await post(support, { userId: rep.id, role: 'manager' })).statusCode).toBe(403);
    expect((await post(membership, { userId: rep.id, role: 'manager', reason: 'short' })).statusCode).toBe(400);
    const own = await post(membership, { userId: a.user.id, role: 'manager' }); expect(own.statusCode).toBe(400); expect(own.json().error).toBe('owner_not_changed');
    expect((await post(membership, { userId: a.user.id, role: 'remove' })).json().error).toBe('owner_not_changed');
    expect((await post(membership, { userId: rep.id, role: 'sales_rep' })).json().error).toBe('nothing_to_change');
    expect((await post(membership, { userId: rep.id, role: 'manager' })).json()).toEqual({ ok: true, from: 'sales_rep', to: 'manager' });
    expect((await sys('select role from business_members where business_id = $1 and user_id = $2', [a.business.id, rep.id])).rows[0].role).toBe('manager');
    expect((await post(membership, { userId: helper.id, role: 'remove' })).json()).toEqual({ ok: true, from: 'assistant', to: 'remove' });
    expect((await sys('select status from business_members where business_id = $1 and user_id = $2', [a.business.id, helper.id])).rows[0].status).toBe('removed');
    expect((await post(membership, { userId: helper.id, role: 'manager' })).statusCode).toBe(404);
    const log = (await sys(`select action, detail from audit_log where business_id = $1 and action in ('admin.crm_role_changed', 'admin.crm_access_removed') order by id`, [a.business.id])).rows;
    expect(log).toEqual([{ action: 'admin.crm_role_changed', detail: { from: 'sales_rep', to: 'manager', reason: 'Owner asked the office by phone on Tuesday' } },
      { action: 'admin.crm_access_removed', detail: { from: 'assistant', to: 'remove', reason: 'Owner asked the office by phone on Tuesday' } }]);
    const team = (await go(membership, 'GET', `/v1/admin/crm-permissions?q=${encodeURIComponent(`Perm Alpha ${n}`)}`)).json().teams[0].people.map((p: any) => p.role);
    expect(team).toEqual(['owner', 'manager']);
  });

  it('lets a security administrator end another administrator\'s access grant early, once', async () => {
    const g = (await go(support, 'POST', '/v1/admin/access-grants', { businessId: a.business.id, reason: 'Member asked support to fix a CRM import problem', hours: 2 })).json();
    const list = (await go(security, 'GET', '/v1/admin/crm-permissions')).json().grants;
    expect(list.find((x: any) => x.id === g.id)).toMatchObject({ business: `Perm Alpha ${n}`, reason: 'Member asked support to fix a CRM import problem', active: true, revokedAt: null });
    expect((await go(support, 'POST', `/v1/admin/crm-permissions/grants/${g.id}/revoke`, { reason: 'Import fixed, access no longer needed' })).statusCode).toBe(403);
    expect((await go(security, 'POST', `/v1/admin/crm-permissions/grants/${g.id}/revoke`, { reason: 'Import fixed, access no longer needed' })).json()).toEqual({ ok: true });
    const again = await go(security, 'POST', `/v1/admin/crm-permissions/grants/${g.id}/revoke`, { reason: 'Import fixed, access no longer needed' });
    expect(again.statusCode).toBe(400); expect(again.json().error).toBe('grant_not_active');
    expect((await go(security, 'GET', '/v1/admin/crm-permissions')).json().grants.find((x: any) => x.id === g.id)).toMatchObject({ active: false });
    expect((await sys(`select count(*)::int n from audit_log where action = 'admin.private_access_revoked' and target_id = $1`, [a.business.id])).rows[0].n).toBe(1);
    // The grant can only ever be ended: other changes and reopening are refused by the database.
    await expect(sys('update admin_access_grants set expires_at = expires_at + interval \'1 hour\' where id = $1', [g.id])).rejects.toThrow(/access_grant_end_only/);
    await expect(sys('update admin_access_grants set revoked_at = null where id = $1', [g.id])).rejects.toThrow(/access_grant_end_only/);
    // Support lost access to the private CRM once the grant ended.
    expect((await go(support, 'GET', `/v1/crm/${a.business.id}/appointments`)).statusCode).toBe(403);
  });
});
