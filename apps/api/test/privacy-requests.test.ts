// RR-63 privacy requests (V8 0038/0041, simple form): a member files a request, confirms it with their password, member support handles it,
// an account data copy is downloadable for 72 hours, corrections are applied, and an owner can keep a business out of matchmaking suggestions.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let support: User; let editor: User;
const call = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
const PW = 'correct horse battery staple';

beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); support = await makeAdmin(t, 'support_agent'); editor = await makeAdmin(t, 'spotlight_editor'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Privacy requests', () => {
  it('files a request, refuses deletion here and duplicates, and needs the password to confirm', async () => {
    const u = await register(t, 'Privacy Person');
    const d = await call(u, 'POST', '/privacy/requests', { kind: 'delete' });
    expect(d.statusCode).toBe(400); expect(d.json().error).toBe('use_account_deletion');
    expect((await call(u, 'POST', '/privacy/requests', { kind: 'correct' })).json().error).toBe('correction_required');
    const r = await call(u, 'POST', '/privacy/requests', { kind: 'export', detail: 'Everything you hold' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ kind: 'export', status: 'received', verifiedAt: null, exportAvailable: false });
    expect((await call(u, 'POST', '/privacy/requests', { kind: 'export' })).json().error).toBe('request_open');
    expect((await call(u, 'POST', `/privacy/requests/${r.json().id}/verify`, { password: 'wrong password here' })).statusCode).toBe(401);
    const other = await register(t, 'Other Person');
    expect((await call(other, 'POST', `/privacy/requests/${r.json().id}/verify`, { password: PW })).statusCode).toBe(404);
    expect((await call(u, 'POST', `/privacy/requests/${r.json().id}/verify`, { password: PW })).json()).toEqual({ ok: true });
    const mine = (await call(u, 'GET', '/privacy/requests')).json().requests;
    expect(mine).toHaveLength(1); expect(mine[0].verifiedAt).not.toBeNull();
    expect((await call(other, 'GET', '/privacy/requests')).json().requests).toEqual([]);
  });

  it('member support handles confirmed requests only, never their own, and the member downloads the copy', async () => {
    const u = await register(t, 'Export Person');
    const id = (await call(u, 'POST', '/privacy/requests', { kind: 'export' })).json().id;
    expect((await call(editor, 'GET', '/privacy/review')).statusCode).toBe(403);
    expect((await call(u, 'GET', '/privacy/review')).statusCode).toBe(403);
    expect((await call(support, 'PATCH', `/privacy/review/${id}`, { status: 'in_progress', resolution: 'Starting on this request' })).json().error).toBe('subject_verification_required');
    await call(u, 'POST', `/privacy/requests/${id}/verify`, { password: PW });
    expect((await call(support, 'PATCH', `/privacy/review/${id}`, { status: 'completed', resolution: 'Copy prepared for the member' })).json().error).toBe('review_required');
    expect((await call(support, 'PATCH', `/privacy/review/${id}`, { status: 'in_progress', resolution: 'Starting on this request' })).statusCode).toBe(200);
    expect((await call(u, 'GET', `/privacy/requests/${id}/export`)).statusCode).toBe(404);
    expect((await call(support, 'PATCH', `/privacy/review/${id}`, { status: 'completed', resolution: 'Copy prepared for the member' })).statusCode).toBe(200);
    expect((await call(support, 'PATCH', `/privacy/review/${id}`, { status: 'denied', resolution: 'Trying to change it again' })).json().error).toBe('request_closed');
    const v = (await call(u, 'GET', '/privacy/requests')).json().requests[0];
    expect(v).toMatchObject({ status: 'completed', exportAvailable: true, resolution: 'Copy prepared for the member' });
    const dl = await call(u, 'GET', `/privacy/requests/${id}/export`);
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['cache-control']).toContain('no-store');
    expect(dl.json().profile).toMatchObject({ id: u.id, email: u.email, display_name: 'Export Person' });
    expect(Array.isArray(dl.json().privacyRequests)).toBe(true);
    const other = await register(t, 'Not The Owner');
    expect((await call(other, 'GET', `/privacy/requests/${id}/export`)).statusCode).toBe(404);
    const n = (await t.db.system(s => s.query(`select link from notifications where user_id = $1 order by created_at desc limit 1`, [u.id]))).rows[0];
    expect(n.link).toBe('/portal/settings?tab=account#privacy');
    // Copies are removed once their window ends.
    await t.db.system(s => s.query(`update privacy_requests set export_expires_at = now() - interval '1 minute' where id = $1`, [id]));
    expect((await call(u, 'GET', `/privacy/requests/${id}/export`)).statusCode).toBe(404);
    expect((await call(support, 'POST', '/privacy/review/expire-copies')).json().removed).toBeGreaterThanOrEqual(1);
    expect((await t.db.system(s => s.query('select export_enc from privacy_requests where id = $1', [id]))).rows[0].export_enc).toBeNull();
    // Staff cannot handle their own request.
    const own = (await call(support, 'POST', '/privacy/requests', { kind: 'opt_out_sale_share' })).json().id;
    expect((await call(support, 'PATCH', `/privacy/review/${own}`, { status: 'denied', resolution: 'Closing my own request' })).json().error).toBe('independent_review_required');
  });

  it('applies a confirmed correction to the name and headline', async () => {
    const u = await register(t, 'Mispeled Name');
    const id = (await call(u, 'POST', '/privacy/requests', { kind: 'correct', correctionName: 'Misspelled Name', correctionHeadline: 'Roofing estimator' })).json().id;
    await call(u, 'POST', `/privacy/requests/${id}/verify`, { password: PW });
    await call(support, 'PATCH', `/privacy/review/${id}`, { status: 'in_progress', resolution: 'Checking the correction' });
    expect((await call(support, 'PATCH', `/privacy/review/${id}`, { status: 'completed', resolution: 'Name and headline corrected' })).statusCode).toBe(200);
    const row = (await t.db.system(s => s.query('select display_name, headline from users where id = $1', [u.id]))).rows[0];
    expect(row).toEqual({ display_name: 'Misspelled Name', headline: 'Roofing estimator' });
  });

  it('an owner keeps a business out of matchmaking suggestions; other members cannot change it', async () => {
    const a = await makeActiveMember(t, admin, 'Privacy Roofing North');
    const b = await makeActiveMember(t, admin, 'Privacy Roofing South');
    const viewer = await makeActiveMember(t, admin, 'Privacy Viewer Co');
    const ids = async () => (await call(viewer.user, 'GET', `/matchmaker/like-this?kind=business&id=${a.business.id}`)).json().matches.map((m: any) => m.businessId);
    expect(await ids()).toContain(b.business.id);
    expect((await call(b.user, 'GET', `/privacy/match-discovery?businessId=${b.business.id}`)).json()).toEqual({ businessId: b.business.id, enabled: true });
    expect((await call(a.user, 'PUT', '/privacy/match-discovery', { businessId: b.business.id, enabled: false })).statusCode).toBe(403);
    expect((await call(b.user, 'PUT', '/privacy/match-discovery', { businessId: b.business.id, enabled: false })).json()).toEqual({ ok: true, enabled: false });
    expect(await ids()).not.toContain(b.business.id);
    await call(b.user, 'PUT', '/privacy/match-discovery', { businessId: b.business.id, enabled: true });
    expect(await ids()).toContain(b.business.id);
  });
});
