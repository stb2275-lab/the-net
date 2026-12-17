// Account deletion requests (Prompt 16 and the app stores' in-app deletion rule): a member asks from the website or the app, other sessions end,
// the member can read the status and cancel, and an administrator who can suspend members completes it, removing sign-in and personal details.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let editor: User;
const call = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
async function login(email: string) {
  const r = await t.app.inject({ method: 'POST', url: '/v1/auth/login', remoteAddress: '10.9.9.' + Math.floor(Math.random() * 200 + 1), payload: { email, password: 'correct horse battery staple', client: 'mobile' } });
  return r;
}

beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); editor = await makeAdmin(t, 'spotlight_editor'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Account deletion requests', () => {
  it('a member asks, other sessions end, the status reads back, a second request is refused, and the member can cancel', async () => {
    const u = await register(t, 'Leaving Person');
    const other = (await login(u.email)).json().token;
    let s = (await call(u, 'GET', '/auth/me/deletion-request')).json();
    expect(s.request).toBeNull(); expect(s.whatHappens).toMatch(/stay with the business/);
    expect((await call(u, 'POST', '/auth/me/deletion-request', { reason: 'Closing my shop' })).statusCode).toBe(400);
    const r = await call(u, 'POST', '/auth/me/deletion-request', { confirm: true, reason: 'Closing my shop' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ request: { status: 'requested', reason: 'Closing my shop', client: 'mobile' }, otherSessionsEnded: 1 });
    expect((await t.app.inject({ method: 'GET', url: '/v1/auth/me', headers: { authorization: `Bearer ${other}` } })).statusCode).toBe(401);
    expect((await call(u, 'GET', '/auth/me')).statusCode).toBe(200);
    expect((await call(u, 'POST', '/auth/me/deletion-request', { confirm: true })).statusCode).toBe(409);
    expect((await call(u, 'GET', '/auth/me/deletion-request')).json().request.status).toBe('requested');
    expect((await call(u, 'POST', '/auth/me/deletion-request/cancel')).json().request.status).toBe('cancelled');
    expect((await call(u, 'POST', '/auth/me/deletion-request/cancel')).statusCode).toBe(404);
  });

  it('only the person and administrators who can suspend members see requests; only they complete them', async () => {
    const m = await makeActiveMember(t, admin, 'Deletion Owner Co');
    const r = (await call(m.user, 'POST', '/auth/me/deletion-request', { confirm: true })).json().request;
    expect((await call(m.user, 'GET', '/auth/me/deletion-request')).json().soleOwnerOf).toEqual([{ id: m.business.id, name: 'Deletion Owner Co' }]);
    const stranger = await register(t, 'Curious Person');
    const assoc = (await t.db.system(s => s.query('select association_id x from businesses where id = $1', [m.business.id]))).rows[0].x;
    expect((await t.db.tx({ userId: stranger.id, mfa: false, associationId: assoc }, s => s.query('select count(*)::int n from account_deletion_requests'))).rows[0].n).toBe(0);
    expect((await t.db.tx({ userId: stranger.id, mfa: false, associationId: assoc }, s => s.query(`update account_deletion_requests set status = 'completed' where id = $1`, [r.id]))).rowCount).toBe(0);
    expect((await call(editor, 'GET', '/admin/deletion-requests')).statusCode).toBe(403);
    expect((await call(editor, 'POST', `/admin/deletion-requests/${r.id}/complete`, { confirm: true })).statusCode).toBe(403);
    const q = (await call(admin, 'GET', '/admin/deletion-requests')).json().requests.find((x: any) => x.id === r.id);
    expect(q).toMatchObject({ status: 'requested', user: { id: m.user.id, email: m.user.email }, soleOwnerOf: [{ name: 'Deletion Owner Co' }] });
  });

  it('completing removes sign-in and personal details, ends sessions and memberships of businesses, and keeps business records', async () => {
    const m = await makeActiveMember(t, admin, 'Deletion Complete Co');
    const r = (await call(m.user, 'POST', '/auth/me/deletion-request', { confirm: true })).json().request;
    const c = await call(admin, 'POST', `/admin/deletion-requests/${r.id}/complete`, { confirm: true, note: 'Business handed to partner' });
    expect(c.statusCode).toBe(200);
    expect((await call(admin, 'POST', `/admin/deletion-requests/${r.id}/complete`, { confirm: true })).statusCode).toBe(400);
    const u = (await t.db.system(s => s.query('select status, email, display_name, password_hash, deleted_at from users where id = $1', [m.user.id]))).rows[0];
    expect(u).toMatchObject({ status: 'deleted', email: `deleted-${m.user.id}@deleted.invalid`, display_name: 'Former member', password_hash: null });
    expect(u.deleted_at).not.toBeNull();
    expect((await call(m.user, 'GET', '/auth/me')).statusCode).toBe(401);
    expect((await login(m.user.email)).statusCode).toBe(401);
    expect((await t.db.system(s => s.query(`select status from business_members where user_id = $1`, [m.user.id]))).rows.every((x: any) => x.status === 'removed')).toBe(true);
    expect((await t.db.system(s => s.query('select count(*)::int n from businesses where id = $1', [m.business.id]))).rows[0].n).toBe(1);
    const done = (await call(admin, 'GET', '/admin/deletion-requests?status=completed')).json().requests.find((x: any) => x.id === r.id);
    expect(done).toMatchObject({ status: 'completed', officeNote: 'Business handed to partner', user: { name: 'Former member' } });
  });
});
