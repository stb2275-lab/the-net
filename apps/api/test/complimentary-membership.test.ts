import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, register, makeBusiness, type TestApp, type User } from './helpers.js';
import { endExpiredComplimentary } from '../src/routes/v1/membership-program.js';

// Steven, 15 December 2026: "i need to be able to allow members in for free if needed".
// An administrator grants a complimentary membership with a reason and an optional last day. No dues are charged,
// the member has the same standing as a paying member, and every grant and end is recorded.
let t: TestApp; let admin: User; let owner: User; let biz: { id: string };
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
const isActive = async (u: User) => (await t.db.tx({ userId: u.id, mfa: false, associationId: (await t.db.system(s => s.query(`select id from associations where slug = 'the-net'`))).rows[0].id },
  s => s.query('select app.active_member() a'))).rows[0].a as boolean;

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  owner = await register(t, 'Free Member Owner');
  biz = await makeBusiness(t, owner, 'Free Member Co');
  const ap = await inj(owner, 'POST', '/v1/membership/applications', { businessId: biz.id, attest: true });
  expect((await inj(admin, 'POST', `/v1/admin/applications/${ap.json().applicationId}/decision`, { decision: 'approve' })).statusCode).toBe(200);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('complimentary membership', () => {
  it('only an administrator can let a member in for free, and a reason is required', async () => {
    expect((await inj(owner, 'POST', `/v1/admin/membership/complimentary/${biz.id}`, { reason: 'Founding partner' })).statusCode).toBe(403);
    expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${biz.id}`, {})).statusCode).toBe(400);
    expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${biz.id}`, { reason: 'Founding partner', until: '2020-01-01' })).json().error).toBe('until_in_past');
  });

  it('makes an approved member active with no dues, shown to the member and the administrator', async () => {
    expect(await isActive(owner)).toBe(false);
    const g = await inj(admin, 'POST', `/v1/admin/membership/complimentary/${biz.id}`, { reason: 'Community partner admitted at no charge' });
    expect(g.statusCode, g.body).toBe(200);
    expect(await isActive(owner)).toBe(true);
    const st = (await inj(owner, 'GET', `/v1/membership/status?businessId=${biz.id}`)).json().membership;
    expect(st).toMatchObject({ status: 'active', complimentary: { until: null, duesCharged: false } });
    const acc = (await inj(owner, 'GET', `/v1/membership/access?businessId=${biz.id}`)).json();
    expect(acc.complimentary).toEqual({ until: null });
    expect(acc.products.every((p: any) => p.reason !== 'membership_not_active')).toBe(true);
    const list = (await inj(admin, 'GET', '/v1/admin/membership')).json().members;
    expect(list.find((x: any) => x.businessId === biz.id)).toMatchObject({ status: 'active', complimentary: { reason: 'Community partner admitted at no charge', until: null } });
  });

  it('keeps a history and an audit entry for each grant, change and end', async () => {
    const until = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
    expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${biz.id}`, { reason: 'Free through the first quarter', until })).statusCode).toBe(200);
    expect((await inj(owner, 'GET', `/v1/membership/status?businessId=${biz.id}`)).json().membership.complimentary.until).toBe(until);
    expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${biz.id}/end`, { reason: 'Member chose a paid membership' })).json()).toMatchObject({ status: 'approved_unpaid' });
    expect(await isActive(owner)).toBe(false);
    const h = (await inj(admin, 'GET', `/v1/admin/membership/complimentary/${biz.id}/history`)).json().history;
    expect(h.map((x: any) => x.action)).toEqual(['ended', 'changed', 'granted']);
    const a = (await t.db.system(s => s.query(`select action from audit_log where business_id = $1 and action like 'membership.complimentary%' order by id`, [biz.id]))).rows.map(r => r.action);
    expect(a).toEqual(['membership.complimentary_granted', 'membership.complimentary_changed', 'membership.complimentary_ended']);
    expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${biz.id}/end`, { reason: 'Second end request' })).statusCode).toBe(404);
  });

  it('ends on its own after the last day', async () => {
    const until = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
    expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${biz.id}`, { reason: 'Free for the open house week', until })).statusCode).toBe(200);
    await t.db.system(s => s.query(`update memberships set comp_until = current_date - 2 where business_id = $1`, [biz.id]));
    expect((await inj(owner, 'GET', `/v1/membership/access?businessId=${biz.id}`)).json().products.every((p: any) => p.reason === 'membership_not_active')).toBe(true);
    expect(await t.db.system(s => endExpiredComplimentary(s))).toBeGreaterThanOrEqual(1);
    const st = (await inj(owner, 'GET', `/v1/membership/status?businessId=${biz.id}`)).json().membership;
    expect(st).toMatchObject({ status: 'approved_unpaid', complimentary: null });
    const h = (await inj(admin, 'GET', `/v1/admin/membership/complimentary/${biz.id}/history`)).json().history;
    expect(h[0]).toMatchObject({ action: 'ended', by: 'Automatic end date', reason: 'The complimentary period reached its last day.' });
    expect((await t.db.system(s => s.query('select * from app.audit_verify()'))).rows[0].ok).toBe(true);
  });

  it('a recorded dues payment replaces the complimentary period', async () => {
    expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${biz.id}`, { reason: 'Free while the paperwork is finished' })).statusCode).toBe(200);
    const plan = (await inj(admin, 'POST', '/v1/admin/plans', { key: 'compplan' + Date.now().toString().slice(-6), nameEn: 'Comp test plan', nameEs: 'Plan prueba', priceCents: 5000, interval: 'month' })).json().id;
    const paid = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    expect((await inj(admin, 'POST', `/v1/admin/memberships/${biz.id}/manual-payment`, { planId: plan, paidThrough: paid, reference: 'Check 2001' })).statusCode).toBe(200);
    expect((await inj(owner, 'GET', `/v1/membership/status?businessId=${biz.id}`)).json().membership).toMatchObject({ status: 'active', complimentary: null });
  });
});
