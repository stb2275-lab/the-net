// RR-227 (C21-0186): Spotlight results. Visits to a Spotlight story count once per visitor per Central day (bots and the featured
// business's own people are not counted); questions come from the Spotlight page; a deal counts when the business marks a CRM deal won
// for someone who first asked through that Spotlight. Only the featured business's owner or manager and the office see the results.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let m1: M; let m2: M; let other: M; let staff: User; let f = '';
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User | null, method: string, url: string, payload?: unknown, extra: Record<string, string> = {}) => t.app.inject({ method: method as any, url, headers: { ...(u ? u.auth : { 'x-thenet-association': 'the-net' }), ...extra }, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const browser = (ip: string) => ({ 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36', 'x-forwarded-for': ip });
const monthAhead = (k: number) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 7); };
const results = async (u: User) => go(u, 'GET', `/v1/spotlight/features/results?businessId=${a.business.id}`);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Spot Res ${n}`); m1 = await makeActiveMember(t, admin, `Spot Res One ${n}`); m2 = await makeActiveMember(t, admin, `Spot Res Two ${n}`);
  other = await makeActiveMember(t, admin, `Spot Res Other ${n}`);
  staff = await register(t, 'Spot Res Staff');
  await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'sales_rep','active')`, [a.business.id, staff.id]);
  const iv = (await go(a.user, 'POST', '/v1/spotlight/interviews', { businessId: a.business.id, preferredMonth: monthAhead(21), topics: 'Our story in Dallas' })).json().id;
  await go(admin, 'POST', `/v1/spotlight/interviews/${iv}`, { action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' });
  await go(admin, 'POST', `/v1/spotlight/interviews/${iv}`, { action: 'recorded' });
  await go(a.user, 'POST', `/v1/spotlight/interviews/${iv}`, { action: 'consent' });
  const r = await go(admin, 'POST', '/v1/spotlight/features', { month: monthAhead(21), businessId: a.business.id, interviewId: iv, headline: `Spot Res ${n} builds Dallas`, story: 'A family business that has served Dallas homes and offices for three decades.', allowMultiple: true });
  expect(r.statusCode, r.body).toBe(201); f = r.json().id;
  await sys(`update spotlight_features set status = 'published', show_web = true where id = $1`, [f]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Spotlight results', () => {
  it("counts story visits once per visitor per day, without bots or the business's own people", async () => {
    for (const [u, ip] of [[m1.user, '198.51.100.31'], [m1.user, '198.51.100.31'], [m2.user, '198.51.100.32'], [null, '198.51.100.33']] as const)
      expect((await go(u, 'POST', '/v1/pages/views', { kind: 'spotlight', featureId: f }, browser(ip))).statusCode).toBe(204);
    expect((await go(a.user, 'POST', '/v1/pages/views', { kind: 'spotlight', featureId: f }, browser('198.51.100.34'))).statusCode).toBe(204);
    expect((await go(staff, 'POST', '/v1/pages/views', { kind: 'spotlight', featureId: f }, browser('198.51.100.35'))).statusCode).toBe(204);
    expect((await go(m1.user, 'POST', '/v1/pages/views', { kind: 'spotlight', featureId: f }, { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)', 'x-forwarded-for': '198.51.100.36' })).statusCode).toBe(204);
    expect((await go(null, 'POST', '/v1/pages/views', { kind: 'spotlight', featureId: '00000000-0000-4000-8000-000000000000' }, browser('198.51.100.37'))).statusCode).toBe(404);
    expect((await go(null, 'POST', '/v1/pages/views', { kind: 'spotlight', slug: 'some-page' }, browser('198.51.100.37'))).statusCode).toBe(400);
    const r = await results(a.user);
    expect(r.statusCode, r.body).toBe(200);
    const x = r.json().features.find((y: any) => y.id === f);
    expect(x.results).toMatchObject({ views: 3, views7: 3, visitors: 3, questions: 0, wonDeals: 0, wonValueCents: 0 });
  });

  it('counts questions from the Spotlight page and deals won for people who first asked there', async () => {
    const q = await go(null, 'POST', '/v1/pages/inquiries', { featureId: f, name: `Res Guest ${n}`, email: `res-${n}@example.com`, message: 'Do you work in Plano offices?', consent: true }, browser('198.51.100.38'));
    expect(q.statusCode, q.body).toBe(202);
    const c = (await sys(`select crm_contact_id from page_inquiries where feature_id = $1`, [f])).rows[0].crm_contact_id;
    expect(c).toBeTruthy();
    const { ensurePipeline } = await import('../src/routes/v1/crm.js');
    await t.db.system(async s => {
      const pipe = await ensurePipeline(s as any, a.business.id, 'sales');
      const cold = (await s.query(`insert into crm_contacts (business_id, first_name, last_name, source, created_by) values ($1,'Walk','In','manual',$2) returning id`, [a.business.id, a.user.id])).rows[0].id;
      await s.query(`insert into crm_opportunities (business_id, pipeline_id, contact_id, stage_key, name, status, value_cents, created_by, won_at) values
        ($1,$2,$3,'won','Plano office','won',420000,$4,now()), ($1,$2,$3,'qualified','Plano annex','open',90000,$4,null),
        ($1,$2,$5,'won','Walk-in job','won',70000,$4,now()), ($1,$2,$3,'won','Old job before asking','won',10000,$4,now() - interval '2 days')`, [a.business.id, pipe.id, c, a.user.id, cold]);
    });
    const x = (await results(a.user)).json().features.find((y: any) => y.id === f);
    expect(x.results).toMatchObject({ questions: 1, questions7: 1, wonDeals: 1, wonValueCents: 420000 });
  });

  it('only the owner or manager and the office see the results', async () => {
    expect((await results(other.user)).statusCode).toBe(403);
    expect((await results(staff)).statusCode).toBe(403);
    const adm = await go(admin, 'GET', '/v1/spotlight/features/admin');
    expect(adm.statusCode).toBe(200);
    expect(adm.json().features.find((y: any) => y.id === f).results).toMatchObject({ views: 3, questions: 1, wonDeals: 1 });
  });
});
