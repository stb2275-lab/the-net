// Click-test seed (local only, not committed). Builds realistic records through the real endpoints.
import { writeFileSync } from 'node:fs';
import { makeApp, register, enableMfa, makeBusiness, ensurePlan, approveInstructor, industryId, type User } from './test/helpers.js';

const env = { DATABASE_URL: 'postgres://thenet_app:devapp@localhost/thenet_dev', DATABASE_URL_OWNER: 'postgres://thenet_owner:devowner@localhost/thenet_dev', FIELD_ENCRYPTION_KEY: process.env.FIELD_ENCRYPTION_KEY!, NODE_ENV: 'development' };
const t = await makeApp(env);
const log: string[] = [];
async function call(u: User | null, method: string, url: string, payload?: unknown) {
  const r = await t.app.inject({ method: method as any, url, headers: u ? u.auth : {}, payload: payload as any, remoteAddress: `10.9.${Math.floor(Math.random()*250)}.${Math.floor(Math.random()*250)+1}` });
  if (r.statusCode >= 300) log.push(`${method} ${url} -> ${r.statusCode} ${r.body.slice(0, 200)}`);
  try { return { code: r.statusCode, body: r.json() }; } catch { return { code: r.statusCode, body: r.body }; }
}
const PW = 'correct horse battery staple';
const creds: Record<string, any> = {};

// Admin with MFA
const admin = await register(t, 'Office Administrator');
const mfa = await enableMfa(t, admin);
await t.db.system(s => s.query(`insert into admin_role_assignments(user_id, role_id) select $1, id from admin_roles where key = 'super_admin'`, [admin.id]));
creds.admin = { email: admin.email, password: PW, totpSecret: mfa.secret };
const plan = await ensurePlan(t, admin);

const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const members: Record<string, { user: User; business: { id: string; slug: string } }> = {};
const defs: [string, string, string, string][] = [
  ['roofer', 'Lone Star Roofing', 'construction', 'Commercial and residential roofing, storm repair and inspections across Dallas County'],
  ['cpa', 'Trinity Books CPA', 'construction', 'Bookkeeping, payroll and tax preparation for small businesses'],
  ['caterer', 'Oak Cliff Catering', 'construction', 'Corporate lunches and event catering for 20 to 400 guests'],
  ['realtor', 'Grand Prairie Realty', 'real-estate', 'Commercial leasing and office space for growing companies'],
  ['agency', 'Deep Ellum Marketing', 'construction', 'Social media, video and websites for local businesses'],
  ['sponsor', 'Frontier Community Bank', 'banking', 'Small business loans, lines of credit and treasury services'],
];
for (const [key, name, ind, services] of defs) {
  const u = await register(t, name.split(' ')[0] + ' Owner');
  const b = await call(u, 'POST', '/v1/businesses', { legalName: name + ' LLC', displayName: name, primaryIndustryId: await industryId(t, ind).catch(() => industryId(t)), city: 'Dallas', region: 'TX', servicesText: services });
  const ap = await call(u, 'POST', '/v1/membership/applications', { businessId: b.body.id, attest: true });
  await call(admin, 'POST', `/v1/admin/applications/${ap.body.applicationId}/decision`, { decision: 'approve', payOutside: 'Paid by check at the office' });
  const paid = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  await call(admin, 'POST', `/v1/admin/memberships/${b.body.id}/manual-payment`, { planId: plan, paidThrough: paid, reference: 'Check 10' + Object.keys(members).length });
  members[key] = { user: u, business: b.body };
  creds[key] = { email: u.email, password: PW, business: name, businessId: b.body.id, slug: b.body.slug };
}
// Visitor account with a business and an unpaid application (not a member)
const vis = await register(t, 'Prospect Owner');
const vb = await call(vis, 'POST', '/v1/businesses', { legalName: 'Cedar Hill Plumbing LLC', displayName: 'Cedar Hill Plumbing', primaryIndustryId: await industryId(t), city: 'Cedar Hill', region: 'TX', servicesText: 'Residential plumbing' });
await call(vis, 'POST', '/v1/membership/applications', { businessId: vb.body.id, attest: true });
creds.unpaid = { email: vis.email, password: PW, business: 'Cedar Hill Plumbing' };
const bare = await register(t, 'New Signup');
creds.bareAccount = { email: bare.email, password: PW };

