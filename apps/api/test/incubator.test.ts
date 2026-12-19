// THE NET Incubator (Steven, 19 December 2026, 03:12 UTC): volunteer mentors and trainers, entrepreneurs who apply, cohorts with a
// training track and sessions, attendance, mentor sign-off and graduation with a certificate and a graduate badge.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeBusiness, register, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let office: User; let mentorM: { user: User; business: { id: string; slug: string } }; let other: { user: User; business: { id: string } };
let ent: User; let entBiz: { id: string; slug: string }; let cohort: string; let mentorId: string; let enrollment: string; let items: string[] = []; let past: string; let future: string;
const go = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/incubator' + url, headers: u ? u.auth : { 'x-thenet-association': 'the-net' }, payload: payload as any });
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  office = await makeAdmin(t, 'incubator_admin');
  mentorM = await makeActiveMember(t, admin, 'Incubator Mentor Accounting') as any;
  other = await makeActiveMember(t, admin, 'Incubator Bystander Co');
  ent = await register(t, 'Young Founder');
  entBiz = await makeBusiness(t, ent, 'Young Founder Lawn Care');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('THE NET Incubator', () => {
  it('the incubator team opens a cohort with a training track; only the team can', async () => {
    const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
    expect((await go(other.user, 'POST', '/admin/cohorts', { name: 'Not allowed', startsOn: day(1), endsOn: day(60) })).statusCode).toBe(403);
    const c = await go(office, 'POST', '/admin/cohorts', { name: 'Spring Founders Cohort', description: 'Twelve weeks for new owners', startsOn: day(-14), endsOn: day(70), capacity: 12, attendanceRequired: 50 });
    expect(c.statusCode, c.body).toBe(201);
    cohort = c.json().id;
    expect((await go(office, 'POST', `/admin/cohorts/${cohort}/status`, { status: 'open' })).statusCode).toBe(200);
    for (const title of ['Write a one-page business plan', 'Price your first offer', 'Open a business bank account']) items.push((await go(office, 'POST', `/admin/cohorts/${cohort}/track`, { title })).json().id);
    const ov = (await go(null, 'GET', '/overview')).json();
    const shown = ov.cohorts.find((x: any) => x.id === cohort);
    expect(shown).toMatchObject({ name: 'Spring Founders Cohort', status: 'open', capacity: 12, enrolled: 0 });
    expect(shown.track).toEqual(['Write a one-page business plan', 'Price your first offer', 'Open a business bank account']);
  });

  it('an active member volunteers as a mentor and the team approves them; non-members cannot volunteer', async () => {
    expect((await go(ent, 'POST', '/mentor/apply', { expertise: ['Bookkeeping'], bio: 'I want to help new owners with their books.' })).statusCode).toBe(403);
    const r = await go(mentorM.user, 'POST', '/mentor/apply', { businessId: mentorM.business.id, expertise: ['Bookkeeping', 'Taxes'], bio: 'Twenty years keeping books for small contractors in Dallas.', availability: 'Two evenings a month' });
    expect(r.statusCode, r.body).toBe(201);
    mentorId = r.json().id;
    expect((await go(null, 'GET', '/overview')).json().mentors.find((m: any) => m.id === mentorId)).toBeUndefined();
    expect((await go(office, 'POST', `/admin/mentors/${mentorId}/decision`, { decision: 'approve' })).statusCode).toBe(200);
    expect((await go(null, 'GET', '/overview')).json().mentors.find((m: any) => m.id === mentorId)).toMatchObject({ business: 'Incubator Mentor Accounting', expertise: ['Bookkeeping', 'Taxes'] });
  });

  it('an entrepreneur applies, once, and the team accepts them into the cohort and assigns the mentor', async () => {
    const body = { cohortId: cohort, businessId: entBiz.id, businessIdea: 'Residential lawn care for older homeowners in Garland', stage: 'starting', goals: 'Learn pricing and get my first ten steady customers', needsFreeMembership: true };
    const a = await go(ent, 'POST', '/apply', body);
    expect(a.statusCode, a.body).toBe(201);
    expect((await go(ent, 'POST', '/apply', body)).json().error).toBe('already_applied');
    const list = (await go(office, 'GET', '/admin')).json();
    expect(list.applications.find((x: any) => x.id === a.json().id)).toMatchObject({ needsFreeMembership: true, stage: 'starting', business: 'Young Founder Lawn Care' });
    expect((await go(mentorM.user, 'GET', '/admin')).statusCode).toBe(403);
    const d = await go(office, 'POST', `/admin/applications/${a.json().id}/decision`, { decision: 'accept' });
    expect(d.statusCode, d.body).toBe(200);
    enrollment = d.json().enrollmentId;
    expect((await go(office, 'POST', `/admin/enrollments/${enrollment}/mentor`, { mentorId })).statusCode).toBe(200);
    const me = (await go(ent, 'GET', '/me')).json();
    expect(me.enrollment).toMatchObject({ status: 'enrolled', mentor: { business: 'Incubator Mentor Accounting' }, itemsDone: 0, itemsTotal: 3 });
    expect((await q(`select count(*)::int c from notifications where user_id = $1 and event_key = 'incubator.decision'`, [ent.id]))[0].c).toBe(1);
  });

  it('sessions have a trainer who marks attendance; outsiders cannot see or mark them', async () => {
    const at = (h: number) => new Date(Date.now() + h * 36e5).toISOString();
    past = (await go(office, 'POST', `/admin/cohorts/${cohort}/sessions`, { title: 'Pricing workshop', startsAt: at(-50), endsAt: at(-48), location: 'Dallas office', trainerMentorId: mentorId })).json().id;
    future = (await go(office, 'POST', `/admin/cohorts/${cohort}/sessions`, { title: 'Banking basics', startsAt: at(48), endsAt: at(50), trainerMentorId: mentorId })).json().id;
    expect((await go(other.user, 'POST', `/sessions/${past}/attendance`, { enrollmentId: enrollment, present: true })).statusCode).toBe(403);
    expect((await go(mentorM.user, 'POST', `/sessions/${future}/attendance`, { enrollmentId: enrollment, present: true })).json().error).toBe('session_not_started');
    expect((await go(mentorM.user, 'POST', `/sessions/${past}/attendance`, { enrollmentId: enrollment, present: true })).statusCode).toBe(200);
    const me = (await go(ent, 'GET', '/me')).json();
    expect(me.enrollment.sessions.map((s: any) => [s.title, s.present])).toEqual([['Pricing workshop', true], ['Banking basics', null]]);
    expect(me.enrollment.attendancePct).toBe(100);
    const teach = (await go(mentorM.user, 'GET', '/me')).json().teaching;
    expect(teach.find((s: any) => s.id === past).roster).toEqual([{ enrollmentId: enrollment, name: 'Young Founder', present: true }]);
  });

  it('graduation needs every item signed off by the mentor; then the certificate and badge are public', async () => {
    const g1 = await go(office, 'POST', `/admin/enrollments/${enrollment}/graduate`);
    expect(g1.json()).toMatchObject({ error: 'training_not_finished' });
    expect((await go(other.user, 'POST', `/enrollments/${enrollment}/progress/${items[0]}`, { done: true })).statusCode).toBe(403);
    expect((await go(ent, 'POST', `/enrollments/${enrollment}/progress/${items[0]}`, { done: true })).statusCode).toBe(403);
    for (const i of items) expect((await go(mentorM.user, 'POST', `/enrollments/${enrollment}/progress/${i}`, { done: true, note: 'Done in session' })).statusCode).toBe(200);
    expect((await go(mentorM.user, 'GET', '/me')).json().mentees[0]).toMatchObject({ name: 'Young Founder', itemsDone: 3, itemsTotal: 3 });
    const g = await go(office, 'POST', `/admin/enrollments/${enrollment}/graduate`);
    expect(g.statusCode, g.body).toBe(200);
    const cert = g.json().certificateCode;
    expect(cert).toMatch(/^[A-Z0-9]{10}$/);
    expect((await go(null, 'GET', `/certificate/${cert}`)).json()).toMatchObject({ name: 'Young Founder', business: 'Young Founder Lawn Care', cohort: 'Spring Founders Cohort' });
    expect((await go(null, 'GET', '/certificate/AAAAAAAAAA')).statusCode).toBe(404);
    expect((await go(null, 'GET', '/overview')).json().cohorts.find((c: any) => c.id === cohort).graduated).toBe(1);
    expect((await q('select app.incubator_graduate($1) g', [entBiz.id]))[0].g).toBe(true);
    expect((await go(office, 'POST', `/admin/enrollments/${enrollment}/graduate`)).json().error).toBe('not_enrolled');
  });

  it('nobody else can read applications or enrollments directly', async () => {
    const assoc = (await q(`select id from associations where slug = 'the-net'`))[0].id;
    const seen = await t.db.tx({ userId: other.user.id, mfa: false, associationId: assoc }, async c => ({
      apps: (await c.query('select count(*)::int n from incubator_applications')).rows[0].n, enr: (await c.query('select count(*)::int n from incubator_enrollments')).rows[0].n,
      ses: (await c.query('select count(*)::int n from incubator_sessions')).rows[0].n }));
    expect(seen).toEqual({ apps: 0, enr: 0, ses: 0 });
    const forged = await t.db.tx({ userId: ent.id, mfa: false, associationId: assoc }, c => c.query(`update incubator_enrollments set status = 'graduated' where id = $1`, [enrollment])).then(r => r.rowCount);
    expect(forged).toBe(0);
  });
});
