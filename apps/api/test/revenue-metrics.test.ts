// EI-14 Member-to-Member Revenue metrics by reporting period, the records behind each metric, and CSV downloads.
// Revenue is what members report, added up as entered (Steven 2026-12-17). Invoices and refunds are not tracked and show Not available.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';
import { ensurePipeline } from '../src/routes/v1/crm.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let outsider: User; let assoc: string;
const get = (u: User, q: string) => t.app.inject({ method: 'GET', url: '/v1/revenue-reports/metrics' + q, headers: u.auth });
const ct = async (sql: string) => (await t.db.system(s => s.query(sql))).rows[0].d as string;

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Metric Alpha Plumbing'); b = await makeActiveMember(t, admin, 'Metric Beta Signs'); c = await makeActiveMember(t, admin, 'Metric Gamma Law');
  outsider = await register(t, 'Metric Outsider');
  assoc = (await t.db.system(s => s.query('select association_id x from businesses where id = $1', [a.business.id]))).rows[0].x;
});
afterAll(async () => {
  await t.db.system(async s => {
    await s.query('delete from revenue_reports where business_id = any($1) or from_business_id = any($1)', [[a.business.id, b.business.id, c.business.id]]);
    await s.query('delete from referrals where receiving_business_id = $1 or referring_business_id = $1', [a.business.id]);
    await s.query('delete from crm_opportunities where business_id = $1', [a.business.id]);
  });
  await t.app.close(); await t.db.close();
});

