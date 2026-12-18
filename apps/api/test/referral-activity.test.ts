// RR-111 (PROMPT 18 S25-0600): central referral activity for administrators. For one Central-time month it totals referrals between member
// businesses by stage and source, names the businesses that sent and received the most, counts new members credited to referrers, and lists
// open referrals anywhere in the network that have not moved for 14 days. Prospect names, contact details and summaries never appear, and a
// confidential referral has no business names. Members and administrators without members.read cannot read it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let membership: User; let moderator: User; let a: M; let b: M; let c: M;
const n = Math.random().toString(36).slice(2, 8);
// A month of its own for each run, so the totals below are exact.
const year = 2100 + Math.floor(Math.random() * 800);
const month = `${year}-05`;
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const get = (u: User, m: string) => t.app.inject({ method: 'GET', url: `/v1/admin/referral-activity?month=${m}`, headers: u.auth });
const ids: Record<string, string> = {};
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); membership = await makeAdmin(t, 'membership_admin'); moderator = await makeAdmin(t, 'content_moderator');
  a = await makeActiveMember(t, admin, `Referral Alpha ${n}`); b = await makeActiveMember(t, admin, `Referral Beta ${n}`); c = await makeActiveMember(t, admin, `Referral Gamma ${n}`);
  const ref = (k: string, from: M, to: M, stage: string, source: string, created: string, changed: string, value: number | null, confidential = false) =>
    sys(`insert into referrals(association_id, referring_business_id, referring_user_id, receiving_business_id, prospect_label, prospect_permission, summary, source,
      estimated_value_cents, stage, stage_changed_at, confidential, dedupe_key, created_at)
      values ((select association_id from businesses where id = $1), $1, $2, $3, $4, false, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
      [from.business.id, from.user.id, to.business.id, `Prospect ${k} ${n}`, `Summary ${k} ${n} needs a roofer`, source, value, stage, changed, confidential, `test:${n}:${k}`, created])
      .then(r => { ids[k] = r.rows[0].id; });
  // 1 May 05:00 UTC is midnight Central, so this is the first moment of May in Central time.
  await ref('r1', a, b, 'submitted', 'direct', `${year}-05-01T05:00:00Z`, `${year}-05-01T05:00:00Z`, 100000);
  await ref('r2', a, c, 'completed', 'event', `${year}-05-10T15:00:00Z`, `${year}-05-20T15:00:00Z`, 250000);
  await ref('r3', b, c, 'declined', 'direct', `${year}-05-12T15:00:00Z`, `${year}-05-13T15:00:00Z`, null);
  await ref('r4', a, b, 'meeting_scheduled', 'matchmaker', `${year}-05-31T15:00:00Z`, `${year}-05-31T15:00:00Z`, 50000, true);
  // 1 May 04:59 UTC is still 30 April in Central time.
  await ref('r0', c, a, 'accepted', 'direct', `${year}-05-01T04:59:00Z`, `${year}-05-01T04:59:00Z`, 70000);
  // Open, made long ago and not moved for 30 days: stale in every month's view.
  await ref('old', b, a, 'contact_established', 'social', `2030-01-10T15:00:00Z`, new Date(Date.now() - 30 * 86400000).toISOString(), 10000);
  // Open and moved 3 days ago: not stale.
  await ref('fresh', c, b, 'accepted', 'social', `2030-01-11T15:00:00Z`, new Date(Date.now() - 3 * 86400000).toISOString(), 10000);
  await sys(`insert into member_referral_credits(association_id, referrer_business_id, new_business_id, source, credited_at)
    values ((select association_id from businesses where id = $1), $1, $2, 'link', $3)`, [a.business.id, c.business.id, `${year}-05-15T15:00:00Z`]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Central referral activity', () => {
  it('members and administrators without members.read cannot read it; the month must be valid', async () => {
    expect((await get(a.user, month)).statusCode).toBe(403);
    expect((await get(moderator, month)).statusCode).toBe(403);
    expect((await get(admin, `${year}-13`)).statusCode).toBe(400);
    expect((await get(membership, month)).statusCode).toBe(200);
  });

  it('totals the month in Central time by stage and source, with top senders and receivers and new members credited', async () => {
    const r = (await get(membership, month)).json();
    expect(r).toMatchObject({ month, timeZone: 'America/Chicago', staleDays: 14 });
    expect(r.totals).toMatchObject({ made: 4, open: 2, accepted: 2, completed: 1, declinedLostWithdrawn: 1, confidential: 1, estimatedValueCents: 400000, completedValueCents: 250000 });
    expect(r.byStage).toEqual([{ key: 'completed', n: 1 }, { key: 'declined', n: 1 }, { key: 'meeting_scheduled', n: 1 }, { key: 'submitted', n: 1 }]);
    expect(r.bySource).toEqual([{ key: 'direct', n: 2 }, { key: 'event', n: 1 }, { key: 'matchmaker', n: 1 }]);
    // The confidential referral from Alpha to Beta is not counted against either name.
    expect(r.topReferrers).toEqual([{ key: `Referral Alpha ${n}`, n: 2 }, { key: `Referral Beta ${n}`, n: 1 }]);
    expect(r.topReceivers).toEqual([{ key: `Referral Gamma ${n}`, n: 2 }, { key: `Referral Beta ${n}`, n: 1 }]);
    expect(r.newMembersCredited).toEqual({ credited: 1, revoked: 0 });
    expect(r.referrals.map((x: any) => x.id)).toEqual([ids.r4, ids.r3, ids.r2, ids.r1]);
    expect(r.referrals.find((x: any) => x.id === ids.r2)).toMatchObject({ stage: 'completed', source: 'event', estimatedValueCents: 250000, confidential: false,
      from: { name: `Referral Alpha ${n}` }, to: { name: `Referral Gamma ${n}` }, createdAt: `${year}-05-10T15:00:00.000Z` });
    const april = (await get(membership, `${year}-04`)).json();
    expect(april.referrals.map((x: any) => x.id)).toEqual([ids.r0]);
  });

  it('never shows the prospect or summary, hides names on confidential referrals, and lists stale open referrals from any month', async () => {
    const body = (await get(admin, month)).body;
    expect(body).not.toContain(`Prospect r1 ${n}`);
    expect(body).not.toContain(`Summary r2 ${n}`);
    const r = JSON.parse(body);
    expect(r.referrals.find((x: any) => x.id === ids.r4)).toMatchObject({ confidential: true, from: null, to: null, stage: 'meeting_scheduled' });
    const stale = r.stale.map((x: any) => x.id);
    expect(stale).toContain(ids.old);
    expect(stale).not.toContain(ids.fresh);
    expect(stale).not.toContain(ids.r1);
    expect(r.stale.find((x: any) => x.id === ids.old)).toMatchObject({ stage: 'contact_established', from: { name: `Referral Beta ${n}` }, to: { name: `Referral Alpha ${n}` } });
    expect(r.totals.stale).toBeGreaterThanOrEqual(1);
  });
});
