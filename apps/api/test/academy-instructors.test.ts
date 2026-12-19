// RR-179: Academy instructors. A member applies once to teach, as themselves or for a member business they own or manage, with categories,
// credentials and a disclosure. The education office approves named categories, checks credentials, returns with a note or suspends. Only an
// approved instructor writes a course, only in an approved category. Each course says who teaches it; a credential shows only once checked.
// Sending a course in needs four confirmations. The office may present a course as THE NET or for a partner. A course can link a live class,
// and a quiz can be typed as plain text.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let profA: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/classroom' + url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const app1 = { teachingAs: 'business', displayName: `Dana Reed ${n}`, bio: 'Owner who teaches members how to price and bid public work.',
  experience: 'Fifteen years bidding city and county work in Dallas County.', categories: ['govcon', 'funding'], disclosure: 'Dana Reed sells bid writing services.',
  credentials: [{ label: 'Certified Public Accountant', issuer: 'Texas State Board of Public Accountancy', number: 'TX-12345' }, { label: 'Notary Public', issuer: 'Texas Secretary of State' }] };
const confirmAll = { ownMaterial: true, educationOnly: true, noPromises: true, disclosureCurrent: true };

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Teach Alpha ${n}`); b = await makeActiveMember(t, admin, `Teach Beta ${n}`); c = await makeActiveMember(t, admin, `Teach Gamma ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Applying to teach', () => {
  it('a member without an approved profile cannot write a course', async () => {
    const r = await go(a.user, 'POST', '/courses', { title: 'No profile yet', summary: 'Trying before applying to teach', category: 'govcon' });
    expect(r.statusCode).toBe(403); expect(r.json().error).toBe('instructor_required');
  });
  it('teaching for a business needs the owner or manager of that business', async () => {
    const r = await go(a.user, 'POST', '/instructor/apply', { ...app1, businessId: b.business.id });
    expect(r.statusCode).toBe(403); expect(r.json().error).toBe('business_role');
    expect((await go(a.user, 'POST', '/instructor/apply', { ...app1, businessId: undefined })).statusCode).toBe(400);
  });
  it('the application goes to the office as submitted with the credentials listed, and lists the businesses the member may teach for', async () => {
    const r = await go(a.user, 'POST', '/instructor/apply', { ...app1, businessId: a.business.id });
    expect(r.statusCode, r.body).toBe(201); profA = r.json().id;
    const me = (await go(a.user, 'GET', '/instructor/me')).json();
    expect(me.profile).toMatchObject({ status: 'submitted', teachingAs: 'business', businessId: a.business.id, approvedCategories: [], categories: ['govcon', 'funding'] });
    expect(me.profile.credentials.map((x: any) => x.status)).toEqual(['listed', 'listed']);
    expect(me.businesses).toEqual([{ id: a.business.id, name: `Teach Alpha ${n}` }]);
  });
  it('only the office lists and reviews applications', async () => {
    expect((await go(b.user, 'GET', '/instructors')).statusCode).toBe(403);
    expect((await go(a.user, 'POST', `/instructors/${profA}/review`, { decision: 'approve', categories: ['govcon'] })).statusCode).toBe(403);
    const list = (await go(admin, 'GET', '/instructors?status=submitted')).json().instructors;
    expect(list.find((x: any) => x.id === profA)).toMatchObject({ displayName: `Dana Reed ${n}`, businessName: `Teach Alpha ${n}` });
  });
  it('a member cannot grant themselves categories in the database', async () => {
    const assoc = (await sys('select association_id x from businesses where id = $1', [a.business.id])).rows[0].x;
    const r = await t.db.tx({ userId: a.user.id, mfa: false, associationId: assoc }, x => x.query(`update instructor_profiles set approved_categories = '{govcon}' where id = $1`, [profA])).catch((e: Error) => e.message);
    expect(String(r)).toMatch(/instructor_review_fields|permission|denied/);
  });
  it('return needs a note; approve needs categories', async () => {
    expect((await go(admin, 'POST', `/instructors/${profA}/review`, { decision: 'return' })).json().error).toBe('note_required');
    expect((await go(admin, 'POST', `/instructors/${profA}/review`, { decision: 'approve' })).json().error).toBe('categories_required');
    const r = await go(admin, 'POST', `/instructors/${profA}/review`, { decision: 'return', note: 'Add your license number for the CPA credential.' });
    expect(r.json()).toMatchObject({ ok: true, status: 'returned' });
    expect((await go(a.user, 'GET', '/instructor/me')).json().profile).toMatchObject({ status: 'returned', officeNote: 'Add your license number for the CPA credential.' });
    expect((await sys(`select count(*)::int n from notifications where user_id = $1 and event_key = 'classroom.instructor'`, [a.user.id])).rows[0].n).toBe(1);
  });
  it('the office approves one category and checks one credential', async () => {
    const creds = (await go(a.user, 'GET', '/instructor/me')).json().profile.credentials;
    const cpa = creds.find((x: any) => x.label === 'Certified Public Accountant').id;
    const r = await go(admin, 'POST', `/instructors/${profA}/review`, { decision: 'approve', categories: ['govcon'], credentialChecks: { [cpa]: 'checked' } });
    expect(r.json()).toMatchObject({ ok: true, status: 'approved', approvedCategories: ['govcon'] });
  });
});

