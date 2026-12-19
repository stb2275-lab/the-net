import { randomBytes } from 'node:crypto';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db } from '../src/db.js';
import { RecordingQueue } from '../src/jobs/queue.js';
import { totp } from '../src/security/totp.js';

export const TEST_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://thenet_app:devapp@localhost/thenet_test',
  DATABASE_URL_OWNER: process.env.TEST_DATABASE_URL_OWNER ?? 'postgres://thenet_owner:devowner@localhost/thenet_test',
  PUBLIC_WEB_URL: 'http://localhost:3000',
  API_PUBLIC_URL: 'http://localhost:4000',
  FIELD_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
};

export async function makeApp(extra: Record<string, string> = {}) {
  const cfg = loadConfig({ ...TEST_ENV, ...extra });
  const db = Db.connect(cfg.DATABASE_URL, cfg.DATABASE_URL_OWNER, 5);
  const jobs = new RecordingQueue();
  // The founding network exists in every environment before members arrive (scripts/create-first-admin.ts creates it in production).
  await db.system(t => t.query(`insert into associations(slug, name, status, founding) values ('the-net', 'THE NET', 'active', true) on conflict do nothing`));
  const app = await buildApp(cfg, db, jobs);
  return { app, db, cfg, jobs };
}
export type TestApp = Awaited<ReturnType<typeof makeApp>>;

let n = 0;
export const uniq = (p = 'u') => `${p}${Date.now().toString(36)}${(n++).toString(36)}`;

export interface User { id: string; email: string; token: string; auth: { authorization: string } }

