// RR-175 (C21-0306): ready onboarding, renewal, inactive-member and retention campaigns for the network office. Each audience comes from
// membership records; Send puts an in-platform notice in front of owners and managers; a business gets a campaign at most once in 30 days.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
let fresh: any, renew: any, quiet: any, late: any, settled: any;
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  fresh = await makeActiveMember(t, admin, 'Campaign Fresh Co'); renew = await makeActiveMember(t, admin, 'Campaign Renew Co');
  quiet = await makeActiveMember(t, admin, 'Campaign Quiet Co'); late = await makeActiveMember(t, admin, 'Campaign Late Co'); settled = await makeActiveMember(t, admin, 'Campaign Settled Co');
  await sys(`update memberships set started_at = now() - interval '5 days' where business_id = $1`, [fresh.business.id]);
  for (const b of [renew, quiet, late, settled]) await sys(`update memberships set started_at = now() - interval '200 days' where business_id = $1`, [b.business.id]);
  await sys(`update memberships set paid_through = (now() at time zone 'America/Chicago')::date + 10, complimentary = false where business_id = $1`, [renew.business.id]);
  await sys(`update memberships set paid_through = (now() at time zone 'America/Chicago')::date + 200 where business_id = any($1::uuid[])`, [[quiet.business.id, settled.business.id, fresh.business.id]]);
  await sys(`update sessions set last_seen_at = now() - interval '90 days' where user_id = $1`, [quiet.user.id]);
  await sys(`update memberships set status = 'past_due', paid_through = (now() at time zone 'America/Chicago')::date - 5 where business_id = $1`, [late.business.id]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

const list = async (u: User) => t.app.inject({ method: 'GET', url: '/v1/admin/member-campaigns', headers: u.auth });
const ids = (r: any, k: string) => r.json().campaigns.find((c: any) => c.key === k).audience.map((a: any) => a.businessId);

describe('member campaigns', () => {
  it('works out each audience and keeps members out', async () => {
    expect((await list(fresh.user)).statusCode).toBe(403);
    const r = await list(admin); expect(r.statusCode, r.body).toBe(200);
    expect(r.json().campaigns.map((c: any) => c.key)).toEqual(['onboarding', 'renewal', 'inactive', 'retention']);
    expect(ids(r, 'onboarding')).toContain(fresh.business.id); expect(ids(r, 'onboarding')).not.toContain(settled.business.id);
    expect(ids(r, 'renewal')).toContain(renew.business.id); expect(ids(r, 'renewal')).not.toContain(settled.business.id);
    expect(ids(r, 'inactive')).toContain(quiet.business.id); expect(ids(r, 'inactive')).not.toContain(settled.business.id);
    expect(ids(r, 'retention')).toContain(late.business.id); expect(ids(r, 'retention')).not.toContain(settled.business.id);
    expect(r.json().campaigns.find((c: any) => c.key === 'retention').audience.find((a: any) => a.businessId === late.business.id).detail).toBe('Dues are late');
    // The audience function refuses a member.
    const assoc = (await sys("select id from associations where slug = 'the-net'")).rows[0].id;
    await expect(t.db.tx({ associationId: assoc, userId: fresh.user.id, mfa: true }, q => q.query("select * from app.member_campaign_audience('renewal')"))).rejects.toThrow(/not allowed/);
  });

  it('the office edits the message and sends it once, as a notice to owners and managers', async () => {
    const put = await t.app.inject({ method: 'PUT', url: '/v1/admin/member-campaigns/renewal', headers: admin.auth, payload: { title: 'Renew your THE NET membership', body: 'Your dues are paid through a date this month. Open Settings to renew.', link: '/portal/settings' } });
    expect(put.statusCode, put.body).toBe(200); expect(put.json().campaign).toMatchObject({ title: 'Renew your THE NET membership', edited: true });
    expect((await t.app.inject({ method: 'PUT', url: '/v1/admin/member-campaigns/renewal', headers: admin.auth, payload: { title: 'Bad link', body: 'Ten letters at least.', link: 'https://example.org' } })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'POST', url: '/v1/admin/member-campaigns/renewal/send', headers: renew.user.auth, payload: { confirmed: true } })).statusCode).toBe(403);
    const s = await t.app.inject({ method: 'POST', url: '/v1/admin/member-campaigns/renewal/send', headers: admin.auth, payload: { confirmed: true } });
    expect(s.statusCode, s.body).toBe(200); expect(s.json().sent).toBeGreaterThanOrEqual(1);
    const n = (await sys(`select title, link from notifications where user_id = $1 and event_key = 'membership.campaign'`, [renew.user.id])).rows;
    expect(n).toEqual([{ title: 'Renew your THE NET membership', link: '/portal/settings' }]);
    expect((await sys(`select count(*)::int c from notifications where user_id = $1 and event_key = 'membership.campaign'`, [settled.user.id])).rows[0].c).toBe(0);
    const again = await list(admin);
    expect(ids(again, 'renewal')).not.toContain(renew.business.id);
    expect(again.json().campaigns.find((c: any) => c.key === 'renewal').sentLast30Days).toBeGreaterThanOrEqual(1);
    const empty = await t.app.inject({ method: 'POST', url: '/v1/admin/member-campaigns/renewal/send', headers: admin.auth, payload: { confirmed: true } });
    if (!ids(again, 'renewal').length) expect(empty.json().error).toBe('no_audience');
    expect((await sys(`select count(*)::int c from notifications where user_id = $1 and event_key = 'membership.campaign'`, [renew.user.id])).rows[0].c).toBe(1);
  });
});
