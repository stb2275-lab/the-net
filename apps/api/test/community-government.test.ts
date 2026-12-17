// RR-99 (PROMPT 15: S25-0517, S25-0518, S25-0526, S25-0528): government bids and grant opportunities on an industry community.
// Moderators post them with an official https source and the time the source was checked; members track a bid in their bidding
// portal or save a grant to their grant leads, and the source and check time go with it. A tracked bid records later source checks.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, industryId, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let mod: M; let cid: string; let slug: string;
const n = Math.random().toString(36).slice(2, 8);
const c = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/communities' + url, headers: u.auth, payload: payload as any });
const eco = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/ecosystem' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const bid = { kind: 'bid', title: `Runway lighting replacement ${n}`, issuer: 'City of Dallas, Department of Aviation', level: 'city', number: `BD-${n}`,
  sourceUrl: 'https://dallascityhall.com/departments/procurement/Pages/default.aspx', dueAt: '2027-03-15T19:00:00Z', estValueCents: 125000000, summary: 'Electrical contractors.' };
const grant = { kind: 'grant', title: `Workforce training grant ${n}`, issuer: 'Texas Workforce Commission', number: `TWC-${n}`, sourceUrl: 'https://www.twc.texas.gov/programs/skills-development-fund',
  dueAt: '2027-04-30T22:00:00Z' };
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Gov Alpha ${n}`); b = await makeActiveMember(t, admin, `Gov Beta ${n}`); mod = await makeActiveMember(t, admin, `Gov Moderator ${n}`);
  const r = (await c(admin, 'POST', '/', { name: `Gov Trades ${n}`, industryIds: [await industryId(t, 'construction')] })).json(); cid = r.id; slug = r.slug;
  await c(a.user, 'POST', `/${cid}/join`, {});
  expect((await c(admin, 'POST', `/${cid}/moderators`, { userId: mod.user.id })).statusCode).toBe(200);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Community government bids and grants', () => {
  let bidOpp: string; let grantOpp: string;
  it('moderators post bids and grants with an official https source and the check time; members cannot', async () => {
    expect((await c(a.user, 'POST', `/${cid}/opportunities`, bid)).statusCode).toBe(403);
    expect((await c(mod.user, 'POST', `/${cid}/opportunities`, { ...bid, sourceUrl: 'http://dallascityhall.com/procurement' })).statusCode).toBe(400);
    const { sourceUrl, ...noSource } = bid;
    expect((await c(mod.user, 'POST', `/${cid}/opportunities`, noSource)).statusCode).toBe(400);
    const before = Date.now();
    const r1 = await c(mod.user, 'POST', `/${cid}/opportunities`, bid); expect(r1.statusCode, r1.body).toBe(201); bidOpp = r1.json().id;
    expect(new Date(r1.json().sourceCheckedAt).getTime()).toBeGreaterThanOrEqual(before - 2000);
    const r2 = await c(mod.user, 'POST', `/${cid}/opportunities`, grant); expect(r2.statusCode).toBe(201); grantOpp = r2.json().id;
    const page = (await c(b.user, 'GET', `/${slug}`)).json();
    expect(page.bids).toEqual([expect.objectContaining({ id: bidOpp, title: bid.title, issuer: bid.issuer, level: 'city', number: bid.number, sourceUrl: bid.sourceUrl,
      estValueCents: 125000000, status: 'open', sourceCheckedAt: r1.json().sourceCheckedAt, sourceCheckedBy: expect.any(String) })]);
    expect(page.grants).toEqual([expect.objectContaining({ id: grantOpp, title: grant.title, level: null, sourceUrl: grant.sourceUrl })]);
    expect((await sys(`select count(*)::int n from audit_log where action = 'community.opportunity_add' and target_id in ($1, $2)`, [bidOpp, grantOpp])).rows[0].n).toBe(2);
  });

  it('members track a bid in their bidding portal and save a grant to their grant leads, with the source and check time', async () => {
    expect((await c(b.user, 'POST', `/${cid}/opportunities/${bidOpp}/track`, { businessId: b.business.id })).json().error).toBe('community_members_only');
    expect((await c(a.user, 'POST', `/${cid}/opportunities/${bidOpp}/track`, { businessId: b.business.id })).statusCode).toBe(403);
    const checked = (await sys('select source_checked_at from community_opportunities where id = $1', [bidOpp])).rows[0].source_checked_at;
    const tr = await c(a.user, 'POST', `/${cid}/opportunities/${bidOpp}/track`, { businessId: a.business.id });
    expect(tr.statusCode, tr.body).toBe(201); expect(tr.json()).toMatchObject({ kind: 'bid', already: false, link: '/portal/bids' });
    expect((await c(a.user, 'POST', `/${cid}/opportunities/${bidOpp}/track`, { businessId: a.business.id })).json()).toMatchObject({ kind: 'bid', id: tr.json().id, already: true });
    const bids = (await eco(a.user, 'GET', `/bids?businessId=${a.business.id}`)).json().bids;
    expect(bids).toEqual([expect.objectContaining({ id: tr.json().id, title: bid.title, agency: bid.issuer, level: 'city', solicitationNo: bid.number, sourceUrl: bid.sourceUrl,
      estValueCents: 125000000, status: 'watching', communityOpportunityId: bidOpp, sourceCheckedAt: checked.toISOString() })]);
    expect(bids[0].notes).toBe(`From the Gov Trades ${n} industry community. Electrical contractors.`);
    expect(bids[0].checklist.length).toBeGreaterThan(0);
    const gl = await c(a.user, 'POST', `/${cid}/opportunities/${grantOpp}/track`, { businessId: a.business.id });
    expect(gl.statusCode).toBe(201); expect(gl.json()).toMatchObject({ kind: 'grant', link: '/portal/grants' });
    const lead = (await t.app.inject({ method: 'GET', url: '/v1/grants/leads', headers: a.user.auth })).json().leads.find((l: any) => l.id === gl.json().id);
    expect(lead).toMatchObject({ title: grant.title, issuer: grant.issuer, number: grant.number, url: grant.sourceUrl, closeDate: '2027-04-30', origin: 'manual', externalId: `community-${grantOpp}` });
    expect(lead.sourceCheckedAt).toBeTruthy();
    expect((await c(a.user, 'POST', `/${cid}/opportunities/${grantOpp}/track`, { businessId: a.business.id })).json()).toMatchObject({ already: true, id: gl.json().id });
  });

  it('moderators record a fresh source check and close an opportunity; closed ones cannot be tracked and leave the member view', async () => {
    const old = (await sys('select source_checked_at from community_opportunities where id = $1', [bidOpp])).rows[0].source_checked_at;
    await sys(`update community_opportunities set source_checked_at = now() - interval '10 days' where id = $1`, [bidOpp]);
    expect((await c(a.user, 'POST', `/${cid}/opportunities/${bidOpp}`, { sourceChecked: true })).statusCode).toBe(403);
    const r = await c(mod.user, 'POST', `/${cid}/opportunities/${bidOpp}`, { sourceChecked: true }); expect(r.statusCode).toBe(200);
    expect(new Date(r.json().sourceCheckedAt).getTime()).toBeGreaterThanOrEqual(new Date(old).getTime() - 1000);
    expect((await c(mod.user, 'POST', `/${cid}/opportunities/${grantOpp}`, { status: 'closed' })).json().status).toBe('closed');
    expect((await c(a.user, 'POST', `/${cid}/opportunities/${grantOpp}/track`, { businessId: a.business.id })).json().error).toBe('opportunity_closed');
    expect((await c(a.user, 'GET', `/${slug}`)).json().grants).toEqual([]);
    expect((await c(mod.user, 'GET', `/${slug}`)).json().grants).toEqual([expect.objectContaining({ id: grantOpp, status: 'closed' })]);
  });

  it('the bidding portal records the source check time and a later check; a bid with no source cannot record one', async () => {
    const before = Date.now();
    const w = await eco(b.user, 'POST', '/bids', { businessId: b.business.id, title: `School roofing ${n}`, agency: 'Dallas ISD', level: 'school_district', sourceUrl: 'https://www.dallasisd.org/procurement' });
    expect(w.statusCode).toBe(201);
    const nos = await eco(b.user, 'POST', '/bids', { businessId: b.business.id, title: `Parking lot paving ${n}`, agency: 'City of Plano', level: 'city' });
    let bids = (await eco(b.user, 'GET', `/bids?businessId=${b.business.id}`)).json().bids;
    const withSrc = bids.find((x: any) => x.id === w.json().id); const noSrc = bids.find((x: any) => x.id === nos.json().id);
    expect(new Date(withSrc.sourceCheckedAt).getTime()).toBeGreaterThanOrEqual(before - 2000);
    expect(noSrc.sourceCheckedAt).toBeNull();
    expect((await eco(b.user, 'POST', `/bids/${nos.json().id}`, { sourceChecked: true })).json().error).toBe('source_required');
    await sys(`update gov_bids set source_checked_at = now() - interval '30 days' where id = $1`, [w.json().id]);
    expect((await eco(b.user, 'POST', `/bids/${w.json().id}`, { sourceChecked: true })).statusCode).toBe(200);
    bids = (await eco(b.user, 'GET', `/bids?businessId=${b.business.id}`)).json().bids;
    expect(Date.now() - new Date(bids.find((x: any) => x.id === w.json().id).sourceCheckedAt).getTime()).toBeLessThan(60000);
    await sys(`update gov_bids set status = 'canceled' where business_id = $1`, [b.business.id]);
  });
});
