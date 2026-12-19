// RR-81 (S25-0408): a business found with Find me someone like this is added to the member's own CRM as a lead
// (source matchmaker, linked to the business, no email or phone copied); a second add reuses the contact.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
const tag = 'zq' + Date.now().toString(36);
let t: TestApp; let admin: User; let me: M; let found: M; let hidden: M;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  me = await makeActiveMember(t, admin, 'Matchmaker Lead Roofing'); found = await makeActiveMember(t, admin, 'Matchmaker Found Roofing'); hidden = await makeActiveMember(t, admin, 'Matchmaker Hidden Roofing');
  await t.db.system(s => s.query('update businesses set match_discovery_enabled = false where id = $1', [hidden.business.id]));
  await t.db.system(s => s.query(`update businesses set services_text = 'Storm damage roofing and metal roofs ' || $2 where id = any($1)`, [[found.business.id, hidden.business.id], tag]));
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Matchmaking leads in the CRM', () => {
  it('adds a matched business to the CRM once, with a note, and refuses own or hidden businesses', async () => {
    const like = (await inj(me.user, 'GET', `/matchmaker/like-this?kind=business&id=${hidden.business.id}`)).json();
    expect(like.matches.map((m: any) => m.businessId)).toContain(found.business.id);
    expect(like.matches.length).toBeGreaterThan(0);
    expect(like.matches.every((m: any) => m.actions.addToCrm?.path === '/v1/matchmaker/to-crm')).toBe(true);

    const r = await inj(me.user, 'POST', '/matchmaker/to-crm', { matchBusinessId: found.business.id });
    expect(r.statusCode).toBe(201);
    const { contactId, existing, link } = r.json();
    expect(existing).toBe(false); expect(link).toBe(`/portal/crm?contact=${contactId}`);
    const c = (await inj(me.user, 'GET', `/crm/${me.business.id}/contacts/${contactId}`)).json();
    expect(c.contact).toMatchObject({ firstName: 'Matchmaker Found Roofing', source: 'matchmaker', sourceDetail: 'Find me someone like this', linkedBusinessId: found.business.id });
    expect(c.contact.email ?? null).toBeNull(); expect(c.contact.phone ?? null).toBeNull();
    expect(c.timeline.map((x: any) => x.body)).toContain('Added from Find me someone like this: Matchmaker Found Roofing');

    const again = (await inj(me.user, 'POST', '/matchmaker/to-crm', { matchBusinessId: found.business.id })).json();
    expect(again).toEqual({ contactId, existing: true, link });
    const all = (await inj(me.user, 'GET', `/crm/${me.business.id}/contacts?source=matchmaker`)).json().contacts;
    expect(all.filter((x: any) => x.linkedBusinessId === found.business.id)).toHaveLength(1);

    expect((await inj(me.user, 'POST', '/matchmaker/to-crm', { matchBusinessId: me.business.id })).json().error).toBe('own_business');
    expect((await inj(me.user, 'POST', '/matchmaker/to-crm', { matchBusinessId: hidden.business.id })).statusCode).toBe(404);
    // The lead is in my CRM only.
    expect((await inj(found.user, 'GET', `/crm/${me.business.id}/contacts/${contactId}`)).statusCode).toBe(403);
  });
});