export async function register(t: TestApp, name = 'Test Person'): Promise<User> {
  const email = `${uniq('m')}@example.org`;
  // Each fixture user registers from its own address so the per-IP signup limit (tested in auth.test.ts) is not tripped by setup.
  const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}`;
  const r = await t.app.inject({ method: 'POST', url: '/v1/auth/register', remoteAddress: ip, payload: { email, password: 'correct horse battery staple', displayName: name, client: 'mobile' } });
  if (r.statusCode !== 201) throw new Error('register failed ' + r.body);
  const b = r.json();
  return { id: b.userId, email, token: b.token, auth: { authorization: `Bearer ${b.token}` } };
}

/** Enables TOTP for the user and marks the current session as verified. */
export async function enableMfa(t: TestApp, u: User) {
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/mfa/setup', headers: u.auth });
  const secret = s.json().secret as string;
  const e = await t.app.inject({ method: 'POST', url: '/v1/auth/mfa/enable', headers: u.auth, payload: { code: totp(secret) } });
  if (e.statusCode !== 200) throw new Error('mfa enable failed ' + e.body);
  return { secret, recoveryCodes: e.json().recoveryCodes as string[] };
}

/** Bootstraps an administrator directly in the database, the same way the first super administrator is created in production (scripts/create-first-admin.ts). */
export async function makeAdmin(t: TestApp, role = 'super_admin') {
  const u = await register(t, 'Admin Person');
  await enableMfa(t, u);
  await t.db.system(s => s.query(`insert into admin_role_assignments(user_id, role_id) select $1, id from admin_roles where key = $2`, [u.id, role]));
  return u;
}

export async function industryId(t: TestApp, slug = 'construction') {
  return (await t.db.system(s => s.query('select id from industries where slug = $1', [slug]))).rows[0].id as number;
}

export async function makeBusiness(t: TestApp, u: User, name = 'Test Business') {
  const r = await t.app.inject({ method: 'POST', url: '/v1/businesses', headers: u.auth, payload: { legalName: name + ' LLC', displayName: name, primaryIndustryId: await industryId(t), city: 'Dallas', region: 'TX', servicesText: 'Commercial roofing and repair' } });
  if (r.statusCode !== 201) throw new Error('business failed ' + r.body);
  return r.json() as { id: string; slug: string };
}

/** A business with a paid (active) membership written straight to the database, for tests of member tools that do not test joining.
 *  Click test W-01: member tool writes need an active membership (app.member_tools_ok). */
export async function makePaidBusiness(t: TestApp, u: User, name = 'Test Business') {
  const b = await makeBusiness(t, u, name);
  await t.db.system(async s => {
    await s.query(`update businesses set status = 'active' where id = $1`, [b.id]);
    await s.query(`insert into memberships (business_id, status, started_at, paid_through) values ($1, 'active', now(), current_date + 30)
      on conflict (business_id) do update set status = 'active', paid_through = current_date + 30`, [b.id]);
  });
  return b;
}

/** Takes a business from application to an active membership through the real endpoints. */
export async function makeActiveMember(t: TestApp, admin: User, name = 'Member Business') {
  const u = await register(t, name + ' Owner');
  const b = await makeBusiness(t, u, name);
  const ap = await t.app.inject({ method: 'POST', url: '/v1/membership/applications', headers: u.auth, payload: { businessId: b.id, attest: true } });
  if (ap.statusCode !== 201) throw new Error('apply failed ' + ap.body);
  const d = await t.app.inject({ method: 'POST', url: `/v1/admin/applications/${ap.json().applicationId}/decision`, headers: admin.auth, payload: { decision: 'approve', payOutside: 'Pays the office by check' } });
  if (d.statusCode !== 200) throw new Error('approve failed ' + d.body);
  const plan = await ensurePlan(t, admin);
  const paid = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const p = await t.app.inject({ method: 'POST', url: `/v1/admin/memberships/${b.id}/manual-payment`, headers: admin.auth, payload: { planId: plan, paidThrough: paid, reference: 'Check 1042' } });
  if (p.statusCode !== 200) throw new Error('payment failed ' + p.body);
  return { user: u, business: b };
}

let planId: string | null = null;
export async function ensurePlan(t: TestApp, admin: User) {
  if (planId) return planId;
  const r = await t.app.inject({ method: 'POST', url: '/v1/admin/plans', headers: admin.auth, payload: { key: uniq('plan_').replace(/[^a-z0-9_]/g, '').slice(0, 30), nameEn: 'Test plan', nameEs: 'Plan de prueba', priceCents: 5000, interval: 'month' } });
  if (r.statusCode !== 201) throw new Error('plan failed ' + r.body);
  planId = r.json().id;
  await t.app.inject({ method: 'POST', url: `/v1/admin/plans/${planId}/activate`, headers: admin.auth, payload: { active: true } });
  return planId!;
}

/** RR-179: the member applies to teach and the education office approves the categories, through the real endpoints. */
export async function approveInstructor(t: TestApp, admin: User, u: User, categories: string[]) {
  const ap = await t.app.inject({ method: 'POST', url: '/v1/classroom/instructor/apply', headers: u.auth, payload: { teachingAs: 'self', displayName: 'Test Instructor',
    bio: 'Teaches members the practical steps from years of running a business.', experience: 'Ran a contracting business for twelve years and taught workshops.', categories } });
  if (ap.statusCode !== 201) throw new Error('instructor apply failed ' + ap.body);
  const r = await t.app.inject({ method: 'POST', url: `/v1/classroom/instructors/${ap.json().id}/review`, headers: admin.auth, payload: { decision: 'approve', categories } });
  if (r.statusCode !== 200) throw new Error('instructor approve failed ' + r.body);
  return ap.json().id as string;
}

/** RR-184: THE NET's own events (registration, tickets, check-in, surveys) are posted by THE NET's events office. This makes an active
 *  member whose owner also holds the events office role, so events it posts are THE NET events. Member events have no registration. */
export async function makeNetworkHost(t: TestApp, admin: User, name = 'THE NET Events') {
  const m = await makeActiveMember(t, admin, name);
  await enableMfa(t, m.user);
  await t.db.system(s => s.query(`insert into admin_role_assignments(user_id, role_id) select $1, id from admin_roles where key = 'events_admin'`, [m.user.id]));
  return m;
}
