// EI-17 network-wide Member-to-Member Revenue for administrators, with filters by city, state, country, chapter, business category, industry,
// verification status and member tenure, retention and cancellation, geography, drill-down by business and CSV. finance.read only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let editor: User; let a: M; let b: M; let c: M; let assoc: string; let chap: string; let cat: number; let sub: number;
const get = (u: User, q: string) => t.app.inject({ method: 'GET', url: '/v1/network-revenue' + q, headers: u.auth });
const R = '?period=custom&from=2004-01-01&to=2004-12-31';
const CITY = 'Netrevtown';

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); editor = await makeAdmin(t, 'spotlight_editor');
  a = await makeActiveMember(t, admin, 'NetRev Alpha'); b = await makeActiveMember(t, admin, 'NetRev Beta'); c = await makeActiveMember(t, admin, 'NetRev Gamma');
  assoc = (await t.db.system(s => s.query('select association_id x from businesses where id = $1', [a.business.id]))).rows[0].x;
  const ind = (await t.db.system(s => s.query("select id, parent_id from industries where parent_id is not null and parent_id <> (select id from industries where slug = 'construction') order by id limit 1"))).rows[0];
  sub = ind.id; cat = ind.parent_id;
  await t.db.system(async s => {
    await s.query(`update businesses set city = $2, region = 'OK', country = 'US', primary_industry_id = $3, verification_status = 'verified' where id = $1`, [a.business.id, CITY, sub]);
    await s.query(`update businesses set city = $2, region = 'OK', country = 'US', verification_status = 'unverified' where id = $1`, [b.business.id, CITY]);
    await s.query(`update businesses set city = $2, region = 'OK', country = 'US' where id = $1`, [c.business.id, CITY]);
    // Alpha has been a member since 2003; Gamma started in 2003 and ended in March 2004.
    await s.query(`update memberships set started_at = '2003-01-15 18:00Z' where business_id = $1`, [a.business.id]);
    await s.query(`update memberships set started_at = '2004-10-01 18:00Z' where business_id = $1`, [b.business.id]);
    await s.query(`update memberships set started_at = '2003-02-01 18:00Z', status = 'canceled', canceled_at = '2004-03-10 18:00Z' where business_id = $1`, [c.business.id]);
    await s.query(`insert into revenue_reports(association_id, business_id, from_business_id, amount_cents, earned_on, reported_by) values
      ($1,$2,$3,30000,'2004-02-01',$5), ($1,$2,$3,10000,'2004-05-01',$5), ($1,$4,$2,8000,'2004-11-01',$6), ($1,$2,$3,77700,'2005-01-01',$5)`, [assoc, a.business.id, b.business.id, c.business.id, a.user.id, c.user.id]);
    chap = (await s.query(`insert into chapters(association_id, name, lead_user_id, created_by) values ($1,'NetRev Chapter',$2,$2) returning id`, [assoc, a.user.id])).rows[0].id;
    await s.query('insert into chapter_members(chapter_id, business_id, joined_by) values ($1,$2,$3)', [chap, a.business.id, a.user.id]);
  });
});
afterAll(async () => {
  await t.db.system(async s => {
    await s.query('delete from revenue_reports where business_id = any($1)', [[a.business.id, b.business.id, c.business.id]]);
    await s.query('delete from chapter_members where chapter_id = $1', [chap]); await s.query('delete from chapters where id = $1', [chap]);
    await s.query(`update businesses set city = 'Dallas', region = 'TX', primary_industry_id = (select id from industries where slug = 'construction') where id = any($1)`, [[a.business.id, b.business.id, c.business.id]]);
  });
  await t.app.close(); await t.db.close();
});

describe('Network revenue for administrators', () => {
  it('is for finance.read holders only', async () => {
    expect((await get(editor, R)).statusCode).toBe(403);
    expect((await get(a.user, R)).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: '/v1/network-revenue/csv' + R, headers: a.user.auth })).statusCode).toBe(403);
  });

  it('adds up the filtered businesses with averages, recurring business, retention, cancellation, geography and drill-down', async () => {
    const r = (await get(admin, `${R}&city=${CITY}`)).json();
    expect(r.summary).toMatchObject({ revenueCents: 48000, reports: 3, reportingBusinesses: 2, averageTransactionCents: 16000, active: 2, averagePerActiveMemberCents: 24000,
      recurringPairs: 1, recurringCents: 40000, atStart: 2, ended: 1, canceledInPeriod: 1, retentionRate: 50, cancellationRate: 50 });
    expect(r.byState).toEqual([{ state: 'OK', active: 2, revenueCents: 48000 }]);
    expect(r.byCity).toEqual([{ city: CITY, state: 'OK', active: 2 }]);
    expect(r.businesses.map((x: any) => [x.name, x.reports, x.revenueCents])).toEqual([['NetRev Alpha', 2, 40000], ['NetRev Gamma', 1, 8000]]);
    expect(r.notAvailable[0]).toMatch(/transaction source/);
    expect(r.options.tenure.map((x: any) => x.label)).toEqual(['Under 6 months', '6 to 12 months', '1 to 2 years', 'Over 2 years']);
    expect(r.options.chapters.find((x: any) => x.id === chap).name).toBe('NetRev Chapter');
  });

  it('each filter narrows to the matching reporting businesses', async () => {
    const s = async (q: string) => (await get(admin, `${R}&city=${CITY}${q}`)).json().summary;
    expect((await s(`&chapter=${chap}`))).toMatchObject({ revenueCents: 40000, active: 1 });
    expect((await s('&verification=verified'))).toMatchObject({ revenueCents: 40000, active: 1 });
    expect((await s(`&industry=${sub}`))).toMatchObject({ revenueCents: 40000 });
    expect((await s(`&category=${cat}`)).revenueCents).toBe(40000);
    expect((await s('&tenure=1_2y'))).toMatchObject({ revenueCents: 48000, active: 1 });
    expect((await s('&tenure=under_6m'))).toMatchObject({ revenueCents: 0, active: 1, averageTransactionCents: null });
    expect((await s('&state=ok&country=us')).revenueCents).toBe(48000);
    expect((await s('&state=TX')).revenueCents).toBe(0);
    expect((await get(admin, `${R}&verification=bogus`)).statusCode).toBe(400);
  });

  it('downloads the business drill-down as CSV', async () => {
    const r = await t.app.inject({ method: 'GET', url: `/v1/network-revenue/csv${R}&city=${CITY}`, headers: admin.auth });
    expect(r.statusCode).toBe(200);
    expect(r.body.split('\r\n').slice(0, 3)).toEqual(['Business,City,State,Industry,Reports,Revenue reported', expect.stringMatching(/^NetRev Alpha,Netrevtown,OK,.*,2,400\.00$/), expect.stringMatching(/^NetRev Gamma,Netrevtown,OK,.*,1,80\.00$/)]);
  });
});
