// Builds real test records through THE NET API (and one database step that mirrors scripts/create-first-admin.ts),
// so the mobile end-to-end run reads live data. Development or test databases only.
import { createHmac, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const API = process.env.API_URL ?? 'http://localhost:4000';
const OWNER_DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
if (!/\/thenet_(dev|test|load)$/.test(OWNER_DB)) throw new Error('fixture refuses to run outside a development or test database');
export const PASSWORD = 'correct horse battery staple';
const uniq = (p) => `${p}${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;

export async function call(method, path, { token, body, ip } = {}) {
  const h = { 'x-thenet-association': 'the-net' };
  if (token) h.authorization = `Bearer ${token}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  if (ip) h['x-forwarded-for'] = ip;
  const r = await fetch(API + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = {}; try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  return { status: r.status, json };
}
async function ok(method, path, opts, want = [200, 201]) {
  const r = await call(method, path, opts);
  if (!want.includes(r.status)) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = ''; for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', key).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const psql = (sql, vars = []) => execFileSync('psql', [OWNER_DB, '-qtAX', '-v', 'ON_ERROR_STOP=1', ...vars.flatMap((v, i) => ['-v', `p${i + 1}=${v}`]), '-c', sql], { encoding: 'utf8' }).trim();

export async function register(name) {
  const email = `${uniq('mob')}@example.org`;
  const r = await ok('POST', '/v1/auth/register', { body: { email, password: PASSWORD, displayName: name, client: 'mobile' } });
  return { id: r.userId, email, token: r.token, name };
}

export async function makeAdmin() {
  const u = await register('Mobile Test Admin');
  const s = await ok('POST', '/v1/auth/mfa/setup', { token: u.token });
  await ok('POST', '/v1/auth/mfa/enable', { token: u.token, body: { code: totp(s.secret) } });
  execFileSync('psql', [OWNER_DB, '-qtAX', '-v', 'ON_ERROR_STOP=1', '-c', `insert into admin_role_assignments(user_id, role_id) select '${u.id}', id from admin_roles where key = 'super_admin'`]);
  return u;
}

let plan = null;
export async function makeMember(admin, name) {
  const u = await register(name + ' Owner');
  const ind = psql(`select id from industries where slug = 'construction'`);
  const b = await ok('POST', '/v1/businesses', { token: u.token, body: { legalName: name + ' LLC', displayName: name, primaryIndustryId: Number(ind), city: 'Dallas', region: 'TX', servicesText: 'Commercial services for Dallas businesses' } });
  const ap = await ok('POST', '/v1/membership/applications', { token: u.token, body: { businessId: b.id, attest: true } });
  await ok('POST', `/v1/admin/applications/${ap.applicationId}/decision`, { token: admin.token, body: { decision: 'approve', payOutside: 'Pays the office by check' } });
  if (!plan) {
    plan = (await ok('POST', '/v1/admin/plans', { token: admin.token, body: { key: uniq('mobile_').replace(/[^a-z0-9_]/g, '').slice(0, 30), nameEn: 'Mobile test plan', nameEs: 'Plan de prueba', priceCents: 5000, interval: 'month' } })).id;
    await ok('POST', `/v1/admin/plans/${plan}/activate`, { token: admin.token, body: { active: true } });
  }
  const paid = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  await ok('POST', `/v1/admin/memberships/${b.id}/manual-payment`, { token: admin.token, body: { planId: plan, paidThrough: paid, reference: 'Mobile test check' } });
  return { user: u, business: b, name };
}

const thisMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' }).format(new Date()) + '-01';

/** A current-month Spotlight of the Month that has passed consent, approval and the scheduler. showApp decides the mobile home page. */
export async function makeSpotlight(admin, m, { showApp, showWeb = true, headline }) {
  const iv = (await ok('POST', '/v1/spotlight/interviews', { token: m.user.token, body: { businessId: m.business.id, preferredMonth: thisMonth().slice(0, 7), topics: 'How we serve Dallas businesses' } })).id;
  await ok('POST', `/v1/spotlight/interviews/${iv}`, { token: admin.token, body: { action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' } });
  await ok('POST', `/v1/spotlight/interviews/${iv}`, { token: admin.token, body: { action: 'recorded' } });
  await ok('POST', `/v1/spotlight/interviews/${iv}`, { token: m.user.token, body: { action: 'consent' } });
  const f = await ok('POST', '/v1/spotlight/features', { token: admin.token, body: { month: thisMonth(), businessId: m.business.id, interviewId: iv, headline,
    story: `${m.name} has served Dallas–Fort Worth businesses for years and met new partners through THE NET.`, showApp, showWeb, allowMultiple: true, publishAt: new Date(Date.now() - 60000).toISOString() } });
  // Website RR-217: the business owner approves the exact headline and story before THE NET schedules it.
  await ok('POST', `/v1/spotlight/features/${f.id}/wording`, { token: m.user.token, body: { revision: f.revision ?? 1, approve: true } });
  await ok('POST', `/v1/spotlight/features/${f.id}/status`, { token: admin.token, body: { action: 'approve' } });
  return f.id;
}

// Website RR-184: only THE NET's own events take sign-up. Fixture events are made THE NET events by the events office (admin) unless
// network is false, so the registration, ticket and check-in tests keep working; member events are announce, invite and co-host only.
export async function makeEvent(admin, m, title, daysAhead = 5, network = true) {
  const start = new Date(Date.now() + daysAhead * 864e5); const end = new Date(start.getTime() + 2 * 3600e3);
  const e = await ok('POST', '/v1/events', { token: m.user.token, body: { organizerBusinessId: m.business.id, kind: 'networking', title, description: 'Members meet and trade referrals.',
    startsAt: start.toISOString(), endsAt: end.toISOString(), timeZone: 'America/Chicago', venueName: 'Main Street Hall', address: '100 Main St, Dallas, TX', visibility: 'public', guestEligibility: 'public',
    cancellationPolicy: 'Cancel any time before the event.' } });
  if (network) await ok('POST', `/v1/events/${e.id}/network`, { token: admin.token, body: { networkEvent: true } });
  await ok('POST', `/v1/events/${e.id}/publish`, { token: m.user.token });
  // Public events wait for an administrator's approval before they list.
  await ok('POST', `/v1/events/${e.id}/review`, { token: admin.token, body: { decision: 'approve', reason: 'Approved for the mobile test run' } });
  return e.id;
}

export async function makeCard(m) {
  await ok('PUT', '/v1/cards/mine', { token: m.user.token, body: { businessId: m.business.id, personName: m.user.name, personTitle: 'Owner', phone: '214-555-0100', phoneLevel: 'members', nameLevel: 'public' } });
  return (await ok('GET', `/v1/cards/mine?businessId=${m.business.id}`, { token: m.user.token })).card.token;
}

export async function reportRevenue(from, to, amountCents) {
  return ok('POST', '/v1/revenue-reports', { token: to.user.token, body: { businessId: to.business.id, fromBusinessId: from.business.id, amountCents, earnedOn: new Date().toISOString().slice(0, 10) } });
}

/** CRM contacts for a business, enough to need a second page in the app (pages of 25). */
export async function makeContacts(m, tag, n = 30) {
  const ids = [];
  for (let i = 1; i <= n; i++) {
    const r = await ok('POST', `/v1/crm/${m.business.id}/contacts`, { token: m.user.token, body: { firstName: `Contact${String(i).padStart(2, '0')}`, lastName: `Lead ${tag}`,
      ...(i === 1 ? { email: `contact01-${tag}@example.org`, phone: '214-555-0101', title: 'Office manager' } : {}) } });
    ids.push(r.contact.id);
  }
  return ids;
}

/** Published feed posts by a business, enough to need a second page of the feed (pages of 25). */
export async function makePosts(m, tag, n = 30) {
  for (let i = 1; i <= n; i++) await ok('POST', '/v1/social/posts', { token: m.user.token, body: { kind: 'text', body: `Paging post ${String(i).padStart(2, '0')} ${tag}`, businessId: m.business.id, visibility: 'public' } });
}

export async function buildAll() {
  const admin = await makeAdmin();
  const tag = Date.now().toString(36).slice(-5);
  const a = await makeMember(admin, `Alpha Roofing ${tag}`);
  const b = await makeMember(admin, `Beta Bakery ${tag}`);
  const c = await makeMember(admin, `Gamma Insurance ${tag}`);
  const spotApp = await makeSpotlight(admin, a, { showApp: true, headline: `Alpha Roofing ${tag} keeps Dallas dry` });
  const spotWebOnly = await makeSpotlight(admin, c, { showApp: false, headline: `Gamma Insurance ${tag} web only story` });
  const eventId = await makeEvent(admin, a, `Rooftop Mixer ${tag}`);
  const cardToken = await makeCard(a);
  // A canceled event that starts sooner than the mixer: the API still lists it, the app must not put it on the home strip unlabeled.
  const canceledId = await makeEvent(admin, b, `Canceled Breakfast ${tag}`, 1);
  await ok('POST', `/v1/events/${canceledId}/cancel`, { token: b.user.token, body: { reason: 'The venue closed for repairs.' } });
  await reportRevenue(a, c, 125000);
  await reportRevenue(b, a, 40000);
  await reportRevenue(c, b, 10000);
  const contactIds = await makeContacts(b, tag);
  await makePosts(c, tag);
  // This month's reports, built the way the monthly worker builds them on the first of the month.
  await ok('POST', '/v1/monthly-reports/generate', { token: admin.token, body: { period: new Date().toISOString().slice(0, 7) } });
  return { admin, a, b, c, tag, spotApp, spotWebOnly, eventId, canceledId, cardToken, contactIds };
}

/** Marks a test account's mobile number as verified. The API has no number check yet (no texting provider), so the test sets it the way that check will. */
export function setVerifiedPhone(userId, phone = '+12145550147') {
  if (!/^\+[1-9]\d{7,14}$/.test(phone) || !/^[0-9a-f-]{36}$/.test(userId)) throw new Error('bad test phone or user id');
  psql(`update users set phone_e164 = '${phone}', phone_verified_at = now() where id = '${userId}'`);
}
