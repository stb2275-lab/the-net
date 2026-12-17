// B-09 Portfolio and completed projects on the member story page. Owners and managers add, change and remove projects; public projects show on a
// published page of a business in good standing; members-only projects only to active members; private ones only to the business; a client is
// named only with recorded consent.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string; slug?: string } };
let t: TestApp; let admin: User; let owner: M; let member: M; let visitor: User; let slug = '';
const call = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/pages' + url, headers: u ? u.auth : {}, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  owner = await makeActiveMember(t, admin, 'Portfolio Builders');
  member = await makeActiveMember(t, admin, 'Portfolio Viewer');
  visitor = await register(t, 'Portfolio Visitor');
  slug = (await t.db.system(s => s.query('select slug from businesses where id = $1', [owner.business.id]))).rows[0].slug;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('portfolio and completed projects', () => {
  let pub = ''; let mem = ''; let priv = '';
  it('owners add projects; others cannot; a client is named only with consent', async () => {
    expect((await call(member.user, 'POST', `/${owner.business.id}/projects`, { title: 'Nope', summary: 'Should not be allowed here.' })).statusCode).toBe(403);
    expect((await call(owner.user, 'POST', `/${owner.business.id}/projects`, { title: 'Roof', summary: 'Replaced a church roof in Dallas.', clientName: 'First Church' })).statusCode).toBe(400);
    expect((await call(owner.user, 'POST', `/${owner.business.id}/projects`, { title: 'Roof', summary: 'Replaced a church roof in Dallas.', link: 'http://insecure.example.org' })).statusCode).toBe(400);
    pub = (await call(owner.user, 'POST', `/${owner.business.id}/projects`, { title: 'Church roof replacement', summary: 'Replaced a 12,000 square foot church roof in Oak Cliff.', completedOn: '2026-10-01', city: 'Dallas', clientName: 'First Church', clientConsent: true, link: 'https://example.org/roof' })).json().id;
    mem = (await call(owner.user, 'POST', `/${owner.business.id}/projects`, { title: 'Warehouse repair', summary: 'Storm repair for a member warehouse.', visibility: 'members' })).json().id;
    priv = (await call(owner.user, 'POST', `/${owner.business.id}/projects`, { title: 'Bid in progress', summary: 'Internal note on a pending bid.', visibility: 'private' })).json().id;
    expect(pub && mem && priv).toBeTruthy();
  });

  it('the page shows nothing to visitors until it is published', async () => {
    expect((await call(null, 'GET', `/by-slug/${slug}`)).json().projects ?? []).toEqual([]);
  });

  it('after publishing, visitors see public projects, members also see members-only ones, and private ones stay with the business', async () => {
    expect((await call(owner.user, 'PUT', `/${owner.business.id}/sections/who_i_am`, { locale: 'en', body: 'We build and repair roofs across Dallas.', visibility: 'public' })).statusCode).toBeLessThan(300);
    expect((await call(owner.user, 'POST', `/${owner.business.id}/publish`, { publish: true })).statusCode).toBeLessThan(300);
    const anon = (await call(null, 'GET', `/by-slug/${slug}`)).json().projects;
    expect(anon.map((p: any) => p.title)).toEqual(['Church roof replacement']);
    expect(anon[0]).toMatchObject({ client: 'First Church', city: 'Dallas', link: 'https://example.org/roof' });
    expect((await call(visitor, 'GET', `/by-slug/${slug}`)).json().projects.length).toBe(1);
    const seen = (await call(member.user, 'GET', `/by-slug/${slug}`)).json().projects.map((p: any) => p.title);
    expect(seen).toContain('Warehouse repair');
    expect(seen).not.toContain('Bid in progress');
    const own = (await call(owner.user, 'GET', `/${owner.business.id}/projects`)).json().projects;
    expect(own.map((p: any) => p.title)).toContain('Bid in progress');
    expect((await call(member.user, 'GET', `/${owner.business.id}/projects`)).statusCode).toBe(403);
  });

  it('owners change and remove projects', async () => {
    expect((await call(owner.user, 'PUT', `/${owner.business.id}/projects/${pub}`, { title: 'Church roof replacement, phase one', summary: 'Replaced the main sanctuary roof.', visibility: 'public' })).statusCode).toBe(200);
    const anon = (await call(null, 'GET', `/by-slug/${slug}`)).json().projects;
    expect(anon[0]).toMatchObject({ title: 'Church roof replacement, phase one', client: null });
    expect((await call(member.user, 'DELETE', `/${owner.business.id}/projects/${priv}`)).statusCode).toBe(403);
    expect((await call(owner.user, 'DELETE', `/${owner.business.id}/projects/${priv}`)).statusCode).toBe(200);
    expect((await call(owner.user, 'DELETE', `/${owner.business.id}/projects/${priv}`)).statusCode).toBe(404);
  });
});
