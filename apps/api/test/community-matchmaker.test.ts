import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string; slug?: string } };
let t: TestApp; let admin: User; let roof: M; let roof2: M; let ins: M; let far: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u ? u.auth : {}, payload: payload as any });
const setBiz = (id: string, cols: Record<string, unknown>) => t.db.system(s => {
  const k = Object.keys(cols);
  return s.query(`update businesses set ${k.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1`, [id, ...Object.values(cols)]);
});

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  roof = await makeActiveMember(t, admin, 'Lone Star Roofing');
  roof2 = await makeActiveMember(t, admin, 'Metro Roof Repair');
  ins = await makeActiveMember(t, admin, 'Trinity Insurance Group');
  far = await makeActiveMember(t, admin, 'Coastal Bakery');
  const other = (await t.db.system(s => s.query(`select id from industries where slug <> 'construction' order by id limit 1`))).rows[0].id;
  await setBiz(roof.business.id, { services_text: 'Commercial roofing, storm damage repair and metal roofs' });
  await setBiz(roof2.business.id, { services_text: 'Storm damage roofing repair, gutters and metal roofs', service_scope: 'national', partnership_preferences: 'Subcontract work for general contractors' });
  await setBiz(ins.business.id, { primary_industry_id: other, city: 'Dallas', services_text: 'Commercial property insurance and claims help', seeks_from_members: 'Roofing contractors for storm damage claims' });
  await setBiz(far.business.id, { primary_industry_id: other, city: 'Galveston', services_text: 'Wedding cakes and pastries' });
  await t.db.system(s => s.query('update business_industries set industry_id = $2 where business_id = any($1)', [[ins.business.id, far.business.id], other]));
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('community categories', () => {
  it('seeds the nine founding categories, lets only administrators add more, and filters the feed', async () => {
    const cats = (await inj(roof.user, 'GET', '/social/categories')).json().categories;
    expect(cats.map((c: any) => c.key)).toEqual(['introductions', 'business_opportunities', 'referrals', 'success_stories', 'funding_education', 'marketing', 'contracting',
      'professional_services', 'general_networking']);
    expect((await inj(roof.user, 'POST', '/social/categories', { name: 'Trade shows' })).statusCode).toBe(403);
    const made = await inj(admin, 'POST', '/social/categories', { name: 'Trade shows', nameEs: 'Ferias comerciales' });
    expect(made.statusCode).toBe(201);
    expect((await inj(admin, 'POST', '/social/categories', { name: 'Trade Shows' })).json().error).toBe('category_exists');
    const contracting = cats.find((c: any) => c.key === 'contracting').id;
    const p = await inj(roof.user, 'POST', '/social/posts', { kind: 'text', body: 'Looking for a subcontractor on a storm job', categoryId: contracting, businessId: roof.business.id });
    expect(p.statusCode).toBe(201);
    await inj(roof.user, 'POST', '/social/posts', { kind: 'text', body: 'Hello from the roof' });
    const feed = (await inj(ins.user, 'GET', '/social/feed?category=contracting')).json().posts;
    expect(feed.map((x: any) => x.id)).toEqual([p.json().id]);
    expect(feed[0].category).toMatchObject({ key: 'contracting', name: 'Contracting' });
    await inj(admin, 'PATCH', `/social/categories/${made.json().id}`, { archived: true });
    expect((await inj(roof.user, 'POST', '/social/posts', { kind: 'text', body: 'Show', categoryId: made.json().id })).json().error).toBe('category_not_found');
  });
});

describe('Find Me Someone Like This', () => {
  it('ranks member businesses with reasons, leaves out the source and the viewer, and keeps a search log', async () => {
    const r = (await inj(ins.user, 'GET', `/matchmaker/like-this?kind=business&id=${roof.business.id}`)).json();
    expect(r.source.label).toBe('Lone Star Roofing');
    const ids = r.matches.map((m: any) => m.businessId);
    expect(ids[0]).toBe(roof2.business.id);
    expect(ids).not.toContain(roof.business.id);
    expect(ids).not.toContain(ins.business.id);
    expect(ids).not.toContain(far.business.id);
    expect(r.matches[0].reasons.join(' | ')).toMatch(/Same industry.*Offers similar work: .*roof/);
    expect(r.matches[0]).not.toHaveProperty('email');
    expect(r.matches[0].actions.requestIntroduction).toContain(roof2.business.id);
    expect((await inj(ins.user, 'GET', '/matchmaker/searches')).json().searches[0]).toMatchObject({ kind: 'business', sourceId: roof.business.id });
  });
  it('refines by national, subcontractor and customer opportunities, and says so when nothing verified matches', async () => {
    const nat = (await inj(far.user, 'GET', `/matchmaker/like-this?kind=business&id=${roof.business.id}&refine=national,subcontractor`)).json();
    expect(nat.matches.map((m: any) => m.businessId)).toEqual([roof2.business.id]);
    const cust = (await inj(far.user, 'GET', `/matchmaker/like-this?kind=business&id=${roof.business.id}&refine=customer`)).json();
    expect(cust.matches.map((m: any) => m.businessId)).toEqual([ins.business.id]);
    expect(cust.matches[0].reasons).toContain('Says it is looking for what this business offers');
    const none = (await inj(roof.user, 'GET', `/matchmaker/like-this?kind=business&id=${far.business.id}&refine=local`)).json();
    expect(none.matches).toEqual([]);
    expect(none.message).toBe('No verified match was found in THE NET member directory.');
  });
  it('works from a post, and anonymous visitors see matches without member actions', async () => {
    const p = await inj(roof2.user, 'POST', '/social/posts', { kind: 'text', body: 'We install metal roofs and handle storm damage', businessId: roof2.business.id, visibility: 'public' });
    const r = (await inj(null, 'GET', `/matchmaker/like-this?kind=post&id=${p.json().id}`)).json();
    expect(r.matches[0].businessId).toBe(roof.business.id);
    expect(r.matches[0].actions.requestIntroduction).toBeNull();
    expect(r.external.available).toBe(false);
  });
  it('opens a CRM opportunity when an introduction is requested', async () => {
    const r = await inj(ins.user, 'POST', '/ecosystem/intros', { businessId: ins.business.id, targetBusinessId: roof.business.id, reason: 'We refer storm damage claims to roofers.' });
    expect(r.statusCode).toBe(201);
    const opp = (await t.db.system(s => s.query('select name, source, business_id from crm_opportunities where id = $1', [r.json().crmOpportunityId]))).rows[0];
    expect(opp).toMatchObject({ name: 'Introduction to Lone Star Roofing', source: 'introduction', business_id: ins.business.id });
  });
});
