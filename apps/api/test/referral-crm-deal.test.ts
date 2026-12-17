// RR-88 (S25-0259): a referral sent to a member business opens one deal in that business's CRM (Referrals pipeline, source referral)
// that follows the referral: stage, value, the prospect contact once accepted, won when it closes as business, lost when declined,
// lost or withdrawn. The referring business gets no deal from it; the backfill makes no second deal.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, 'Referral Deal Sender'); b = await makeActiveMember(t, admin, 'Referral Deal Receiver'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const deals = async (m: M) => (await inj(m.user, 'GET', `/crm/${m.business.id}/opportunities`)).json().opportunities as any[];
const send = async (label: string, extra: Record<string, unknown> = {}) => {
  const r = await inj(a.user, 'POST', '/referrals', { fromBusinessId: a.business.id, toBusinessId: b.business.id, prospectLabel: label, summary: 'Needs a new roof before spring', ...extra });
  expect(r.statusCode).toBe(201); return r.json() as { id: string; number: string };
};
const stage = (id: string, s: string, extra: Record<string, unknown> = {}, u = b.user) => inj(u, 'POST', `/referrals/${id}/stage`, { stage: s, ...extra });

describe('Referral deals in the CRM', () => {
  it('the deal helpers cannot be called directly by the app role, only through the triggers', async () => {
    const assoc = (await t.db.system(s => s.query('select association_id x from businesses where id = $1', [a.business.id]))).rows[0].x;
    for (const sql of ['select app.referral_deal_for(r) from referrals r limit 1', 'select app.bid_deal_for(g) from gov_bids g limit 1', 'select app.grant_deal_for(g) from grant_projects g limit 1',
      `select app.crm_track_deal($1, 'bids', 'Bids', '[]'::jsonb, 'gov_bid_id', gen_random_uuid(), null, 'x', null, null, 'found', 'open', null)`])
      await expect(t.db.tx({ userId: a.user.id, mfa: false, associationId: assoc }, s => s.query(sql, sql.includes('$1') ? [b.business.id] : []))).rejects.toThrow(/permission denied/);
  });

  it('a referral opens a Referrals deal for the receiver that follows it to closed as business', async () => {
    const r = await send('Lone Star Bakery', { estimatedValueCents: 1500000, followUpDate: '2027-02-01', prospectContact: 'owner@lonestar.example 214-555-0100', prospectPermission: true });
    let d = (await deals(b)).find(x => x.trackedReferralId === r.id);
    expect(d).toMatchObject({ name: `${r.number}: Lone Star Bakery (from Referral Deal Sender)`, stage: 'received', status: 'open', valueCents: 1500000, probability: 10, source: 'referral', referralId: r.id, contactId: null });
    expect(String(d.expectedClose).slice(0, 10)).toBe('2027-02-01');
    const pipes = (await inj(b.user, 'GET', `/crm/${b.business.id}/pipelines`)).json().pipelines;
    expect(pipes.find((p: any) => p.id === d.pipelineId)).toMatchObject({ kind: 'custom', name: 'Referrals' });
    expect((await deals(a)).filter(x => x.trackedReferralId === r.id)).toHaveLength(0);
    expect((await stage(r.id, 'accepted')).statusCode).toBe(200);
    d = (await deals(b)).find(x => x.trackedReferralId === r.id);
    expect(d).toMatchObject({ stage: 'accepted', status: 'open', probability: 20 });
    const c = (await inj(b.user, 'GET', `/crm/${b.business.id}/contacts/${d.contactId}`)).json().contact;
    expect(c).toMatchObject({ firstName: 'Lone Star Bakery', email: 'owner@lonestar.example', source: 'referral' });
    await stage(r.id, 'meeting_scheduled');
    expect((await deals(b)).find(x => x.trackedReferralId === r.id)).toMatchObject({ stage: 'meeting_scheduled', probability: 50 });
    await stage(r.id, 'contract_executed');
    d = (await deals(b)).find(x => x.trackedReferralId === r.id);
    expect(d).toMatchObject({ stage: 'closed_business', status: 'won', probability: 100 });
    expect(d.wonAt).toBeTruthy();
    await t.db.system(s => s.query('select app.referral_deal_for(r) from referrals r where id = $1', [r.id]));
    expect((await deals(b)).filter(x => x.trackedReferralId === r.id)).toHaveLength(1);
    expect((await deals(b)).filter(x => x.pipelineId === d.pipelineId).length).toBeGreaterThan(0);
  });

  it('declined, lost and withdrawn referrals leave the deal lost with the reason', async () => {
    const r1 = await send('Pecan Grove Dental');
    await stage(r1.id, 'declined', { declineReason: 'Outside our service area' });
    expect((await deals(b)).find(x => x.trackedReferralId === r1.id)).toMatchObject({ stage: 'not_closed', status: 'lost', lossReason: 'Declined: Outside our service area' });
    const r2 = await send('Trinity Print Shop');
    await stage(r2.id, 'accepted'); await stage(r2.id, 'lost');
    expect((await deals(b)).find(x => x.trackedReferralId === r2.id)).toMatchObject({ status: 'lost', lossReason: 'Lost' });
    const r3 = await send('Elm Street Florist');
    expect((await stage(r3.id, 'withdrawn', {}, a.user)).statusCode).toBe(200);
    expect((await deals(b)).find(x => x.trackedReferralId === r3.id)).toMatchObject({ status: 'lost', lossReason: 'Withdrawn by the referring member' });
  });
});