let course: string;
describe('Writing a course', () => {
  it('only in an approved category', async () => {
    const no = await go(a.user, 'POST', '/courses', { title: 'Loan packages', summary: 'Putting a loan package together', category: 'funding' });
    expect(no.statusCode).toBe(400); expect(no.json().error).toBe('instructor_category');
    const r = await go(a.user, 'POST', '/courses', { title: `Reading a city solicitation ${n}`, summary: 'Where the scope, dates and forms are in a city bid', category: 'govcon' });
    expect(r.statusCode, r.body).toBe(201); course = r.json().id;
  });
  it('a member cannot present a course as THE NET', async () => {
    expect((await go(a.user, 'POST', '/courses', { title: 'As the network', summary: 'Trying to present as THE NET', category: 'govcon', presentedBy: 'network' })).statusCode).toBe(403);
  });
  it('a quiz can be typed as plain text; a bad block is refused', async () => {
    const mod = (await go(a.user, 'POST', `/courses/${course}/modules`, { title: 'Start' })).json().id;
    expect((await go(a.user, 'POST', `/modules/${mod}/lessons`, { title: 'Scope', kind: 'text', body: 'Read section C first.' })).statusCode).toBe(201);
    const bad = await go(a.user, 'POST', `/modules/${mod}/lessons`, { title: 'Check', kind: 'quiz', quizText: 'Where is the scope\nSection A\nSection C' });
    expect(bad.statusCode).toBe(400); expect(bad.json().error).toBe('quiz_format');
    const q = await go(a.user, 'POST', `/modules/${mod}/lessons`, { title: 'Check', kind: 'quiz', position: 1,
      quizText: 'Where is the scope of work\nSection A\n*Section C\nSection M\n\nWho answers questions about the bid\n*The contact named in the solicitation\nAny city employee' });
    expect(q.statusCode, q.body).toBe(201);
    const qs = (await sys('select prompt, options, correct_index from quiz_questions where lesson_id = $1 order by position', [q.json().id])).rows;
    expect(qs).toEqual([{ prompt: 'Where is the scope of work', options: ['Section A', 'Section C', 'Section M'], correct_index: 1 },
      { prompt: 'Who answers questions about the bid', options: ['The contact named in the solicitation', 'Any city employee'], correct_index: 0 }]);
  });
  it('sending in needs all four confirmations and records when', async () => {
    const r = await go(a.user, 'POST', `/courses/${course}/status`, { status: 'pending', confirm: { ...confirmAll, noPromises: false } });
    expect(r.statusCode).toBe(400); expect(r.json().error).toBe('confirm_required');
    expect((await go(a.user, 'POST', `/courses/${course}/status`, { status: 'pending', confirm: confirmAll })).statusCode).toBe(200);
    expect((await go(a.user, 'GET', `/courses/${course}`)).json().course.attestedAt).toBeTruthy();
  });
  it('the office returns it with a note only the instructor sees, then publishes', async () => {
    expect((await go(admin, 'POST', `/courses/${course}/status`, { status: 'draft', note: 'Name the city in the first lesson.' })).statusCode).toBe(200);
    expect((await go(a.user, 'GET', `/courses/${course}`)).json().course).toMatchObject({ status: 'draft', officeNote: 'Name the city in the first lesson.' });
    expect((await go(a.user, 'POST', `/courses/${course}/status`, { status: 'pending', confirm: confirmAll })).statusCode).toBe(200);
    expect((await go(admin, 'POST', `/courses/${course}/status`, { status: 'published' })).statusCode).toBe(200);
    expect((await go(b.user, 'GET', `/courses/${course}`)).json().course.officeNote).toBeNull();
  });
  it('learners see who teaches, the business, the disclosure and only checked credentials', async () => {
    const tch = (await go(b.user, 'GET', `/courses/${course}`)).json().course.teacher;
    expect(tch).toMatchObject({ kind: 'member', line: `Taught by Dana Reed ${n} of Teach Alpha ${n}`, disclosure: 'Dana Reed sells bid writing services.', business: { name: `Teach Alpha ${n}` } });
    expect(tch.credentials).toEqual([expect.objectContaining({ label: 'Certified Public Accountant', issuer: 'Texas State Board of Public Accountancy' })]);
    expect(JSON.stringify(tch)).not.toContain('TX-12345');
    const list = (await go(b.user, 'GET', '/courses?category=govcon')).json().courses;
    expect(list.find((x: any) => x.id === course).teacher.line).toBe(`Taught by Dana Reed ${n} of Teach Alpha ${n}`);
  });
  it('a course links a live class that is not canceled', async () => {
    const ev = await t.app.inject({ method: 'POST', url: '/v1/events', headers: a.user.auth, payload: { organizerBusinessId: a.business.id, kind: 'workshop', title: `Bid night ${n}`,
      description: 'Walk through a real solicitation', startsAt: inDays(3), endsAt: inDays(3, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' } });
    expect(ev.statusCode, ev.body).toBe(201);
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/${ev.json().id}/publish`, headers: a.user.auth, payload: {} })).statusCode).toBeLessThan(300);
    expect((await go(b.user, 'POST', `/courses/${course}/live`, { eventId: ev.json().id })).statusCode).toBe(403);
    const lv = await go(a.user, 'POST', `/courses/${course}/live`, { eventId: ev.json().id }); expect(lv.statusCode, lv.body).toBe(200);
    expect((await go(b.user, 'GET', `/courses/${course}`)).json().course.liveClass).toMatchObject({ eventId: ev.json().id, title: `Bid night ${n}`, link: `/events/${ev.json().id}` });
  });
});

describe('The office', () => {
  it('presents a course as THE NET', async () => {
    const r = await go(admin, 'POST', '/courses', { title: `Reading your credit report ${n}`, summary: 'What each section of a credit report means', category: 'personal_credit', presentedBy: 'network', access: 'free' });
    expect(r.statusCode, r.body).toBe(201);
    expect((await go(admin, 'GET', `/courses/${r.json().id}`)).json().course.teacher).toEqual({ kind: 'network', name: 'THE NET', line: 'Presented by THE NET' });
  });
  it('adds a partner who is not a member and writes a course for them', async () => {
    const p = await go(admin, 'POST', '/instructors/partner', { displayName: `Lee Park ${n}`, bio: 'Teaches classroom management to new teachers.', experience: 'Twenty years teaching in Texas public schools.', categories: ['education'] });
    expect(p.statusCode, p.body).toBe(201);
    expect((await go(a.user, 'POST', '/instructors/partner', { displayName: 'Not office', bio: 'Trying to add a partner myself.', experience: 'None at all for this test only.', categories: ['education'] })).statusCode).toBe(403);
    const r = await go(admin, 'POST', '/courses', { title: `Working with young learners ${n}`, summary: 'Routines that help children settle into learning', category: 'education', instructorProfileId: p.json().id });
    expect(r.statusCode, r.body).toBe(201);
    expect((await go(admin, 'GET', `/courses/${r.json().id}`)).json().course.teacher.line).toBe(`Taught by Lee Park ${n}, a THE NET partner`);
    expect((await go(admin, 'POST', '/courses', { title: 'Wrong category', summary: 'Partner not approved for this', category: 'funding', instructorProfileId: p.json().id })).json().error).toBe('instructor_category');
  });
  it('suspends an instructor: courses come down, records stay, no new courses or changes', async () => {
    const r = await go(admin, 'POST', `/instructors/${profA}/review`, { decision: 'suspend', note: 'Complaint under review.' });
    expect(r.json()).toMatchObject({ ok: true, status: 'suspended', archivedCourses: 1 });
    expect((await sys('select status from courses where id = $1', [course])).rows[0].status).toBe('archived');
    expect((await go(a.user, 'POST', '/courses', { title: 'After suspension', summary: 'Should not be allowed now', category: 'govcon' })).json().error).toBe('instructor_suspended');
    expect((await go(a.user, 'POST', '/instructor/apply', { ...app1, businessId: a.business.id })).json().error).toBe('instructor_suspended');
    const re = await go(admin, 'POST', `/instructors/${profA}/review`, { decision: 'reinstate', note: 'Cleared.' });
    expect(re.json()).toMatchObject({ status: 'submitted', approvedCategories: [] });
  });
  it('new categories for educators and helping professions are accepted', async () => {
    for (const cat of ['personal_finance', 'education', 'personal_development', 'coaching', 'wellbeing', 'personal_credit'])
      expect((await go(c.user, 'GET', `/courses?category=${cat}`)).statusCode).toBe(200);
  });
  it('THE NET starter courses are loaded once per association, free, published, with the education notice', async () => {
    const assoc = (await sys('select association_id x from businesses where id = $1', [a.business.id])).rows[0].x;
    const r = (await sys(`select c.category, count(*)::int n from courses c where c.association_id = $1 and c.starter_key is not null group by 1`, [assoc])).rows;
    expect(r.reduce((s: number, x: any) => s + x.n, 0)).toBe(35);
    expect(new Set(r.map((x: any) => x.category))).toEqual(new Set(['starting', 'funding', 'credit', 'personal_credit', 'govcon', 'grants', 'sales_marketing', 'social', 'ai', 'accounting', 'compliance',
      'operations', 'personal_finance', 'education', 'personal_development', 'coaching', 'wellbeing']));
    expect((await sys('select app.academy_load_starters($1) n', [assoc])).rows[0].n).toBe(0);
    const id = (await sys(`select id from courses where association_id = $1 and starter_key = 'pc-dispute'`, [assoc])).rows[0].id;
    const v = (await go(c.user, 'GET', `/courses/${id}`)).json();
    expect(v.course).toMatchObject({ status: 'published', access: 'free', teacher: { line: 'Presented by THE NET' } });
    expect(v.modules[0].lessons[0].body).toMatch(/^This course is education only\./);
    expect(v.modules[0].lessons[0].body).toContain('15 U.S.C. 1681');
  });
});
