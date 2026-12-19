// RR-196 (click test W-02) and RR-199 (sponsor plan item 9). W-02: pages show office controls only to people who hold the permission,
// using GET /v1/auth/permissions; the server still checks every action. Item 9: sponsor placement text gets a wording check that points
// at price, comparative, endorsement and call-to-buy words (Treas. Reg. 1.513-4(c)(2)(v)) before the office approves it. It never blocks.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { wordingCheck } from '../src/lib/acknowledgment.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Office Controls Member'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

describe('Office controls by permission', () => {
  it('tells an administrator which office permissions the session holds', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/v1/auth/permissions?perms=committees.manage,awards.manage,groupbuy.manage,policy.manage', headers: admin.auth });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().perms).toEqual({ 'committees.manage': true, 'awards.manage': true, 'groupbuy.manage': true, 'policy.manage': true });
  });
  it('an ordinary member holds none of them, and signed-out callers are refused', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/v1/auth/permissions?perms=committees.manage,ads.manage', headers: m.user.auth });
    expect(r.statusCode).toBe(200);
    expect(Object.values(r.json().perms)).toEqual([false, false]);
    expect((await t.app.inject({ method: 'GET', url: '/v1/auth/permissions?perms=ads.manage' })).statusCode).toBe(401);
    expect((await t.app.inject({ method: 'GET', url: '/v1/auth/permissions?perms=DROP%20TABLE', headers: m.user.auth })).statusCode).toBe(400);
  });
});

describe('Sponsor placement wording check', () => {
  it('points at price, comparative, endorsement and call-to-buy words', () => {
    const f = wordingCheck('The best roofer in Dallas', '20% off this month. Recommended by THE NET. Call now!');
    expect(f.map(x => x.kind).sort()).toEqual(['comparative', 'endorsement', 'inducement', 'price']);
    expect(f.find(x => x.kind === 'price')!.words).toContain('20%');
    expect(wordingCheck('Acme Roofing', 'Roof repair and replacement across Dallas–Fort Worth since 1998.')).toEqual([]);
  });
  it('the placement list and the request answer carry the check, and the placement can still be submitted', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/v1/governance/ads', headers: admin.auth, payload: { sponsorName: 'Wording Check Co', slot: 'directory_footer',
      headline: 'Lowest price roofs in DFW', body: 'Save $500, book today.', targetUrl: 'https://example.org/roofs', startsOn: day(1), endsOn: day(10) } });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().wordingCheck.map((x: any) => x.kind).sort()).toEqual(['inducement', 'price']);
    const list = await t.app.inject({ method: 'GET', url: '/v1/governance/ads', headers: admin.auth });
    const mine = list.json().ads.find((a: any) => a.id === r.json().id);
    expect(mine.wordingCheck.length).toBe(2);
    await t.db.system(s => s.query('delete from ad_placements where id = $1', [r.json().id]));
  });
});
