import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let admin2: User; let a: M; let b: M; let c: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/governance' + url, headers: u ? u.auth : {}, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  admin2 = await makeAdmin(t, 'programs_admin');
  a = await makeActiveMember(t, admin, 'Alpha Board');
  b = await makeActiveMember(t, admin, 'Beta Board');
  c = await makeActiveMember(t, admin, 'Gamma Member');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('board portal', () => {
  let motion = '';
  it('is closed to members without a seat', async () => {
    expect((await inj(c.user, 'GET', '/board')).statusCode).toBe(403);
    for (const m of [a, b]) expect((await inj(admin, 'PUT', `/board/seats/${m.user.id}`, { title: 'Director' })).statusCode).toBe(200);
    expect((await inj(a.user, 'GET', '/board')).json().seats).toHaveLength(2);
  });
  it('secret ballots keep who voted apart from how, and results need quorum and certification', async () => {
    expect((await inj(admin, 'POST', '/board/motions', { text: 'Adopt the 2027 budget', method: 'secret', quorum: 3 })).json().error).toBe('quorum_too_high');
    expect((await inj(admin, 'POST', '/board/motions', { text: 'Seat a non-member', method: 'secret', quorum: 1, voters: [c.user.id] })).json().error).toBe('not_on_board');
    motion = (await inj(admin, 'POST', '/board/motions', { text: 'Adopt the 2027 budget', method: 'secret', quorum: 2 })).json().id;
    expect((await inj(a.user, 'POST', `/board/motions/${motion}/vote`, { choice: 'yes' })).json().error).toBe('voting_closed');
    await inj(admin, 'POST', `/board/motions/${motion}/open`);
    expect((await inj(c.user, 'POST', `/board/motions/${motion}/vote`, { choice: 'yes' })).statusCode).toBe(404); // hidden from non-board members
    expect((await inj(a.user, 'POST', `/board/motions/${motion}/vote`, { choice: 'yes' })).statusCode).toBe(200);
    expect((await inj(a.user, 'POST', `/board/motions/${motion}/vote`, { choice: 'no' })).json().error).toBe('already_voted');
    const view = (await inj(b.user, 'GET', '/board')).json().motions.find((m: any) => m.id === motion);
    expect(view.tally).toMatchObject({ cast_count: 1, yes: 1 });
    expect(view.roll).toBeNull();
    // No one, not even an administrator, can read ballot rows.
    const raw = await t.db.tx({ userId: admin.id, associationId: (await t.db.system(s => s.query(`select id from associations where slug='the-net'`))).rows[0].id, mfa: true } as any, s => s.query('select count(*)::int n from motion_ballots'));
    expect(raw.rows[0].n).toBe(0);
    await inj(b.user, 'POST', `/board/motions/${motion}/vote`, { choice: 'recuse' });
    const closed = (await inj(admin, 'POST', `/board/motions/${motion}/close`)).json();
    expect(closed.result).toBe('no_quorum');
    expect((await inj(admin, 'POST', `/board/motions/${motion}/certify`)).json()).toMatchObject({ ok: true, result: 'no_quorum' });
    expect((await inj(admin, 'POST', `/board/motions/${motion}/certify`)).statusCode).toBe(400);
  });
  it('roll call shows each vote once voting closes', async () => {
    const m = (await inj(admin, 'POST', '/board/motions', { text: 'Approve the minutes', method: 'roll_call', quorum: 2, majority: 'two_thirds' })).json().id;
    await inj(admin, 'POST', `/board/motions/${m}/open`);
    await inj(a.user, 'POST', `/board/motions/${m}/vote`, { choice: 'yes' });
    await inj(b.user, 'POST', `/board/motions/${m}/vote`, { choice: 'yes' });
    expect((await inj(admin, 'POST', `/board/motions/${m}/close`)).json().result).toBe('passed');
    expect((await inj(a.user, 'GET', '/board')).json().motions.find((x: any) => x.id === m).roll).toHaveLength(2);
  });
});

