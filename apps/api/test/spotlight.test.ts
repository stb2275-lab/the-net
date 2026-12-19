import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, makeBusiness, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let applicant: User;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u ? u.auth : {}, payload: payload as any });
const wording = async (u: User, id: string) => { const rev = (await t.db.system(s => s.query('select editorial_revision r from spotlight_features where id = $1', [id]))).rows[0].r; const r = await inj(u, 'POST', `/features/${id}/wording`, { revision: rev, approve: true }); expect(r.statusCode, r.body).toBe(200); };
const nextMonth = () => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + 1, 1); return d.toISOString().slice(0, 10); };

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Alpha Roofing');
  b = await makeActiveMember(t, admin, 'Beta Insurance');
  c = await makeActiveMember(t, admin, 'Gamma Plumbing');
  applicant = await register(t, 'Applicant');
  await makeBusiness(t, applicant, 'Applicant Co');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Spotlight', () => {
  let interview = ''; let feature = '';
  it('a member requests an interview, the team schedules and records it, and the member consents', async () => {
    const r = await inj(a.user, 'POST', '/interviews', { businessId: a.business.id, preferredMonth: nextMonth(), topics: 'Thirty years of roofing in Dallas' });
    expect(r.statusCode).toBe(201);
    interview = r.json().id;
    expect((await inj(a.user, 'POST', '/interviews', { businessId: a.business.id, preferredMonth: nextMonth(), topics: 'Again please' })).json().error).toBe('interview_open');
    expect((await inj(a.user, 'POST', `/interviews/${interview}`, { action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString() })).statusCode).toBe(403);
    expect((await inj(admin, 'POST', `/interviews/${interview}`, { action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' })).statusCode).toBe(200);
    expect((await inj(admin, 'POST', `/interviews/${interview}`, { action: 'recorded' })).statusCode).toBe(200);
  });
  it('a feature cannot be published until the member consents; a future month stays hidden until its month', async () => {
    const f = await inj(admin, 'POST', '/features', { month: nextMonth(), businessId: a.business.id, interviewId: interview, headline: 'Alpha Roofing keeps Dallas dry', story: 'A family business that has roofed Dallas homes and offices for three decades.' });
    expect(f.statusCode).toBe(201);
    feature = f.json().id;
    expect((await inj(admin, 'POST', `/features/${feature}/publish`, { publish: true })).json().error).toBe('consent_required');
    expect((await inj(a.user, 'POST', `/interviews/${interview}`, { action: 'consent' })).statusCode).toBe(200);
    expect((await inj(admin, 'POST', `/features/${feature}/publish`, { publish: true })).json().error).toBe('wording_approval_required');
    await wording(a.user, feature);
    expect((await inj(admin, 'POST', `/features/${feature}/publish`, { publish: true })).statusCode).toBe(200);
    const pub = (await inj(null, 'GET', '/features')).json().features;
    expect(pub.some((x: {id:string}) => x.id === feature)).toBe(false); // future month
    expect((await inj(admin, 'POST', '/features', { month: nextMonth(), businessId: b.business.id, headline: 'Another one', story: 'This month is already taken by another member.' })).json().error).toBe('month_taken');
  });
  it('a published current month feature is public (F-13)', async () => {
    const thisMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' }).format(new Date());
    const iv = (await inj(b.user, 'POST', '/interviews', { businessId: b.business.id, preferredMonth: thisMonth, topics: 'How Beta Insurance helps after a storm' })).json().id;
    await inj(admin, 'POST', `/interviews/${iv}`, { action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' });
    await inj(admin, 'POST', `/interviews/${iv}`, { action: 'recorded' });
    expect((await inj(b.user, 'POST', `/interviews/${iv}`, { action: 'consent' })).statusCode).toBe(200);
    const f = await inj(admin, 'POST', '/features', { month: thisMonth, businessId: b.business.id, interviewId: iv, headline: 'Beta Insurance stands by Dallas', story: 'An agency that walks members through every claim after a storm.' });
    expect(f.statusCode).toBe(201);
    const before = (await inj(null, 'GET', '/features')).json().features;
    expect(before.some((x: { id: string }) => x.id === f.json().id)).toBe(false);
    await wording(b.user, f.json().id);
    expect((await inj(admin, 'POST', `/features/${f.json().id}/publish`, { publish: true })).statusCode).toBe(200);
    const pub = (await inj(null, 'GET', '/features')).json().features;
    expect(pub.some((x: { id: string }) => x.id === f.json().id)).toBe(true);
    expect(pub.some((x: { id: string }) => x.id === feature)).toBe(false);
  });
});

describe('content library and share scoreboard', () => {
  it('team photos and documents wait for the business to approve them before members see them', async () => {
    const i = await inj(admin, 'POST', '/library', { businessId: a.business.id, kind: 'photo', title: 'Team photo at the expo', url: 'https://img.example.org/alpha-expo.jpg' });
    expect(i.statusCode).toBe(201);
    expect((await inj(b.user, 'GET', `/library?businessId=${a.business.id}`)).json().items.length).toBe(0);
    expect((await inj(a.user, 'POST', `/library/${i.json().id}/approve`, { approve: true })).statusCode).toBe(200);
    expect((await inj(b.user, 'GET', `/library?businessId=${a.business.id}`)).json().items.length).toBe(1);
  });
  it('counts recorded shares of other members and refuses self-shares and repeats', async () => {
    expect((await inj(b.user, 'POST', '/shares', { businessId: b.business.id, featuredBusinessId: b.business.id, platform: 'linkedin', url: 'https://linkedin.example.org/p/1' })).json().error).toBe('own_business');
    expect((await inj(b.user, 'POST', '/shares', { businessId: b.business.id, featuredBusinessId: a.business.id, platform: 'linkedin', url: 'https://linkedin.example.org/p/1' })).statusCode).toBe(201);
    expect((await inj(b.user, 'POST', '/shares', { businessId: b.business.id, featuredBusinessId: a.business.id, platform: 'linkedin', url: 'https://linkedin.example.org/p/1' })).json().error).toBe('already_recorded');
    await inj(b.user, 'POST', '/shares', { businessId: b.business.id, featuredBusinessId: c.business.id, platform: 'facebook', url: 'https://facebook.example.org/p/2' });
    const s = (await inj(b.user, 'GET', `/scoreboard?businessId=${b.business.id}`)).json();
    expect(s.mine).toMatchObject({ given: 2, membersFeatured: 2, goal: 3 });
    expect(s.leaders[0]).toMatchObject({ name: 'Beta Insurance', given: 2 });
    expect((await inj(applicant, 'GET', '/scoreboard')).statusCode).toBe(403);
  });
});

describe('sponsors', () => {
  it('tiers come from the association, approval places the sponsor publicly', async () => {
    const tier = await inj(admin, 'POST', '/sponsors/tiers', { key: 'founding', name: 'Founding sponsor', rank: 1, benefits: ['Logo on every page'] });
    expect(tier.statusCode).toBe(201);
    expect((await inj(a.user, 'POST', '/sponsors/tiers', { key: 'x1', name: 'Nope' })).statusCode).toBe(403);
    const app1 = await inj(c.user, 'POST', '/sponsors/applications', { businessId: c.business.id, tierId: tier.json().id, message: 'We would like to support the network' });
    expect(app1.statusCode).toBe(201);
    // Other test files approve sponsors at the same time, so look only at this test's own sponsor (verifier note on RR-100/101).
    const mine = async () => (await inj(null, 'GET', '/sponsors/current')).json().sponsors.filter((x: any) => x.businessId === c.business.id);
    expect(await mine()).toEqual([]);
    // Approval now follows the join steps in /v1/sponsorship (agreement, signature, approval); see sponsorship.test.ts.
    const sp = (u: User, url: string, payload?: unknown) => t.app.inject({ method: 'POST', url: '/v1/sponsorship' + url, headers: u.auth, payload: payload as any });
    const id = app1.json().id;
    const pdf = Buffer.from('%PDF-1.4\n% agreement\n%%EOF').toString('base64');
    const ag = (await sp(admin, `/applications/${id}/agreement`, { title: 'Sponsorship agreement', fileName: 'agreement.pdf', contentBase64: pdf })).json();
    expect((await sp(c.user, `/applications/${id}/sign`, { fullName: 'Gamma Owner', title: 'Owner', agreementSha256: ag.sha256, agree: true })).statusCode).toBe(200);
    expect((await sp(admin, `/applications/${id}/decision`, { decision: 'approved', note: 'Welcome aboard' })).statusCode).toBe(200);
    expect(await mine()).toEqual([expect.objectContaining({ name: 'Gamma Plumbing', tier: 'Founding sponsor' })]);
  });
});

describe('collaboration rooms and pairings', () => {
  it('rooms are readable after joining and posts are stored encrypted', async () => {
    const r = await inj(a.user, 'POST', '/rooms', { name: 'Construction trades room', kind: 'industry', businessId: a.business.id });
    expect(r.statusCode).toBe(201);
    const id = r.json().id;
    expect((await inj(b.user, 'GET', `/rooms/${id}`)).statusCode).toBe(403);
    expect((await inj(b.user, 'POST', `/rooms/${id}/join`, { businessId: b.business.id })).statusCode).toBe(200);
    expect((await inj(b.user, 'POST', `/rooms/${id}/posts`, { body: 'Anyone need a bonding agent' })).statusCode).toBe(201);
    const got = (await inj(a.user, 'GET', `/rooms/${id}`)).json();
    expect(got.posts[0].body).toBe('Anyone need a bonding agent');
    const raw = await t.db.system(s => s.query('select body_enc from collab_room_posts where room_id = $1', [id]));
    expect(raw.rows[0].body_enc).not.toContain('bonding');
  });
  it('monthly pairings pair members once and give each pair a private room', async () => {
    const m = nextMonth();
    const g = await inj(admin, 'POST', '/pairings/generate', { month: m });
    expect(g.statusCode).toBe(200);
    expect(g.json().pairs).toBeGreaterThanOrEqual(1);
    expect((await inj(admin, 'POST', '/pairings/generate', { month: m })).json().error).toBe('month_done');
    const mine = (await inj(a.user, 'GET', `/pairings?businessId=${a.business.id}`)).json().pairings;
    if (mine.length) expect((await inj(a.user, 'GET', `/rooms/${mine[0].roomId}`)).statusCode).toBe(200);
  });
});
