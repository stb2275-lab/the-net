import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, register, makeBusiness, uniq, type TestApp, type User } from './helpers.js';

// The test database keeps businesses from earlier runs and the roster lists 300 by name, so this business gets a unique name and the
// roster check searches for it.
const FREE_NAME = `Free Member Co ${uniq('f')}`;
const PAID_NAME = `Paying Member Co ${uniq('p')}`;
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
  biz = await makeBusiness(t, owner, FREE_NAME);
  const ap = await inj(owner, 'POST', '/v1/membership/applications', { businessId: biz.id, attest: true });
  expect((await inj(admin, 'POST', `/v1/admin/applications/${ap.json().applicationId}/decision`, { decision: 'approve', payOutside: 'Pays the office by check' })).statusCode).toBe(200);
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
    expect(st).toMatchObject({ status: 'active', complimentary: { until: null, access: 'complete', duesCharged: false, renewalReminders: false } });
    const acc = (await inj(owner, 'GET', `/v1/membership/access?businessId=${biz.id}`)).json();
    expect(acc.complimentary).toEqual({ until: null, access: 'complete' });
    expect(acc.products.every((p: any) => p.reason !== 'membership_not_active')).toBe(true);
    const list = (await inj(admin, 'GET', `/v1/admin/membership?q=${encodeURIComponent(FREE_NAME)}`)).json().members;
    expect(list.find((x: any) => x.businessId === biz.id)).toMatchObject({ status: 'active', duesStatus: 'Complimentary', renewalReminders: false, complimentary: { reason: 'Community partner admitted at no charge', until: null, access: 'complete' } });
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

  describe('matches the member app', () => {
    let typeOne: string; let typeTwo: string; let paidOwner: User; let paidBiz: { id: string }; let ownPlan: string; let paused: string[] = [];
    const access = async (u: User, b: string) => (await inj(u, 'GET', `/v1/membership/access?businessId=${b}`)).json();
    beforeAll(async () => {
      // Tier access must be on and no membership drive running, or every member has complete access anyway.
      paused = (await t.db.system(s => s.query(`update membership_drives set status = 'draft' where status = 'active' returning id`))).rows.map(r => r.id);
      expect((await inj(admin, 'POST', '/v1/admin/membership/settings', { tiersEnforced: true })).statusCode).toBe(200);
      typeOne = (await inj(admin, 'POST', '/v1/admin/membership/types', { tierRank: 1, nameEn: 'Comp parity one', products: ['messages'] })).json().id;
      typeTwo = (await inj(admin, 'POST', '/v1/admin/membership/types', { tierRank: 2, nameEn: 'Comp parity two', products: ['messages', 'crm'] })).json().id;
      paidOwner = await register(t, 'Paying Member Owner');
      paidBiz = await makeBusiness(t, paidOwner, PAID_NAME);
      const ap = await inj(paidOwner, 'POST', '/v1/membership/applications', { businessId: paidBiz.id, attest: true });
      await inj(admin, 'POST', `/v1/admin/applications/${ap.json().applicationId}/decision`, { decision: 'approve', payOutside: 'Pays the office by check' });
      const paid = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
      expect((await inj(admin, 'POST', `/v1/admin/memberships/${paidBiz.id}/manual-payment`, { planId: typeOne, paidThrough: paid, reference: 'Check 3001' })).statusCode).toBe(200);
      ownPlan = typeOne;
    });
    afterAll(async () => {
      await inj(admin, 'POST', '/v1/admin/membership/settings', { tiersEnforced: false });
      if (paused.length) await t.db.system(s => s.query(`update membership_drives set status = 'active' where id = any($1::uuid[])`, [paused]));
    });

    it('the administrator chooses complete access or one membership type', async () => {
      expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${paidBiz.id}`, { reason: 'Type without a type chosen', access: 'type' })).statusCode).toBe(400);
      expect((await access(paidOwner, paidBiz.id)).products.find((p: any) => p.key === 'crm').allowed).toBe(false);
      expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${paidBiz.id}`, { reason: 'Free with complete access', access: 'complete' })).statusCode).toBe(200);
      const full = await access(paidOwner, paidBiz.id);
      expect(full.products.every((p: any) => p.allowed && p.reason === 'complimentary_complete_access')).toBe(true);
      expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${paidBiz.id}`, { reason: 'Free as type two', access: 'type', planId: typeTwo })).statusCode).toBe(200);
      const two = await access(paidOwner, paidBiz.id);
      expect(two.complimentary.access).toBe('type');
      expect(two.type.id).toBe(typeTwo);
      expect(two.products.filter((p: any) => p.allowed).map((p: any) => p.key).sort()).toEqual(['crm', 'messages']);
    });

    it('shows Complimentary on the dues roster and leaves complimentary members out of renewal reminders', async () => {
      const row = (await inj(admin, 'GET', `/v1/admin/membership?q=${encodeURIComponent(PAID_NAME)}`)).json().members.find((x: any) => x.businessId === paidBiz.id);
      expect(row).toMatchObject({ duesStatus: 'Complimentary', renewalReminders: false, complimentary: { access: 'type', ownPlanId: ownPlan } });
      const assoc = (await t.db.system(s => s.query(`select id from associations where slug = 'the-net'`))).rows[0].id;
      const due = (await t.db.tx({ userId: admin.id, mfa: true, associationId: assoc }, s => s.query('select business_id from app.renewal_due(400)'))).rows.map(r => r.business_id);
      expect(due).not.toContain(paidBiz.id);
    });

    it('returns the member to their own type and paid standing when the free period ends', async () => {
      expect((await inj(admin, 'POST', `/v1/admin/membership/complimentary/${paidBiz.id}/end`, { reason: 'Free period finished' })).json().status).toBe('active');
      const st = (await inj(paidOwner, 'GET', `/v1/membership/status?businessId=${paidBiz.id}`)).json().membership;
      expect(st).toMatchObject({ status: 'active', complimentary: null, plan: { id: ownPlan } });
      expect(String(st.paidThrough).slice(0, 10)).toBe(new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10));
      const a = await access(paidOwner, paidBiz.id);
      expect(a.products.filter((p: any) => p.allowed).map((p: any) => p.key)).toEqual(['messages']);
      const assoc = (await t.db.system(s => s.query(`select id from associations where slug = 'the-net'`))).rows[0].id;
      const due = (await t.db.tx({ userId: admin.id, mfa: true, associationId: assoc }, s => s.query('select business_id from app.renewal_due(400)'))).rows.map(r => r.business_id);
      expect(due).toContain(paidBiz.id);
    });
  });
});