describe('committees', () => {
  it('records are open to committee members only', async () => {
    const cm = (await inj(admin, 'POST', '/committees', { name: 'Membership committee', charter: 'Reviews outreach and retention.', chairUserId: c.user.id })).json().id;
    expect((await inj(c.user, 'POST', `/committees/${cm}/records`, { kind: 'minutes', title: 'January meeting', body: 'Reviewed three applications.' })).statusCode).toBe(201);
    expect((await inj(b.user, 'GET', `/committees/${cm}/records`)).statusCode).toBe(200); // board members can read
    const outsider = await makeActiveMember(t, admin, 'Delta Outsider');
    expect((await inj(outsider.user, 'GET', `/committees/${cm}/records`)).statusCode).toBe(403);
    expect((await inj(outsider.user, 'GET', '/committees')).json().committees[0].members[0]).toMatchObject({ role: 'chair' });
  });
});

describe('recognition', () => {
  it('blocks self-nomination, keeps nominators off the decision, and waits for honoree consent', async () => {
    const aw = (await inj(admin, 'POST', '/awards', { category: 'Top Business Connector', title: 'Top Connector, first quarter', criteria: 'Most accepted referrals with closed business.', period: '2027 Q1' })).json().id;
    expect((await inj(a.user, 'POST', `/awards/${aw}/nominate`, { nomineeUserId: a.user.id, reason: 'I made a lot of introductions this quarter.' })).json().error).toBe('self_nomination');
    expect((await inj(a.user, 'POST', `/awards/${aw}/nominate`, { nomineeUserId: b.user.id, reason: 'Beta sent four referrals that closed this quarter.' })).statusCode).toBe(201);
    await inj(admin2, 'POST', `/awards/${aw}/conflict`, { note: 'Business partner' });
    expect((await inj(admin2, 'POST', `/awards/${aw}/decide`, { honoreeUserId: b.user.id, reason: 'Highest closed referrals.' })).json().error).toBe('conflict_declared');
    expect((await inj(admin, 'POST', `/awards/${aw}/decide`, { honoreeUserId: c.user.id, reason: 'Not nominated at all.' })).json().error).toBe('not_nominated');
    expect((await inj(admin, 'POST', `/awards/${aw}/decide`, { honoreeUserId: b.user.id, reason: 'Highest closed referrals.' })).statusCode).toBe(200);
    expect((await inj(c.user, 'GET', '/awards')).json().awards.find((x: any) => x.id === aw).honoree).toBeNull();
    expect((await inj(b.user, 'GET', '/awards')).json().awards.find((x: any) => x.id === aw).needsMyConsent).toBe(true);
    await inj(b.user, 'POST', `/awards/${aw}/consent`, { public: true });
    expect((await inj(c.user, 'GET', '/awards')).json().awards.find((x: any) => x.id === aw).honoree).toBe('Beta Board Owner');
  });
});

describe('credentials', () => {
  it('numbers stay private and a different reviewer verifies', async () => {
    const cr = (await inj(a.user, 'POST', '/credentials', { businessId: a.business.id, kind: 'Contractor license', issuer: 'City of Dallas', jurisdiction: 'Dallas, Texas', scope: 'Commercial contractor', number: 'TX-55-1234', expiresOn: '2030-01-01', showOnProfile: true })).json().id;
    const own = (await inj(a.user, 'GET', `/credentials?businessId=${a.business.id}`)).json().credentials[0];
    expect(own).toMatchObject({ numberLast4: '1234', status: 'submitted' });
    expect((await inj(a.user, 'GET', `/credentials/${cr}/number`)).json().number).toBe('TX-55-1234');
    expect((await inj(c.user, 'GET', `/credentials?businessId=${a.business.id}`)).json().credentials).toHaveLength(0);
    expect((await inj(c.user, 'GET', `/credentials/${cr}/number`)).statusCode).toBe(404);
    expect((await inj(admin2, 'POST', `/credentials/${cr}/review`, { decision: 'verified', method: 'issuer_lookup', note: 'Checked the city license lookup.' })).statusCode).toBe(200);
    const seen = (await inj(c.user, 'GET', `/credentials?businessId=${a.business.id}`)).json().credentials[0];
    expect(seen).toMatchObject({ status: 'verified', numberLast4: null });
  });
});

describe('government affairs', () => {
  it('shows a position only after leadership approves it', async () => {
    await inj(c.user, 'PUT', '/policy/follow', { topics: ['permits'] });
    const p = (await inj(admin, 'POST', '/policy', { jurisdiction: 'City of Dallas', ident: 'Ord. 32-101', title: 'Permit fee schedule update', stage: 'Public hearing',
      officialUrl: 'https://dallascityhall.com/example', summary: 'Raises building permit fees for commercial projects.', topics: ['permits'], position: 'Support with a small business exemption.' })).json().id;
    expect((await inj(c.user, 'GET', '/policy')).json().items.find((x: any) => x.id === p).position).toBeNull();
    await inj(admin2, 'POST', `/policy/${p}/approve-position`);
    expect((await inj(c.user, 'GET', '/policy')).json().items.find((x: any) => x.id === p).position).toBe('Support with a small business exemption.');
    const n = await t.app.inject({ method: 'GET', url: '/v1/notifications', headers: c.user.auth });
    expect(JSON.stringify(n.json())).toContain('Ord. 32-101');
  });
});

