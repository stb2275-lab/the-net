// EI-19 industry intelligence for administrators: totals by industry, referrals between industries, collaboration, underrepresented industries,
// recommendations and CSV, for finance.read holders only. Revenue is reported revenue added up as entered; contracts and collections are not tracked.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let editor: User; let a: M; let b: M; let c: M; let assoc: string; let indA: number; let indB: number; let nameA: string; let nameB: string;
const get = (u: User, q: string) => t.app.inject({ method: 'GET', url: '/v1/industry-intelligence' + q, headers: u.auth });
const R = '?period=custom&from=2003-01-01&to=2003-12-31';

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); editor = await makeAdmin(t, 'spotlight_editor');
  // Two industries no other test business uses, so whole-network counts are exact.
  const free = (await t.db.system(s => s.query(`select id, name_en from industries i where not exists (select 1 from businesses b where b.primary_industry_id = i.id) order by id desc limit 2`))).rows;
  [indA, indB] = [free[0].id, free[1].id]; [nameA, nameB] = [free[0].name_en, free[1].name_en];
  a = await makeActiveMember(t, admin, 'Intel Alpha'); b = await makeActiveMember(t, admin, 'Intel Beta'); c = await makeActiveMember(t, admin, 'Intel Gamma');
  assoc = (await t.db.system(s => s.query('select association_id x from businesses where id = $1', [a.business.id]))).rows[0].x;
  await t.db.system(async s => {
    await s.query('update businesses set primary_industry_id = $2, city = $3 where id = $1', [a.business.id, indA, 'Plano']);
    await s.query('update businesses set primary_industry_id = $2, city = $3 where id = $1', [b.business.id, indA, 'Plano']);
    await s.query('update businesses set primary_industry_id = $2, city = $3 where id = $1', [c.business.id, indB, 'Frisco']);
    await s.query(`insert into revenue_reports(association_id, business_id, from_business_id, amount_cents, earned_on, reported_by) values
      ($1,$2,$3,40000,'2003-03-01',$4), ($1,$2,$3,20000,'2003-04-01',$4)`, [assoc, a.business.id, c.business.id, a.user.id]);
    await s.query(`insert into revenue_reports(association_id, business_id, from_business_id, amount_cents, earned_on, reported_by) values
      ($1,$2,$3,9000,'2003-05-01',$4)`, [assoc, c.business.id, a.business.id, c.user.id]);
    await s.query(`insert into referrals(association_id, referring_business_id, referring_user_id, receiving_business_id, prospect_label, summary, dedupe_key, created_at) values
      ($1,$2,$3,$4,'P','Needs help','ii1','2003-02-02 18:00Z'), ($1,$2,$3,$4,'P','Needs help','ii2','2003-02-03 18:00Z'), ($1,$5,$6,$2,'P','Needs help','ii3','2003-02-04 18:00Z')`,
      [assoc, a.business.id, a.user.id, c.business.id, b.business.id, b.user.id]);
    await s.query(`insert into gov_bids(association_id, business_id, user_id, title, agency, status, award_value_cents, updated_at) values ($1,$2,$3,'Parks roofing','City of Plano','awarded',500000,'2003-06-01 18:00Z')`, [assoc, c.business.id, c.user.id]);
  });
});
afterAll(async () => {
  await t.db.system(async s => {
    await s.query('delete from revenue_reports where business_id = any($1)', [[a.business.id, b.business.id, c.business.id]]);
    await s.query('delete from referrals where referring_business_id = any($1)', [[a.business.id, b.business.id, c.business.id]]);
    await s.query('delete from gov_bids where business_id = $1', [c.business.id]);
    await s.query('update businesses set primary_industry_id = (select id from industries where slug = $2) where id = any($1)', [[a.business.id, b.business.id, c.business.id], 'construction']);
  });
  await t.app.close(); await t.db.close();
});

describe('Industry intelligence', () => {
  it('is for finance.read holders only', async () => {
    expect((await get(editor, R)).statusCode).toBe(403);
    expect((await get(a.user, R)).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: '/v1/industry-intelligence/csv' + R, headers: a.user.auth })).statusCode).toBe(403);
  });

  it('reports each industry\'s businesses, revenue, average, referrals, awards, and the pairs and recommendations', async () => {
    const r = (await get(admin, R)).json();
    expect(r.period).toMatchObject({ from: '2003-01-01', to: '2003-12-31' });
    const A = r.industries.find((i: any) => i.id === indA), B = r.industries.find((i: any) => i.id === indB);
    expect(A).toMatchObject({ name: nameA, active: 2, revenueCents: 60000, revenueReports: 2, averageTransactionCents: 30000, referralsOut: 3, referralsIn: 1, govAwards: 0 });
    expect(B).toMatchObject({ name: nameB, active: 1, revenueCents: 9000, revenueReports: 1, averageTransactionCents: 9000, referralsOut: 0, referralsIn: 2, govAwards: 1, govAwardCents: 500000 });
    expect(r.referralPairs).toEqual(expect.arrayContaining([{ from: nameA, to: nameB, referrals: 2 }, { from: nameA, to: nameA, referrals: 1 }]));
    const pair = r.collaboration.find((p: any) => [p.a, p.b].sort().join() === [nameA, nameB].sort().join());
    expect(pair).toMatchObject({ referrals: 2, revenueReports: 3, revenueCents: 69000 });
    expect(r.underrepresented.find((u: any) => u.name === nameB)).toEqual({ name: nameB, active: 1, referralsIn: 2 });
    expect(r.underrepresented.find((u: any) => u.name === nameA)).toMatchObject({ active: 2 });
    expect(r.recommendations.find((x: any) => x.text === `Invite more ${nameB} businesses`).evidence).toMatch(/members sent 2 referrals into this industry/);
    expect(r.cities.find((x: any) => x.city === 'Plano').active).toBeGreaterThanOrEqual(2);
    expect(r.notTracked).toEqual(['Confirmed contracts by industry', 'Collected revenue by industry']);
    expect(r.method).toMatch(/information only/);
    expect(r.totals.revenueCents).toBeGreaterThanOrEqual(69000);
    // A range outside the records shows zero and Not available, not made-up figures.
    const empty = (await get(admin, '?period=custom&from=2002-01-01&to=2002-01-31')).json().industries.find((i: any) => i.id === indA);
    expect(empty).toMatchObject({ revenueCents: 0, averageTransactionCents: null, referralsOut: 0 });
  });

  it('downloads the table as CSV', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/v1/industry-intelligence/csv' + R, headers: admin.auth });
    expect(r.statusCode).toBe(200); expect(r.headers['content-disposition']).toContain('industry-intelligence-2003-01-01-2003-12-31.csv');
    const line = r.body.split('\r\n').find(l => l.startsWith(nameB.includes(',') ? `"${nameB}"` : nameB + ','))!;
    expect(line).toContain(',90.00,1,90.00,0,2,');
    expect(line).toContain(',1,5000.00,');
  });
});
