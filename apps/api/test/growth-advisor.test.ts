// EI-16 Growth Advisor: findings from the business's own records with evidence, missed opportunities, specific actions and a weekly plan.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let outsider: User; let assoc: string;
const get = (u: User, biz: string) => t.app.inject({ method: 'GET', url: `/v1/growth-advisor?businessId=${biz}`, headers: u.auth });

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Ga Alpha Roofing'); b = await makeActiveMember(t, admin, 'Ga Beta Bookkeeping'); outsider = await register(t, 'Ga Outsider');
  assoc = (await t.db.system(s => s.query('select association_id x from businesses where id = $1', [a.business.id]))).rows[0].x;
});
afterAll(async () => {
  await t.db.system(async s => { await s.query('delete from revenue_reports where business_id = $1', [a.business.id]); await s.query('delete from referrals where receiving_business_id = $1', [a.business.id]); });
  await t.app.close(); await t.db.close();
});

describe('EI-16 Growth Advisor', () => {
  it('only people on the business can open its advisor', async () => {
    expect((await get(outsider, a.business.id)).statusCode).toBe(403);
    expect((await get(b.user, a.business.id)).statusCode).toBe(403);
  });

  it('with no activity, every finding says so with zeros and its evidence, and nothing is invented', async () => {
    const r = (await get(a.user, a.business.id)).json();
    const keys = r.findings.map((f: any) => f.key);
    expect(keys).toEqual(['referral_conversion', 'unanswered_inquiries', 'crm_followups', 'inactive_relationships', 'social_engagement', 'product_listings', 'service_inquiries', 'event_participation', 'spotlight', 'matchmaker', 'revenue_trend', 'membership']);
    for (const f of r.findings) { expect(f.evidence.length).toBeGreaterThan(10); expect(f.finding.length).toBeGreaterThan(3); }
    expect(r.findings.find((f: any) => f.key === 'referral_conversion').finding).toBe('No referrals received in the last 180 days');
    expect(r.findings.find((f: any) => f.key === 'revenue_trend').finding).toBe('$0.00 reported this month so far, $0.00 last month');
    expect(r.method).toMatch(/no outside AI service/);
    expect(r.plan.length).toBeGreaterThan(0);
  });

  it('records drive findings, missed opportunities, actions with links and the weekly plan', async () => {
    await t.db.system(async s => {
      await s.query(`insert into referrals(association_id, referring_business_id, referring_user_id, receiving_business_id, prospect_label, summary, dedupe_key, stage) values
        ($1,$2,$3,$4,'Prospect one','Needs a roof','ga1','submitted'), ($1,$2,$3,$4,'Prospect two','Needs a roof','ga2','completed')`, [assoc, b.business.id, b.user.id, a.business.id]);
      await s.query(`insert into crm_tasks(business_id, title, due_at) values ($1, 'Call back Beta', now() - interval '3 days')`, [a.business.id]);
      await s.query(`insert into revenue_reports(association_id, business_id, from_business_id, amount_cents, earned_on, reported_by) values ($1,$2,$3,50000, current_date - 200, $4), ($1,$2,$3,12345, current_date, $4)`, [assoc, a.business.id, b.business.id, a.user.id]);
    });
    const r = (await get(a.user, a.business.id)).json();
    const f = (k: string) => r.findings.find((x: any) => x.key === k);
    expect(f('referral_conversion').finding).toMatch(/^1 of 2 referrals .* \(50%\)$/);
    expect(f('referral_conversion')).toMatchObject({ action: 'Move your 1 open referral to the next stage', link: '/portal/referrals', missed: true });
    expect(f('crm_followups').finding).toMatch(/^1 CRM task past due/);
    expect(f('crm_followups').missed).toBe(true);
    expect(f('revenue_trend').finding).toMatch(/^\$123\.45 reported this month so far/);
    expect(f('inactive_relationships').finding).toBe('None');
    expect(r.missed.map((x: any) => x.key)).toEqual(expect.arrayContaining(['referral_conversion', 'crm_followups']));
    const planned = r.plan.flatMap((d: any) => d.items.map((i: any) => i.action));
    expect(planned).toContain('Clear the oldest overdue task');
    expect(r.summary).toMatch(/1 of 2 referrals you received in 180 days have closed/);
    // An old relationship with no recent revenue counts as inactive.
    await t.db.system(s => s.query(`delete from revenue_reports where business_id = $1 and earned_on = current_date`, [a.business.id]));
    const r2 = (await get(a.user, a.business.id)).json();
    expect(r2.findings.find((x: any) => x.key === 'inactive_relationships')).toMatchObject({ action: 'Check in with Ga Beta Bookkeeping', missed: true });
  });

  it('counts the business\'s published listings and the inquiries on them', async () => {
    const l = (await t.db.system(s => s.query(`insert into listings(association_id, business_id, kind, name, pricing_mode, price_cents, status, primary_action) values ($1,$2,'service','Roof inspection','fixed',15000,'published','book_now'), ($1,$2,'physical','Shingle kit','fixed',9000,'published','request_information') returning id, kind`, [assoc, a.business.id]))).rows;
    await t.db.system(s => s.query(`insert into listing_inquiries(association_id, listing_id, business_id, from_user_id, kind, message, consent_given) values ($1,$2,$3,$4,'inquiry','When can you come out?', true)`, [assoc, l.find(x => x.kind === 'service').id, a.business.id, b.user.id]));
    const r = (await get(a.user, a.business.id)).json();
    expect(r.findings.find((x: any) => x.key === 'service_inquiries').finding).toBe('1 active service listing, 1 service inquiry in 90 days');
    expect(r.findings.find((x: any) => x.key === 'product_listings').finding).toBe('1 active product listing, 0 product inquiries in 90 days');
    expect(r.findings.find((x: any) => x.key === 'unanswered_inquiries').finding).toBe('None waiting');
  });

  it('links to the latest monthly report for the business once one is built', async () => {
    const period = new Date().toISOString().slice(0, 7);
    expect((await t.app.inject({ method: 'POST', url: '/v1/monthly-reports/generate', headers: admin.auth, payload: { period } })).statusCode).toBe(200);
    const r = (await get(a.user, a.business.id)).json();
    expect(r.monthlyReport).toMatchObject({ period });
  });
});