describe('Member-to-Member Revenue metrics', () => {
  it('shows zero or Not available with no records, and only business members can read it', async () => {
    const r = (await get(a.user, `?businessId=${a.business.id}&period=month`)).json();
    const v = (k: string) => r.metrics.find((m: any) => m.key === k);
    expect(v('received').value).toBe(0); expect(v('completed').value).toBe(0);
    expect(v('average').value).toBeNull(); expect(v('outstanding').value).toBeNull(); expect(v('refunded').value).toBeNull();
    expect(v('referral_conversion').value).toBeNull(); expect(v('opportunity_conversion').value).toBeNull();
    expect(r.metrics).toHaveLength(33); // RR-89 added ten activity figures; RR-121 added four.
    for (const m of r.metrics) expect(m.definition.length).toBeGreaterThan(20);
    expect(r.chart).toHaveLength(12);
    expect(r.method).toMatch(/information only/);
    expect(r.periods.map((p: any) => p.label)).toEqual(['Today', 'This week', 'This month', 'This quarter', 'This year', 'Lifetime', 'Custom date range']);
    expect((await get(b.user, `?businessId=${a.business.id}`)).statusCode).toBe(403);
    expect((await get(outsider, `?businessId=${a.business.id}`)).statusCode).toBe(403);
  });

  it('each reporting period uses Central time boundaries, weeks from Monday, and custom ranges are checked', async () => {
    const today = await ct(`select ((now() at time zone 'America/Chicago')::date)::text d`);
    const exp: Record<string, string> = { today, week: await ct(`select date_trunc('week', (now() at time zone 'America/Chicago')::date)::date::text d`),
      month: await ct(`select date_trunc('month', (now() at time zone 'America/Chicago')::date)::date::text d`), quarter: await ct(`select date_trunc('quarter', (now() at time zone 'America/Chicago')::date)::date::text d`),
      year: await ct(`select date_trunc('year', (now() at time zone 'America/Chicago')::date)::date::text d`), lifetime: '2000-01-01' };
    for (const [p, from] of Object.entries(exp)) expect((await get(a.user, `?businessId=${a.business.id}&period=${p}`)).json().period).toMatchObject({ period: p, from, to: today });
    expect((await get(a.user, `?businessId=${a.business.id}&period=custom&from=2026-01-01&to=2026-03-31`)).json().period).toMatchObject({ from: '2026-01-01', to: '2026-03-31', label: '2026-01-01 to 2026-03-31' });
    expect((await get(a.user, `?businessId=${a.business.id}&period=custom&from=2026-04-01&to=2026-03-31`)).statusCode).toBe(400);
    expect((await get(a.user, `?businessId=${a.business.id}&period=custom`)).statusCode).toBe(400);
  });

  it('adds up reports, recurring business, referrals, introductions, conversions and sourced opportunities for the period, with records behind each', async () => {
    await t.db.system(async s => {
      await s.query(`insert into revenue_reports(association_id, business_id, from_business_id, amount_cents, earned_on, reported_by) values
        ($1,$2,$3,30000,'2026-01-10',$5), ($1,$2,$3,10000,'2026-02-12',$5), ($1,$2,$4,20000,'2026-02-20',$5), ($1,$2,$4,99900,'2025-06-01',$5)`, [assoc, a.business.id, b.business.id, c.business.id, a.user.id]);
      await s.query(`insert into revenue_reports(association_id, business_id, from_business_id, amount_cents, earned_on, reported_by) values ($1,$2,$3,7000,'2026-02-01',$4)`, [assoc, b.business.id, a.business.id, b.user.id]);
      await s.query(`insert into referrals(association_id, referring_business_id, referring_user_id, receiving_business_id, prospect_label, summary, dedupe_key, stage, source, created_at) values
        ($1,$2,$3,$4,'P one','Needs pipes','em1','submitted','direct','2026-01-15 18:00Z'), ($1,$2,$3,$4,'P two','Needs pipes','em2','opportunity_qualified','event','2026-01-16 18:00Z'),
        ($1,$2,$3,$4,'P three','Needs pipes','em3','completed','direct','2026-02-16 18:00Z'), ($1,$2,$3,$4,'P four','Needs pipes','em4','completed','direct','2025-02-16 18:00Z')`, [assoc, b.business.id, b.user.id, a.business.id]);
      await s.query(`insert into referrals(association_id, referring_business_id, referring_user_id, receiving_business_id, prospect_label, summary, dedupe_key, stage, created_at) values
        ($1,$2,$3,$4,'P five','Needs a sign','em5','submitted','2026-03-01 18:00Z')`, [assoc, a.business.id, a.user.id, c.business.id]);
      const pipe = await ensurePipeline(s as any, a.business.id, 'prospecting');
      const st = (pipe.stages as { key: string }[])[0]!.key;
      await s.query(`insert into crm_opportunities(business_id, pipeline_id, stage_key, name, status, won_at, source, created_by, created_at, value_cents) values
        ($1,$2,$3,'Won job',  'won', '2026-02-02 18:00Z','event',$4,'2026-01-20 18:00Z', 50000)`, [a.business.id, pipe.id, st, a.user.id]);
      await s.query(`insert into crm_opportunities(business_id, pipeline_id, stage_key, name, status, lost_at, loss_reason, source, created_by, created_at) values
        ($1,$2,$3,'Lost job','lost','2026-02-03 18:00Z','price','spotlight',$4,'2026-01-21 18:00Z')`, [a.business.id, pipe.id, st, a.user.id]);
      await s.query(`insert into crm_opportunities(business_id, pipeline_id, stage_key, name, status, source, created_by, created_at, value_cents) values
        ($1,$2,$3,'Open job','open','matchmaker',$4,'2026-03-05 18:00Z', 25000)`, [a.business.id, pipe.id, st, a.user.id]);
    });
    const q = `?businessId=${a.business.id}&period=custom&from=2026-01-01&to=2026-03-31`;
    const r = (await get(a.user, q)).json();
    const v = (k: string) => r.metrics.find((m: any) => m.key === k);
    expect(v('received').value).toBe(60000); expect(v('completed').value).toBe(3); expect(v('average').value).toBe(20000);
    expect(v('given').value).toBe(7000); expect(v('recurring').value).toBe(1);
    // Click-test W-09: singular wording for one report or one business.
    expect(v('given').detail).toMatch(/^\d+ reports? from \d+ member business(es)?$/);
    expect(v('given').detail).not.toMatch(/\b1 (reports|member businesses)\b/);
    // RR-88: the two open referrals received (P one, P two) are open deals in the receiver's CRM too, with no value entered.
    expect(v('pending')).toMatchObject({ value: 3, detail: '$250.00 open value' });
    expect(v('referrals_received').value).toBe(3); expect(v('referrals_provided').value).toBe(1); expect(v('qualified').value).toBe(2);
    expect(v('referral_conversion')).toMatchObject({ value: 33.3, detail: '1 of 3 referrals' });
    expect(v('opportunity_conversion')).toMatchObject({ value: 50, detail: '1 won of 2 closed' });
    expect(v('event').value).toBe(1); expect(v('spotlight').value).toBe(1); expect(v('matchmaker').value).toBe(1); expect(v('social').value).toBe(0);
    const feb = r.chart.find((x: any) => x.month === '2026-02');
    expect(feb).toEqual({ month: '2026-02', receivedCents: 30000, givenCents: 7000, referralsReceived: 1 });
    expect(r.chart[11].month).toBe('2026-03');

    const recs = (k: string) => t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics/records${q}&metric=${k}`, headers: a.user.auth }).then(x => x.json());
    const rr = await recs('received');
    expect(rr.columns).toEqual(['Date', 'Member business', 'Amount', 'Note']);
    expect(rr.rows.map((x: any) => x[0])).toEqual(['2026-02-20', '2026-02-12', '2026-01-10']);
    expect((await recs('recurring')).rows).toEqual([['Metric Beta Signs', 2, 2, 40000]]);
    const gv = await recs('given');
    expect(gv.rows).toEqual([['2026-02', 1, 7000]]); expect(gv.note).toMatch(/Totals only/);
    expect(JSON.stringify(gv)).not.toContain('Metric Beta Signs');
    expect((await recs('qualified')).rows).toHaveLength(2);
    expect((await recs('outstanding')).note).toMatch(/does not track invoices/);
    expect((await recs('opportunity_conversion')).rows.map((x: any) => x[2])).toEqual(['Lost', 'Won']);
  });

  it('downloads the summary and one metric\'s records as CSV, for members of the business only', async () => {
    const q = `?businessId=${a.business.id}&period=custom&from=2026-01-01&to=2026-03-31`;
    const s = await t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics.csv${q}`, headers: a.user.auth });
    expect(s.statusCode).toBe(200); expect(s.headers['content-type']).toMatch(/text\/csv/);
    expect(s.headers['content-disposition']).toContain('member-to-member-revenue-2026-01-01-2026-03-31.csv');
    const lines = s.body.trim().split('\r\n');
    expect(lines[0]).toBe('Period,From,To,Group,Metric,Value,Detail,Definition'); expect(lines).toHaveLength(34); // RR-89: ten activity rows.
    expect(s.body).toContain('Total business received,600.00'); expect(s.body).toContain('Outstanding invoices,Not available');
    const m = await t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics.csv${q}&metric=received`, headers: a.user.auth });
    expect(m.body.split('\r\n')[1]).toBe('2026-02-20,Metric Gamma Law,20000,');
    expect((await t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics.csv${q}`, headers: b.user.auth })).statusCode).toBe(403);
  });
});
