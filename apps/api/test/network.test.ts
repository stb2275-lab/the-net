import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, makeBusiness, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let applicant: User;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/network' + url, headers: u.auth, payload: payload as any });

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

describe('one-to-ones', () => {
  it('request, accept one of the proposed times, and keep it between the two businesses', async () => {
    const times = [new Date(Date.now() + 2 * 864e5).toISOString(), new Date(Date.now() + 3 * 864e5).toISOString()];
    const r = await inj(a.user, 'POST', '/one-to-ones', { businessId: a.business.id, partnerBusinessId: b.business.id, proposedTimes: times, location: 'Coffee on Main' });
    expect(r.statusCode).toBe(201);
    const id = r.json().id;
    expect((await inj(a.user, 'POST', `/one-to-ones/${id}`, { action: 'accept', scheduledAt: times[0] })).statusCode).toBe(403);
    expect((await inj(b.user, 'POST', `/one-to-ones/${id}`, { action: 'accept', scheduledAt: new Date().toISOString() })).json().error).toBe('choose_proposed_time');
    expect((await inj(b.user, 'POST', `/one-to-ones/${id}`, { action: 'accept', scheduledAt: times[1] })).statusCode).toBe(200);
    expect((await inj(b.user, 'POST', `/one-to-ones/${id}`, { action: 'complete' })).json().error).toBe('not_yet');
    const list = (await inj(b.user, 'GET', `/one-to-ones?businessId=${b.business.id}`)).json().oneToOnes;
    expect(list[0]).toMatchObject({ viewer: 'partner', status: 'accepted' });
    expect((await inj(c.user, 'GET', `/one-to-ones?businessId=${a.business.id}`)).statusCode).toBe(403);
  });
});

describe('quote requests', () => {
  it('open request, responses from other members, award closes the rest', async () => {
    const r = await inj(a.user, 'POST', '/quotes', { businessId: a.business.id, title: 'Office insurance review', details: 'Two locations in Dallas', budgetCents: 300000 });
    const id = r.json().id;
    const incoming = (await inj(b.user, 'GET', `/quotes?businessId=${b.business.id}&box=incoming`)).json().quotes;
    expect(incoming.map((x: any) => x.id)).toContain(id);
    const s1 = await inj(b.user, 'POST', `/quotes/${id}/responses`, { businessId: b.business.id, amountCents: 280000, details: 'Annual review and quote' });
    expect(s1.statusCode).toBe(201);
    expect((await inj(b.user, 'POST', `/quotes/${id}/responses`, { businessId: b.business.id, amountCents: 1, details: 'Second try' })).json().error).toBe('already_quoted');
    await inj(c.user, 'POST', `/quotes/${id}/responses`, { businessId: c.business.id, amountCents: 310000, details: 'Alternative quote' });
    expect((await inj(a.user, 'POST', `/quotes/${id}/responses`, { businessId: a.business.id, amountCents: 1, details: 'Own request' })).json().error).toBe('own_request');
    expect([403, 404]).toContain((await inj(b.user, 'POST', `/quotes/${id}/award`, { responseId: s1.json().id })).statusCode);
    expect((await inj(a.user, 'POST', `/quotes/${id}/award`, { responseId: s1.json().id })).statusCode).toBe(200);
    const d = (await inj(a.user, 'GET', `/quotes/${id}`)).json();
    expect(d.quote.status).toBe('awarded');
    expect(d.responses.map((x: any) => x.status).sort()).toEqual(['accepted', 'declined']);
    const cView = (await inj(c.user, 'GET', `/quotes/${id}`)).json();
    expect(cView.responses.length).toBe(1);
  });
  it('a direct request is not visible to other members', async () => {
    const r = await inj(a.user, 'POST', '/quotes', { businessId: a.business.id, providerBusinessId: b.business.id, title: 'Direct ask', details: 'Only for Beta' });
    expect((await inj(c.user, 'GET', `/quotes/${r.json().id}`)).statusCode).toBe(404);
  });
});

