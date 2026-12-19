// Tax credit workforce tab (Steven, 19 December 2026, 03:13 UTC): the public list of organizations that place second chance workers,
// kept by the office, each entry with where its details were checked.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, register, type TestApp, type User } from './helpers.js';

let t: TestApp; let office: User; let member: User;
const go = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/workforce' + url, headers: u ? u.auth : { 'x-thenet-association': 'the-net' }, payload: payload as any });
const partner = { name: `Test Reentry Staffing ${Date.now()}`, kind: 'staffing', area: 'Dallas County', what: 'Places people coming home from incarceration in warehouse jobs.',
  website: 'https://example.org', phone: '214-555-0100', sourceUrl: 'https://example.org/about', checkedOn: '2026-12-19', position: 5 };

beforeAll(async () => { t = await makeApp(); office = await makeAdmin(t, 'workforce_admin'); member = await register(t, 'Workforce Bystander'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('workforce partners', () => {
  it('only the office adds, edits and hides partners; visitors see active ones with where they were checked', async () => {
    expect((await go(member, 'POST', '/admin/partners', partner)).statusCode).toBe(403);
    expect((await go(member, 'GET', '/admin/partners')).statusCode).toBe(403);
    expect((await go(office, 'POST', '/admin/partners', { ...partner, website: 'http://not-secure.example' })).statusCode).toBe(400);
    expect((await go(office, 'POST', '/admin/partners', { ...partner, sourceUrl: undefined })).statusCode).toBe(400);
    const c = await go(office, 'POST', '/admin/partners', partner);
    expect(c.statusCode).toBe(201);
    const id = c.json().id;
    let pub = (await go(null, 'GET', '/partners')).json().partners;
    const row = pub.find((p: any) => p.id === id);
    expect(row).toMatchObject({ name: partner.name, kind: 'staffing', sourceUrl: 'https://example.org/about', checkedOn: '2026-12-19' });
    expect((await go(office, 'POST', `/admin/partners/${id}`, { ...partner, phone: '214-555-0199' })).json().phone).toBe('214-555-0199');
    expect((await go(member, 'POST', `/admin/partners/${id}/active`, { active: false })).statusCode).toBe(403);
    expect((await go(office, 'POST', `/admin/partners/${id}/active`, { active: false })).json().active).toBe(false);
    pub = (await go(null, 'GET', '/partners')).json().partners;
    expect(pub.some((p: any) => p.id === id)).toBe(false);
    expect((await go(office, 'GET', '/admin/partners')).json().partners.some((p: any) => p.id === id && p.active === false)).toBe(true);
  });
});
