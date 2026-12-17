// EI-21 monthly reports: owner, member, industry, chapter, sponsor and executive reports, each readable only by its recipients, with a brand PDF.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, industryId, uniq, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let leader: User; let outsider: User; let assoc: string;
const call = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/monthly-reports' + url, headers: u.auth, payload: payload as any });
const period = new Date().toISOString().slice(0, 7);
const today = new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Mr Alpha Roofing'); b = await makeActiveMember(t, admin, 'Mr Beta Roofing'); c = await makeActiveMember(t, admin, 'Mr Gamma Roofing');
  leader = await register(t, 'Mr Industry Leader'); outsider = await register(t, 'Mr Outsider');
  assoc = (await t.db.system(s => s.query('select association_id x from businesses where id = $1', [a.business.id]))).rows[0].x;
  for (const [m, from, amt] of [[a, b, 120000], [b, c, 30000], [c, a, 5000]] as const)
    await t.app.inject({ method: 'POST', url: '/v1/revenue-reports', headers: m.user.auth, payload: { businessId: m.business.id, fromBusinessId: from.business.id, amountCents: amt, earnedOn: today } });
});
afterAll(async () => {
  // Leave no shared state for later files: revenue totals and public sponsors are counted network-wide.
  const ids = [a.business.id, b.business.id, c.business.id];
  await t.db.system(async s => {
    await s.query('delete from revenue_reports where business_id = any($1)', [ids]);
    await s.query(`update sponsor_applications set status = 'ended' where business_id = any($1)`, [ids]);
    await s.query('delete from chapters where lead_user_id = $1', [b.user.id]);
    await s.query('delete from industry_leaders where user_id = $1', [leader.id]);
  });
  await t.app.close(); await t.db.close();
});

describe('EI-21 monthly reports', () => {
  it('only administrators with finance access can generate or set up reports', async () => {
    expect((await call(a.user, 'POST', '/generate', { period })).statusCode).toBe(403);
    expect((await call(a.user, 'GET', '/admin/setup')).statusCode).toBe(403);
    expect((await call(admin, 'POST', '/generate', { period: '2099-01' })).statusCode).toBe(400);
  });

  it('generates owner, member, industry, chapter, sponsor and executive reports for their recipients only', async () => {
    const ind = await industryId(t);
    expect((await call(admin, 'POST', '/admin/industry-leaders', { industryId: ind, userId: leader.id })).statusCode).toBe(200);
    const chap = (await t.db.system(s => s.query(`insert into chapters(association_id, name, lead_user_id, created_by) values ($1,$2,$3,$3) returning id`, [assoc, uniq('Chapter '), b.user.id]))).rows[0].id;
    await t.db.system(s => s.query('insert into chapter_members(chapter_id, business_id, joined_by) values ($1,$2,$3)', [chap, a.business.id, b.user.id]));
    const tier = (await t.db.system(s => s.query(`insert into sponsor_tiers(association_id, key, name) values ($1,$2,'Gold') returning id`, [assoc, uniq('t')]))).rows[0].id;
    const sp = (await t.db.system(s => s.query(`insert into sponsor_applications(association_id, business_id, user_id, tier_id, status) values ($1,$2,$3,$4,'approved') returning id`, [assoc, c.business.id, c.user.id, tier]))).rows[0].id;
    expect((await call(admin, 'POST', `/admin/sponsors/${sp}`, { reportsAuthorized: true })).statusCode).toBe(200);

    const g = await call(admin, 'POST', '/generate', { period });
    expect(g.statusCode).toBe(200);
    expect(g.json().byKind).toMatchObject({ owner: expect.any(Number), member: expect.any(Number), industry: expect.any(Number), chapter: expect.any(Number), sponsor: expect.any(Number), executive: expect.any(Number) });

    const kinds = async (u: User) => ((await call(u, 'GET', '')).json().reports as any[]).filter(r => r.period === period);
    const ra = await kinds(a.user);
    expect(ra.map(r => r.kind).sort()).toEqual(['member', 'owner']);
    expect(ra.find(r => r.kind === 'owner').subject).toBe('Mr Alpha Roofing');
    expect((await kinds(leader)).map(r => r.kind)).toEqual(['industry']);
    expect((await kinds(b.user)).map(r => r.kind).sort()).toEqual(['chapter', 'member', 'owner']);
    expect((await kinds(c.user)).map(r => r.kind).sort()).toEqual(['member', 'owner', 'sponsor']);
    expect((await kinds(admin)).map(r => r.kind)).toContain('executive');
    expect(await kinds(outsider)).toEqual([]);

    // Another member cannot open someone else's report.
    const ownerA = ra.find(r => r.kind === 'owner').id;
    expect((await call(b.user, 'GET', `/${ownerA}`)).statusCode).toBe(404);
    expect((await call(outsider, 'GET', `/${ownerA}/pdf`)).statusCode).toBe(404);
    const full = (await call(a.user, 'GET', `/${ownerA}`)).json().report;
    expect(full.sections.length).toBeGreaterThan(0);
    expect(JSON.stringify(full)).toContain('$1,200.00');
    expect(full.definitions.length).toBeGreaterThan(0);
  });

  it('the executive report sums member reports and states what is not measured', async () => {
    const ex = ((await call(admin, 'GET', '')).json().reports as any[]).find(r => r.kind === 'executive' && r.period === period);
    const rep = (await call(admin, 'GET', `/${ex.id}`)).json().report;
    const all = Number((await t.db.system(s => s.query(`select coalesce(sum(amount_cents),0) n from revenue_reports where association_id = $1 and to_char(earned_on,'YYYY-MM') = $2`, [assoc, period]))).rows[0].n);
    const usd = '$' + (all / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
    expect(JSON.stringify(rep)).toContain(usd);
    expect(rep.sections.map((s: any) => s.title)).toEqual(expect.arrayContaining(['Industry performance', 'Data quality issues']));
  });

  it('downloads a PDF and tells recipients by notification; regenerating updates rather than duplicates', async () => {
    const id = ((await call(a.user, 'GET', '')).json().reports as any[]).find(r => r.kind === 'owner' && r.period === period).id;
    const pdf = await call(a.user, 'GET', `/${id}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    const notes = (await t.db.system(s => s.query(`select count(*)::int n from notifications where user_id = $1 and event_key = 'report.monthly'`, [a.user.id]))).rows[0].n;
    expect(notes).toBeGreaterThanOrEqual(2);
    const before = (await t.db.system(s => s.query('select count(*)::int n from monthly_reports where period = $1 and association_id = $2', [period, assoc]))).rows[0].n;
    expect((await call(admin, 'POST', '/generate', { period })).statusCode).toBe(200);
    const after = (await t.db.system(s => s.query('select count(*)::int n from monthly_reports where period = $1 and association_id = $2', [period, assoc]))).rows[0].n;
    expect(after).toBe(before);
    const notes2 = (await t.db.system(s => s.query(`select count(*)::int n from notifications where user_id = $1 and event_key = 'report.monthly'`, [a.user.id]))).rows[0].n;
    expect(notes2).toBe(notes);
  });

  it('removing an industry leader stops their next report', async () => {
    const ind = await industryId(t);
    expect((await call(admin, 'POST', '/admin/industry-leaders', { industryId: ind, userId: leader.id, remove: true })).statusCode).toBe(200);
    const setup = (await call(admin, 'GET', '/admin/setup')).json();
    expect(setup.leaders.find((l: any) => l.userId === leader.id)).toBeUndefined();
  });
});