describe('jobs, discussions and resources', () => {
  it('jobs need an application route and are visible to active members only', async () => {
    expect((await inj(a.user, 'POST', '/jobs', { businessId: a.business.id, title: 'Estimator', kind: 'full_time', description: 'Estimate commercial roofing projects across DFW.' })).json().error).toBe('apply_method_required');
    expect((await inj(a.user, 'POST', '/jobs', { businessId: a.business.id, title: 'Estimator', kind: 'full_time', description: 'Estimate commercial roofing projects across DFW.', applyEmail: 'jobs@alpha.example.org' })).statusCode).toBe(201);
    expect((await inj(b.user, 'GET', '/jobs?q=estimator')).json().jobs.length).toBe(1);
    expect((await inj(applicant, 'GET', '/jobs')).json().jobs.length).toBe(0);
  });
  it('discussions take replies and notify the author', async () => {
    const d = await inj(a.user, 'POST', '/discussions', { category: 'marketing', title: 'Best local print shop', body: 'Who do you use for yard signs' });
    expect(d.statusCode).toBe(201);
    expect((await inj(b.user, 'POST', `/discussions/${d.json().id}/replies`, { body: 'We use a member, ask me.' })).statusCode).toBe(201);
    const got = (await inj(a.user, 'GET', `/discussions/${d.json().id}`)).json();
    expect(got.replies.length).toBe(1);
    expect((await inj(applicant, 'GET', '/discussions')).statusCode).toBe(403);
    const n = await t.db.system(s => s.query(`select count(*)::int n from notifications where user_id = $1 and event_key = 'discussion.reply'`, [a.user.id]));
    expect(n.rows[0].n).toBe(1);
  });
  it('resources must link to https and only the owner removes one', async () => {
    expect((await inj(a.user, 'POST', '/resources', { title: 'SBA guide', kind: 'official_source', category: 'Funding', url: 'http://sba.gov' })).statusCode).toBe(400);
    expect((await inj(a.user, 'POST', '/resources', { title: 'SBA guide', kind: 'official_source', category: 'Funding', url: 'https://www.sba.gov/funding-programs' })).statusCode).toBe(400);
    const r = await inj(a.user, 'POST', '/resources', { title: 'SBA guide', kind: 'official_source', category: 'Funding', url: 'https://www.sba.gov/funding-programs',
      source: 'U.S. Small Business Administration', usageRights: 'public_domain', version: '2026', reviewOn: '2026-01-01' });
    expect(r.statusCode).toBe(201);
    const listed = (await inj(a.user, 'GET', '/resources?reviewDue=true')).json().resources.find((x: any) => x.id === r.json().id);
    expect(listed).toMatchObject({ source: 'U.S. Small Business Administration', usageRights: 'public_domain', version: '2026', reviewOn: '2026-01-01', reviewDue: true, mine: true });
    expect((await inj(b.user, 'PATCH', `/resources/${r.json().id}`, { version: 'x' })).statusCode).toBe(404);
    expect((await inj(a.user, 'PATCH', `/resources/${r.json().id}`, { reviewOn: '2099-01-01' })).statusCode).toBe(200);
    expect((await inj(b.user, 'DELETE', `/resources/${r.json().id}`)).statusCode).toBe(404);
    expect((await inj(a.user, 'DELETE', `/resources/${r.json().id}`)).statusCode).toBe(200);
  });
});

describe('Business Wanted and bartering', () => {
  it('a barter needs both sides, responses go to the poster, acceptance marks it matched', async () => {
    expect((await inj(a.user, 'POST', '/exchange', { businessId: a.business.id, kind: 'barter', title: 'Roof inspection for bookkeeping', details: 'Trade services' })).json().error).toBe('barter_terms');
    const p = await inj(a.user, 'POST', '/exchange', { businessId: a.business.id, kind: 'barter', title: 'Roof inspection for bookkeeping', details: 'Trade services', offering: 'One roof inspection', seeking: 'One month of bookkeeping', estimatedValueCents: 45000 });
    const id = p.json().id;
    const r = await inj(b.user, 'POST', `/exchange/${id}/responses`, { businessId: b.business.id, message: 'We can do bookkeeping for a month.' });
    expect(r.statusCode).toBe(201);
    expect((await inj(c.user, 'GET', `/exchange/${id}`)).json().responses.length).toBe(0);
    expect((await inj(a.user, 'POST', `/exchange/${id}/responses/${r.json().id}`, { decision: 'accepted' })).statusCode).toBe(200);
    expect((await inj(a.user, 'GET', `/exchange/${id}`)).json().post.status).toBe('matched');
    const w = await inj(b.user, 'POST', '/exchange', { businessId: b.business.id, kind: 'wanted', title: 'Need a videographer', details: 'Half day shoot in Fort Worth' });
    expect(w.statusCode).toBe(201);
    expect((await inj(c.user, 'GET', '/exchange?kind=wanted')).json().posts.length).toBe(1);
  });
});

describe('message a member business', () => {
  it('opens one direct conversation with the business lead and reuses it', async () => {
    const x = await inj(a.user, 'POST', '/message-business', { businessId: b.business.id });
    expect(x.statusCode).toBe(200);
    const y = await inj(a.user, 'POST', '/message-business', { businessId: b.business.id });
    expect(y.json().id).toBe(x.json().id);
    const s = await t.app.inject({ method: 'POST', url: `/v1/messages/conversations/${x.json().id}/messages`, headers: a.user.auth, payload: { body: 'Hello from Alpha' } });
    expect(s.statusCode).toBe(201);
    const inbox = (await t.app.inject({ method: 'GET', url: '/v1/messages/conversations', headers: b.user.auth })).json();
    expect(inbox.conversations[0].unread).toBe(1);
  });
});
