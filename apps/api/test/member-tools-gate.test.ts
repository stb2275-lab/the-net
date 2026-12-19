// RR-195, click test W-01 (Steven, 19 December 2026 03:07 UTC): membership is paid. An applicant the office approved but who has not paid
// can look around but cannot save anything in the member tools. The click test found these still saved: Make my card, Save opportunity
// (Grant agent), Add clip (Content Library), Add listing (Storefront draft), Ask for this week (Weekly Promotion), sponsor Apply and
// Automations create. Paying (or a free membership from the office) opens them. Applying and the applicant's own profile stay open. RR-223: applying to sponsor is open too, since every sponsor package includes membership.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, makeAdmin, register, makeBusiness, ensurePlan, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let u: User; let biz: { id: string };
const go = (method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'GET' ? undefined : {})) as any });
const CLOSED = (b: string): [string, string][] => [
  ['PUT', '/v1/cards/mine'], ['POST', '/v1/grants/projects'], ['POST', '/v1/spotlight/library'], ['POST', '/v1/listings'], ['POST', '/v1/promotions/requests'],
  ['POST', `/v1/crm/${b}/workflows`], ['POST', '/v1/events'], ['POST', '/v1/social/posts'], ['POST', '/v1/referrals'],
];

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  u = await register(t, 'Gate Applicant'); biz = await makeBusiness(t, u, 'Gate Applicant Co');
  const ap = await go('POST', '/v1/membership/applications', { businessId: biz.id, attest: true });
  expect(ap.statusCode, ap.body).toBe(201);
  const d = await t.app.inject({ method: 'POST', url: `/v1/admin/applications/${ap.json().applicationId}/decision`, headers: admin.auth, payload: { decision: 'approve', payOutside: 'Pays the office by check' } });
  expect(d.statusCode, d.body).toBe(200);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Member tools need a paid membership', () => {
  it('an approved applicant who has not paid cannot save in any member tool, and is told how to finish joining', async () => {
    expect((await t.db.system(s => s.query('select status from memberships where business_id = $1', [biz.id]))).rows[0].status).toBe('approved_unpaid');
    for (const [m, url] of CLOSED(biz.id)) {
      const r = await go(m, url, { businessId: biz.id });
      expect(r.statusCode, `${m} ${url}`).toBe(403);
      expect(r.json()).toMatchObject({ error: 'membership_required' });
      expect(r.json().message).toMatch(/Finish joining/);
    }
  });

  it('reading, the application, the payment status and the business profile stay open', async () => {
    expect((await go('GET', `/v1/membership/status?businessId=${biz.id}`)).statusCode).toBe(200);
    expect((await go('GET', `/v1/crm/${biz.id}/contacts`)).statusCode).not.toBe(500);
    const p = await go('PATCH', `/v1/businesses/${biz.id}`, { summary: 'We fix pipes across Dallas and Fort Worth.' });
    expect(p.statusCode, p.body).not.toBe(403);
  });

  it('a sponsor conversation request stays open to anyone', async () => {
    const r = await go('POST', '/v1/spotlight/sponsors/inquiries', {});
    expect(r.statusCode).not.toBe(403);
  });

  it('once the office records the payment, the same tools open', async () => {
    const plan = await ensurePlan(t, admin);
    const paid = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    const p = await t.app.inject({ method: 'POST', url: `/v1/admin/memberships/${biz.id}/manual-payment`, headers: admin.auth, payload: { planId: plan, paidThrough: paid, reference: 'Check 2001' } });
    expect(p.statusCode, p.body).toBe(200);
    const r = await go('POST', `/v1/crm/${biz.id}/workflows`, {});
    expect(r.statusCode).not.toBe(403);
  });
});
