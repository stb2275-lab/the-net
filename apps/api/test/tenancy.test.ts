import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('tenant isolation at the database layer', () => {
  it('a member cannot edit another business or read its membership', async () => {
    const a = await makeActiveMember(t, admin, 'Alpha Electric');
    const b = await makeActiveMember(t, admin, 'Bravo HVAC');
    const r = await t.app.inject({ method: 'PATCH', url: `/v1/businesses/${b.business.id}`, headers: a.user.auth, payload: { summary: 'hijacked' } });
    expect(r.statusCode).toBe(403);
    const st = await t.app.inject({ method: 'GET', url: `/v1/membership/status?businessId=${b.business.id}`, headers: a.user.auth });
    expect(st.statusCode).toBe(403);
    // Even raw SQL as the runtime role, bypassing the API checks, is filtered by row level security.
    const rows = await t.db.tx({ userId: a.user.id, mfa: false }, s => s.query('select * from memberships where business_id = $1', [b.business.id]));
    expect(rows.rowCount).toBe(0);
    const upd = await t.db.tx({ userId: a.user.id, mfa: false }, s => s.query(`update businesses set summary = 'x' where id = $1`, [b.business.id]));
    expect(upd.rowCount).toBe(0);
    const sess = await t.db.tx({ userId: a.user.id, mfa: false }, s => s.query('select count(*)::int as n from sessions where user_id <> $1', [a.user.id]));
    expect(sess.rows[0].n).toBe(0);
    const users = await t.db.tx({ userId: a.user.id, mfa: false }, s => s.query('select count(*)::int as n from users where id <> $1', [a.user.id]));
    expect(users.rows[0].n).toBe(0);
  });

  it('team roles: a sales rep cannot edit the business profile; an owner can add a manager who can', async () => {
    const a = await makeActiveMember(t, admin, 'Charlie Concrete');
    const rep = await register(t, 'Sales Rep');
    const mgr = await register(t, 'Manager');
    await t.app.inject({ method: 'POST', url: `/v1/businesses/${a.business.id}/team`, headers: a.user.auth, payload: { email: rep.email, role: 'sales_rep' } });
    await t.app.inject({ method: 'POST', url: `/v1/businesses/${a.business.id}/team`, headers: a.user.auth, payload: { email: mgr.email, role: 'manager' } });
    expect((await t.app.inject({ method: 'PATCH', url: `/v1/businesses/${a.business.id}`, headers: rep.auth, payload: { summary: 'x' } })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'PATCH', url: `/v1/businesses/${a.business.id}`, headers: mgr.auth, payload: { summary: 'Concrete for commercial sites' } })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'POST', url: `/v1/businesses/${a.business.id}/team`, headers: mgr.auth, payload: { email: rep.email, role: 'manager' } })).statusCode).toBe(403);
  });

  it('administrators without a break-glass grant cannot open a private workspace check', async () => {
    const a = await makeActiveMember(t, admin, 'Delta Dental');
    const before = await t.db.tx({ userId: admin.id, mfa: true }, s => s.query('select app.biz_private($1) as ok', [a.business.id]));
    expect(before.rows[0].ok).toBe(false);
    const g = await t.app.inject({ method: 'POST', url: '/v1/admin/access-grants', headers: admin.auth, payload: { businessId: a.business.id, reason: 'Member asked support to fix a CRM import problem', hours: 1 } });
    expect(g.statusCode).toBe(201);
    const after = await t.db.tx({ userId: admin.id, mfa: true }, s => s.query('select app.biz_private($1) as ok', [a.business.id]));
    expect(after.rows[0].ok).toBe(true);
    const noMfa = await t.db.tx({ userId: admin.id, mfa: false }, s => s.query('select app.biz_private($1) as ok', [a.business.id]));
    expect(noMfa.rows[0].ok).toBe(false);
    const logged = (await t.db.system(s => s.query(`select count(*)::int as n from audit_log where action = 'admin.private_access_granted' and target_id = $1`, [a.business.id]))).rows[0].n;
    expect(logged).toBe(1);
  });
});