describe('group buying', () => {
  it('keeps quantities private and ends with no charge below the supplier minimum', async () => {
    const g = (await inj(admin, 'POST', '/group-buys', { title: 'Shingles bulk order', item: 'Architectural shingles', unit: 'bundles' })).json().id;
    await inj(a.user, 'PUT', `/group-buys/${g}/interest`, { businessId: a.business.id, qty: 40 });
    await inj(b.user, 'PUT', `/group-buys/${g}/interest`, { businessId: b.business.id, qty: 20 });
    const seen = (await inj(c.user, 'GET', '/group-buys')).json().groupBuys.find((x: any) => x.id === g);
    expect(seen.currentTotal).toBeUndefined();
    expect((await inj(admin, 'POST', `/group-buys/${g}/publish-total`)).json().total).toBe(60);
    const big = (await inj(admin, 'POST', `/group-buys/${g}/offers`, { supplier: 'Supply Co', unitPriceCents: 3200, minQty: 100, deliveryTerms: 'Delivered to each site' })).json().id;
    expect((await inj(admin, 'POST', `/group-buys/${g}/final`, { offerId: big })).json()).toMatchObject({ status: 'cancelled', reason: 'below_minimum' });
  });
});

describe('ads', () => {
  it('need review, carry a Sponsored label and count clicks only', async () => {
    const ad = (await inj(a.user, 'POST', '/ads', { sponsorName: 'Alpha Board', businessId: a.business.id, slot: 'home', headline: 'Roof inspections this month', targetUrl: 'https://example.com/alpha', startsOn: '2026-01-01', endsOn: '2030-01-01' })).json().id;
    // Other test files place approved home ads at the same time, so look only at this test's own ad (RR-109, same race as RR-105).
    const mine = (x: any) => x.id === ad;
    expect((await inj(null, 'GET', '/ads?slot=home')).json().ads.filter(mine)).toHaveLength(0);
    expect((await inj(a.user, 'POST', `/ads/${ad}/review`, { decision: 'approved' })).statusCode).toBe(403);
    await inj(admin, 'POST', `/ads/${ad}/review`, { decision: 'approved' });
    const live = (await inj(null, 'GET', '/ads?slot=home')).json();
    expect(live.label).toBe('Sponsored');
    const own = live.ads.filter(mine); expect(own).toHaveLength(1);
    const click = await t.app.inject({ method: 'GET', url: own[0].clickUrl });
    expect(click.statusCode).toBe(302);
    await t.app.inject({ method: 'GET', url: own[0].clickUrl });
    expect((await inj(a.user, 'GET', '/ads')).json().ads.find((x: any) => x.id === ad).clicks).toBe(1);
  });
});

describe('association ledger', () => {
  it('figures the fee only on accepted terms, eligible receipts and after the waiver', async () => {
    expect((await inj(a.user, 'POST', '/ledger', { entryDate: '2027-02-03', kind: 'receipt', category: 'dues', amountCents: 10000 })).statusCode).toBe(403);
    await inj(admin, 'PUT', '/ledger/basis', { ratePct: 10, eligible: ['dues'], reason: 'Initial terms for testing' });
    await inj(admin, 'POST', '/ledger', { entryDate: '2099-02-03', kind: 'receipt', category: 'dues', amountCents: 50000 });
    await inj(admin, 'POST', '/ledger', { entryDate: '2099-02-04', kind: 'receipt', category: 'events', amountCents: 9999 });
    await inj(admin, 'POST', '/ledger', { entryDate: '2099-02-10', kind: 'refund', category: 'dues', amountCents: 10000, originalDate: '2099-02-03' });
    const s = (await inj(admin, 'GET', '/ledger/statement?month=2099-02')).json();
    expect(s).toMatchObject({ gross: 50000, refunds: 10000, excluded: 9999, net: 40000, fee: 0, termsAccepted: false });
  });
});