const R = members.roofer!, C = members.cpa!, K = members.caterer!, RE = members.realtor!, A = members.agency!, S = members.sponsor!;
// Instructor
try { await approveInstructor(t, admin, C.user, ['funding']); } catch (e) { log.push('instructor ' + e); }
const course = await call(C.user, 'POST', '/v1/classroom/courses', { title: 'Getting your books loan ready', summary: 'What a lender wants to see from your bookkeeping before you apply', category: 'funding' });
if (course.body?.id) {
  const mod = await call(C.user, 'POST', `/v1/classroom/courses/${course.body.id}/modules`, { title: 'Start here' });
  await call(C.user, 'POST', `/v1/classroom/modules/${mod.body.id}/lessons`, { title: 'The three reports a lender asks for', kind: 'text', body: 'Profit and loss, balance sheet and a cash flow statement for the last two years.' });
  await call(admin, 'POST', `/v1/classroom/courses/${course.body.id}/status`, { status: 'published' });
}
creds.instructor = 'cpa';
// Listings
for (const [m, l] of [[R, { kind: 'service', name: 'Roof inspection', category: 'Roofing', description: 'Drone and hands-on roof inspection with a written report and photos.', pricingMode: 'fixed', priceCents: 25000, primaryAction: 'request_quote' }],
  [K, { kind: 'service', name: 'Office lunch for 25', category: 'Catering', description: 'Boxed lunches delivered and set up, with vegetarian options.', pricingMode: 'fixed', priceCents: 42500, primaryAction: 'request_quote' }],
  [A, { kind: 'service', name: 'Monthly social media package', category: 'Marketing', description: 'Twelve posts a month written, designed and scheduled for you.', pricingMode: 'fixed', priceCents: 90000, primaryAction: 'request_quote' }]] as const) {
  const r = await call(m.user, 'POST', '/v1/listings', { ...l, businessId: m.business.id });
  if (r.body?.id) await call(m.user, 'POST', `/v1/listings/${r.body.id}/publish`, { publish: true });
}
// Posts
await call(R.user, 'POST', '/v1/social/posts', { kind: 'text', body: 'Storm season is coming. Happy to walk any member roof for free this month.', visibility: 'members', businessId: R.business.id });
await call(A.user, 'POST', '/v1/social/posts', { kind: 'text', body: 'Looking for two members to feature on our Friday video series. Reply here.', visibility: 'members', businessId: A.business.id });
// Member event and THE NET event
const me = await call(K.user, 'POST', '/v1/events', { organizerBusinessId: K.business.id, kind: 'networking', title: 'Oak Cliff Catering tasting night', description: 'Come taste the new fall menu and meet other members.', startsAt: inDays(9), endsAt: inDays(9, 20), timeZone: 'America/Chicago', address: '400 W Davis St, Dallas, TX' });
if (me.body?.id) await call(K.user, 'POST', `/v1/events/${me.body.id}/publish`);
const host = members.agency!;
await enableMfa(t, host.user);
await t.db.system(s => s.query(`insert into admin_role_assignments(user_id, role_id) select $1, id from admin_roles where key = 'events_admin'`, [host.user.id]));
const ne = await call(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'networking', title: 'THE NET monthly mixer', description: 'Monthly gathering of members to trade introductions.', startsAt: inDays(14), endsAt: inDays(14, 20), timeZone: 'America/Chicago', address: '1500 Marilla St, Dallas, TX' });
if (ne.body?.id) await call(host.user, 'POST', `/v1/events/${ne.body.id}/publish`);
// Shares, referrals, revenue
for (const [a, b, i] of [[A, R, 1], [A, K, 2], [R, C, 3], [K, RE, 4]] as const)
  await call(a.user, 'POST', '/v1/spotlight/shares', { businessId: a.business.id, featuredBusinessId: b.business.id, platform: 'linkedin', url: `https://www.linkedin.com/posts/audit-${i}`, reach: 400 * i });
await call(R.user, 'POST', '/v1/referrals', { fromBusinessId: R.business.id, toBusinessId: C.business.id, prospectLabel: 'Kessler Auto Body', summary: 'Owner needs a new bookkeeper before tax season' });
const today = new Date().toISOString().slice(0, 10);
await call(C.user, 'POST', '/v1/revenue-reports', { businessId: C.business.id, fromBusinessId: R.business.id, amountCents: 180000, earnedOn: today });
await call(R.user, 'POST', '/v1/revenue-reports', { businessId: R.business.id, fromBusinessId: RE.business.id, amountCents: 640000, earnedOn: today });
// Sponsor
const tier = await call(admin, 'POST', '/v1/spotlight/sponsors/tiers', { key: 'community_partner', name: 'Community partner', priceCents: 250000, interval: 'year', benefits: ['Logo on the sponsor page', 'One featured spotlight a quarter'] });
const sap = await call(S.user, 'POST', '/v1/spotlight/sponsors/applications', { businessId: S.business.id, tierId: tier.body?.id });
if (sap.body?.id) {
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF\n', 'latin1').toString('base64');
  const up = await call(admin, 'POST', `/v1/sponsorship/applications/${sap.body.id}/agreement`, { title: 'Sponsorship agreement', fileName: 'agreement.pdf', contentBase64: pdf });
  await call(S.user, 'POST', `/v1/sponsorship/applications/${sap.body.id}/sign`, { fullName: 'Frontier Owner', title: 'Owner', agreementSha256: up.body?.sha256, agree: true });
  await call(admin, 'POST', `/v1/sponsorship/applications/${sap.body.id}/decision`, { decision: 'approved', note: 'Approved' });
}
writeFileSync('/tmp/audit/creds.json', JSON.stringify(creds, null, 2));
writeFileSync('/tmp/audit/seed-log.txt', log.join('\n'));
console.log('seed done; failures:', log.length);
await t.app.close(); process.exit(0);
