// Personalized daily business dashboard and weekly business development report (Community Platform Specification A-05).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let visitor: User;
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
const today = new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Dash Alpha Plumbing'); b = await makeActiveMember(t, admin, 'Dash Beta Signs'); c = await makeActiveMember(t, admin, 'Dash Gamma Law');
  await t.db.system(s => s.query(`update businesses set city = 'Dashville' where id = any($1)`, [[a.business.id, b.business.id]]));
  visitor = await register(t, 'Dash Visitor');
});
afterAll(async () => {
  await t.db.system(s => s.query('delete from revenue_reports where business_id = any($1)', [[a.business.id, b.business.id, c.business.id]]));
  await t.app.close(); await t.db.close();
});

describe('Personalized daily dashboard', () => {
  it('starts with real zeros, and only people on the business can open it', async () => {
    const d = (await go(a.user, 'GET', `/dashboard?businessId=${a.business.id}`)).json();
    expect(d.member).toBe(true);
    expect(d.counts).toMatchObject({ unreadMessages: 0, referralsAwaiting: 0, openContracts: 0, newInquiries: 0, outstandingTasks: 0, sharesGiven: 0, featuredBy: 0 });
    expect((await go(c.user, 'GET', `/dashboard?businessId=${a.business.id}`)).statusCode).toBe(403);
    expect((await go(visitor, 'GET', `/dashboard?businessId=${a.business.id}`)).statusCode).toBe(403);
    expect((await go(c.user, 'GET', `/dashboard/weekly?businessId=${a.business.id}`)).statusCode).toBe(403);
  });

  it('shows new business matches in the same city, pending referrals, contract opportunities, collaboration requests and tasks from the member records', async () => {
    const d0 = (await go(a.user, 'GET', `/dashboard?businessId=${a.business.id}`)).json();
    const m = d0.matches.find((x: any) => x.businessId === b.business.id);
    expect(m).toMatchObject({ name: 'Dash Beta Signs', why: expect.stringMatching(/city/i) });
    expect(d0.matches.some((x: any) => x.businessId === c.business.id && x.why === 'Same city, possible referral partner')).toBe(false);

    expect((await go(b.user, 'POST', '/referrals', { fromBusinessId: b.business.id, toBusinessId: a.business.id, prospectLabel: 'Dash prospect', summary: 'Needs a full repipe this month' })).statusCode).toBe(201);
    expect((await go(a.user, 'POST', '/ecosystem/bids', { businessId: a.business.id, title: 'City water line repair', agency: 'City of Dashville', level: 'city', dueAt: new Date(Date.now() + 9 * 86400_000).toISOString() })).statusCode).toBe(201);
    expect((await go(b.user, 'POST', '/social/posts', { kind: 'collaboration', businessId: b.business.id, body: 'Looking for a plumber to co-host a home safety live session' })).statusCode).toBe(201);
    await t.db.system(s => s.query(`insert into crm_tasks(business_id, title, due_at, status) select id, 'Call back the Dash prospect', now() - interval '1 day', 'open' from businesses where id = $1`, [a.business.id]));

    const d = (await go(a.user, 'GET', `/dashboard?businessId=${a.business.id}`)).json();
    expect(d.counts.referralsAwaiting).toBe(1);
    expect(d.referrals[0]).toMatchObject({ incoming: true, needsYou: true, other: 'Dash Beta Signs', stage: 'submitted' });
    expect(d.counts.openContracts).toBe(1);
    expect(d.contracts[0]).toMatchObject({ title: 'City water line repair', agency: 'City of Dashville' });
    expect(d.collaboration.some((p: any) => p.author === 'Dash Beta Signs' && /co-host/.test(p.text))).toBe(true);
    expect(d.counts.outstandingTasks).toBe(1);
    expect(d.tasks[0]).toMatchObject({ title: 'Call back the Dash prospect', kind: 'crm', overdue: true });
    // A member's own collaboration post is not shown back to it as a request.
    const db = (await go(b.user, 'GET', `/dashboard?businessId=${b.business.id}`)).json();
    expect(db.collaboration.some((p: any) => /co-host/.test(p.text))).toBe(false);
    expect(db.referrals[0]).toMatchObject({ incoming: false, needsYou: false, other: 'Dash Alpha Plumbing' });
  });
});

describe('Weekly business development report', () => {
  it('counts the last seven days of actual engagement, introductions and opportunities', async () => {
    await go(a.user, 'POST', '/revenue-reports', { businessId: a.business.id, fromBusinessId: b.business.id, amountCents: 125000, earnedOn: today });
    const w = (await go(a.user, 'GET', `/dashboard/weekly?businessId=${a.business.id}`)).json();
    expect(w.opportunities).toMatchObject({ referralsReceived: 1, referralsSent: 0, contractOpportunitiesAdded: 1, revenueReported: 125000 });
    expect(w.engagement.postsPublished).toBe(0);
    const wb = (await go(b.user, 'GET', `/dashboard/weekly?businessId=${b.business.id}`)).json();
    expect(wb.opportunities.referralsSent).toBe(1);
    expect(wb.engagement.postsPublished).toBe(1);
    expect(new Date(w.to).getTime() - new Date(w.from).getTime()).toBe(7 * 86400_000);
    const old = (await go(a.user, 'GET', `/dashboard/weekly?businessId=${a.business.id}&weekEnding=2026-01-07`)).json();
    expect(old.opportunities).toMatchObject({ referralsReceived: 0, contractOpportunitiesAdded: 0, revenueReported: 0 });
    expect(w.note).toMatch(/information only/);
  });
});
