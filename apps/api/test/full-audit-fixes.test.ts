// RR-228 full audit A-W01: the office CRM permissions console says which businesses are in the directory, so the website links only
// those to their member page (an applicant who has not paid has no public page yet).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let support: User; let a: M; let b: M;
const n = Math.random().toString(36).slice(2, 8);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); support = await makeAdmin(t, 'support_agent');
  a = await makeActiveMember(t, admin, `Audit Listed ${n}`); b = await makeActiveMember(t, admin, `Audit Unpaid ${n}`);
  await t.db.system(x => x.query(`update memberships set status = 'approved_unpaid' where business_id = $1`, [b.business.id]));
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('CRM permissions console directory flag', () => {
  it('marks a listed member business listed and an unpaid applicant not listed', async () => {
    const listed = (await t.app.inject({ method: 'GET', url: `/v1/admin/crm-permissions?q=${encodeURIComponent(`Audit Listed ${n}`)}`, headers: support.auth })).json().teams;
    const unpaid = (await t.app.inject({ method: 'GET', url: `/v1/admin/crm-permissions?q=${encodeURIComponent(`Audit Unpaid ${n}`)}`, headers: support.auth })).json().teams;
    expect(listed).toHaveLength(1); expect(unpaid).toHaveLength(1);
    expect(listed[0]).toMatchObject({ businessId: a.business.id, listed: true });
    expect(unpaid[0]).toMatchObject({ businessId: b.business.id, listed: false });
  });
});
