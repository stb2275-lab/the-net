// RR-139 (C21-0156 cross-promotion requests, C21-0154 campaign collaboration; matching member app R-139). A business sends a campaign to
// partner businesses in good standing; each partner answers once; a decline can be followed by a new request; both businesses see the
// request and its answer; after accepting the partner gets the link tagged utm_source=partner_<slug> and a ready post.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let own: M; let p1: M; let p2: M; let p3: M; let other: M; let rep: User; let camp: string;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const view = async (u: User, b: M) => (await go(u, 'GET', `/v1/cross-promotions?businessId=${b.business.id}`)).json();
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  own = await makeActiveMember(t, admin, `Xp Owner ${n}`); p1 = await makeActiveMember(t, admin, `Xp One ${n}`); p2 = await makeActiveMember(t, admin, `Xp Two ${n}`);
  p3 = await makeActiveMember(t, admin, `Xp Three ${n}`); other = await makeActiveMember(t, admin, `Xp Other ${n}`);
  await sys(`update memberships set status = 'suspended', suspended_reason = 'Dues', updated_at = now() where business_id = $1`, [p3.business.id]);
  rep = await register(t, 'Xp Rep');
  await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'sales_rep','active')`, [p1.business.id, rep.id]);
  const c = await go(own.user, 'POST', `/v1/crm/${own.business.id}/campaigns`, { name: 'Spring Roof Check', channel: 'instagram', destinationUrl: 'https://own.example.com/spring', startsOn: '2027-03-01', endsOn: '2027-03-31' });
  expect(c.statusCode).toBe(201); camp = c.json().id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Cross-promotion requests', () => {
  it('the owner sends a campaign to partners in good standing; others are skipped; partners are notified', async () => {
    const v = await view(own.user, own);
    expect(v.canManage).toBe(true);
    expect(v.partners.map((p: any) => p.businessId)).toEqual(expect.arrayContaining([p1.business.id, p2.business.id]));
    expect(v.partners.map((p: any) => p.businessId)).not.toContain(own.business.id);
    expect(v.partners.map((p: any) => p.businessId)).not.toContain(p3.business.id);
    expect((await go(rep, 'POST', '/v1/cross-promotions/send', { businessId: p1.business.id, campaignId: camp, partnerIds: [p2.business.id] })).statusCode).toBe(403);
    expect((await go(p1.user, 'POST', '/v1/cross-promotions/send', { businessId: p1.business.id, campaignId: camp, partnerIds: [p2.business.id] })).statusCode).toBe(404);
    expect((await go(own.user, 'POST', '/v1/cross-promotions/send', { businessId: own.business.id, campaignId: camp, goal: 'x'.repeat(301), partnerIds: [p1.business.id] })).statusCode).toBe(400);
    const r = await go(own.user, 'POST', '/v1/cross-promotions/send', { businessId: own.business.id, campaignId: camp, goal: 'Get roofs checked before storm season.', partnerIds: [p1.business.id, p2.business.id, p3.business.id, own.business.id] });
    expect(r.statusCode).toBe(200);
    expect(r.json().sent).toEqual([p1.business.id, p2.business.id]);
    expect(r.json().skipped).toEqual([{ businessId: p3.business.id, reason: 'not_in_standing' }, { businessId: own.business.id, reason: 'own_business' }]);
    const again = (await go(own.user, 'POST', '/v1/cross-promotions/send', { businessId: own.business.id, campaignId: camp, partnerIds: [p1.business.id] })).json();
    expect(again).toEqual({ sent: [], skipped: [{ businessId: p1.business.id, reason: 'already_asked' }] });
    const note = (await sys(`select title, link from notifications where user_id = $1 and event_key = 'crosspromo.request'`, [p1.user.id])).rows;
    expect(note).toEqual([{ title: `Cross-promotion request from Xp Owner ${n}: Spring Roof Check`, link: '/portal/crm?tab=social' }]);
    const out = (await view(own.user, own)).outgoing.find((o: any) => o.campaignId === camp);
    expect(out.partners.map((p: any) => [p.business, p.statusLabel]).sort()).toEqual([[`Xp One ${n}`, 'Requested'], [`Xp Two ${n}`, 'Requested']]);
  });

  it('the partner sees the request with its details; only its owner or manager answers, once; accept gives the tagged link and the post', async () => {
    const inc = (await view(p1.user, p1)).incoming;
    expect(inc).toHaveLength(1);
    expect(inc[0]).toMatchObject({ from: `Xp Owner ${n}`, campaign: 'Spring Roof Check', goal: 'Get roofs checked before storm season.', startsOn: '2027-03-01', endsOn: '2027-03-31', status: 'requested', statusLabel: 'Requested' });
    expect(inc[0].link).toBeUndefined();
    expect((await view(rep, p1)).incoming).toHaveLength(1);
    expect((await go(rep, 'POST', `/v1/cross-promotions/${inc[0].id}/answer`, { accept: true })).statusCode).toBe(403);
    expect((await go(other.user, 'POST', `/v1/cross-promotions/${inc[0].id}/answer`, { accept: true })).statusCode).toBe(404);
    expect((await go(own.user, 'POST', `/v1/cross-promotions/${inc[0].id}/answer`, { accept: true })).statusCode).toBe(403);
    const a = await go(p1.user, 'POST', `/v1/cross-promotions/${inc[0].id}/answer`, { accept: true });
    expect(a.statusCode).toBe(200);
    const slug = (await sys('select slug from businesses where id = $1', [p1.business.id])).rows[0].slug;
    const link = `https://own.example.com/spring?utm_source=partner_${slug}&utm_medium=instagram&utm_campaign=spring-roof-check`;
    expect(a.json()).toEqual({ ok: true, status: 'accepted', link, post: `Proud to cross-promote with Xp Owner ${n}: Spring Roof Check. ${link}` });
    expect((await go(p1.user, 'POST', `/v1/cross-promotions/${inc[0].id}/answer`, { accept: false })).json().error).toBe('already_answered');
    expect((await view(p1.user, p1)).incoming[0]).toMatchObject({ statusLabel: 'Accepted', link });
    expect((await go(other.user, 'GET', `/v1/cross-promotions?businessId=${p1.business.id}`)).statusCode).toBe(403);
    expect((await view(other.user, other)).incoming).toEqual([]);
  });

  it('a decline is shown to the sender, and sending again makes a new request; accepted partners are skipped', async () => {
    const id = (await view(p2.user, p2)).incoming[0].id;
    expect((await go(p2.user, 'POST', `/v1/cross-promotions/${id}/answer`, { accept: false })).json()).toEqual({ ok: true, status: 'declined' });
    let out = (await view(own.user, own)).outgoing.find((o: any) => o.campaignId === camp);
    expect(out.partners.map((p: any) => [p.business, p.statusLabel]).sort()).toEqual([[`Xp One ${n}`, 'Accepted'], [`Xp Two ${n}`, 'Declined']]);
    const r = (await go(own.user, 'POST', '/v1/cross-promotions/send', { businessId: own.business.id, campaignId: camp, partnerIds: [p1.business.id, p2.business.id] })).json();
    expect(r).toEqual({ sent: [p2.business.id], skipped: [{ businessId: p1.business.id, reason: 'already_asked' }] });
    const inc = (await view(p2.user, p2)).incoming;
    expect(inc.map((x: any) => x.statusLabel)).toEqual(['Requested', 'Declined']);
    expect(inc[0].id).not.toBe(id);
    out = (await view(own.user, own)).outgoing.find((o: any) => o.campaignId === camp);
    expect(out.partners).toHaveLength(3);
    const acts = (await sys(`select action from audit_log where target_type = 'cross_promotion' and business_id in ($1,$2,$3)`, [own.business.id, p1.business.id, p2.business.id])).rows.map(x => x.action).sort();
    expect(acts).toEqual(['crosspromo.accepted', 'crosspromo.declined', 'crosspromo.sent', 'crosspromo.sent', 'crosspromo.sent']);
  });
});
