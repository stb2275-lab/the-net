// RR-117 (C21-0134, C21-0139; matching member app R-122): each member's invitation link and QR code with applications from the link and how
// many were approved; the office sees who invited an applicant; the eight-step getting started checklist from the member's own records; and
// the office's onboarding view with only the five steps anyone can see, least complete first.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeBusiness, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let membership: User; let moderator: User; let a: M; let b: M;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u ? u.auth : {}, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); membership = await makeAdmin(t, 'membership_admin'); moderator = await makeAdmin(t, 'content_moderator');
  a = await makeActiveMember(t, admin, `Invite Alpha ${n}`); b = await makeActiveMember(t, admin, `Invite Beta ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('invitation link', () => {
  it('gives the link, counts applications from it and approvals, and shows the office who invited them', async () => {
    const link = (await go(a.user, 'GET', `/v1/onboarding/invite-link?businessId=${a.business.id}`)).json();
    expect(link).toEqual({ url: `${t.app.cfg.PUBLIC_WEB_URL}/join?ref=${encodeURIComponent(a.business.slug)}`, applications: 0, approved: 0 });
    expect((await go(b.user, 'GET', `/v1/onboarding/invite-link?businessId=${a.business.id}`)).statusCode).toBe(403);
    const svg = await go(a.user, 'GET', `/v1/onboarding/invite-link.svg?businessId=${a.business.id}`);
    expect(svg.statusCode).toBe(200); expect(svg.headers['content-type']).toMatch(/image\/svg\+xml/); expect(svg.body).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
    const apply = async (name: string, source: 'link' | 'chosen') => {
      const u = await register(t, `${name} Owner`); const biz = await makeBusiness(t, u, name);
      const r = await go(u, 'POST', '/v1/membership/applications', { businessId: biz.id, attest: true, referredBy: source === 'link' ? { slug: a.business.slug, source } : { businessId: a.business.id, source } });
      expect(r.statusCode).toBe(201); return r.json().applicationId as string;
    };
    const one = await apply(`Link One ${n}`, 'link'); await apply(`Link Two ${n}`, 'link'); await apply(`Named ${n}`, 'chosen');
    expect((await go(a.user, 'GET', `/v1/onboarding/invite-link?businessId=${a.business.id}`)).json()).toMatchObject({ applications: 2, approved: 0 });
    const list = (await go(admin, 'GET', '/v1/admin/applications?status=submitted')).json().applications;
    expect(list.find((x: any) => x.id === one).invitedBy).toEqual({ name: `Invite Alpha ${n}`, source: 'link' });
    expect(list.find((x: any) => x.business.name === `Named ${n}`).invitedBy).toEqual({ name: `Invite Alpha ${n}`, source: 'chosen' });
    expect((await go(admin, 'POST', `/v1/admin/applications/${one}/decision`, { decision: 'approve', payOutside: 'Pays the office by check' })).statusCode).toBe(200);
    expect((await go(a.user, 'GET', `/v1/onboarding/invite-link?businessId=${a.business.id}`)).json()).toMatchObject({ applications: 2, approved: 1 });
  });
});

describe('getting started checklist', () => {
  it('works out eight steps from the member\'s own records', async () => {
    const get = () => go(b.user, 'GET', `/v1/onboarding/checklist?businessId=${b.business.id}`).then(r => r.json());
    let c = await get();
    expect(c.steps.map((s: any) => s.key)).toEqual(['profile', 'logo', 'social', 'post', 'community', 'event', 'contact', 'invite']);
    expect(c.steps.find((s: any) => s.key === 'profile').done).toBe(true);
    expect(c).toMatchObject({ done: 1, total: 8, percent: 13 });
    expect((await go(b.user, 'PATCH', `/v1/businesses/${b.business.id}`, { socialLinks: ['http://example.org/x'] })).statusCode).toBe(400);
    expect((await go(b.user, 'PATCH', `/v1/businesses/${b.business.id}`, { socialLinks: Array.from({ length: 9 }, (_, i) => `https://example.org/${i}`) })).statusCode).toBe(400);
    expect((await go(b.user, 'PATCH', `/v1/businesses/${b.business.id}`, { socialLinks: [`https://www.linkedin.com/company/beta-${n}`] })).statusCode).toBe(200);
    expect((await go(null, 'GET', `/v1/businesses/${b.business.id}`)).json().business.socialLinks).toEqual([`https://www.linkedin.com/company/beta-${n}`]);
    const assoc = `(select association_id from businesses where id = $1)`;
    await sys(`insert into posts(association_id, business_id, author_user_id, kind, visibility, status, published_at, body) values (${assoc}, $1, $2, 'text', 'public', 'published', now(), 'Hello')`, [b.business.id, b.user.id]);
    const com = (await sys(`insert into industry_communities(association_id, slug, name, created_by) values (${assoc}, $2, $3, $4) returning id`, [b.business.id, `onb-${n}`, `Onboard ${n}`, admin.id])).rows[0].id;
    await sys('insert into industry_community_members(community_id, user_id) values ($1, $2)', [com, b.user.id]);
    expect((await go(b.user, 'POST', `/v1/crm/${b.business.id}/contacts`, { firstName: 'First', lastName: 'Contact' })).statusCode).toBeLessThan(300);
    c = await get();
    expect(Object.fromEntries(c.steps.map((s: any) => [s.key, s.done]))).toEqual({ profile: true, logo: false, social: true, post: true, community: true, event: false, contact: true, invite: false });
    expect(c).toMatchObject({ done: 5, total: 8, percent: 63 });
    expect((await go(a.user, 'GET', `/v1/onboarding/checklist?businessId=${b.business.id}`)).statusCode).toBe(403);
  });
});

describe('office onboarding view', () => {
  it('lists active members with approval date, the five public steps and who invited them, least complete first, for members.read only', async () => {
    const r = await go(membership, 'GET', '/v1/onboarding/admin');
    expect(r.statusCode).toBe(200);
    const rows = r.json().members;
    const beta = rows.find((x: any) => x.businessId === b.business.id);
    expect(beta).toMatchObject({ name: `Invite Beta ${n}`, steps: { profile: true, logo: false, social: true, firstPost: true, community: true }, stepsDone: 4, invitedBy: null });
    expect(beta.approvedAt).toMatch(/^\d{4}-/);
    expect(Object.keys(beta.steps)).toEqual(['profile', 'logo', 'social', 'firstPost', 'community']);
    const linked = rows.find((x: any) => x.name === `Link One ${n}`);
    expect(linked).toBeUndefined(); // approved but not paid: not an active member yet
    const done = rows.map((x: any) => x.stepsDone);
    expect(done).toEqual([...done].sort((x: number, y: number) => x - y));
    expect((await go(moderator, 'GET', '/v1/onboarding/admin')).statusCode).toBe(403);
    expect((await go(a.user, 'GET', '/v1/onboarding/admin')).statusCode).toBe(403);
  });
});
