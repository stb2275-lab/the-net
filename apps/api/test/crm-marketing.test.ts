// CRM marketing returns and monthly plan (Member Texts package README MT-0005 to MT-0010), simple form of the V8 engineering source design.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>; let b: typeof a;
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, 'Mkt Alpha'); b = await makeActiveMember(t, admin, 'Mkt Beta'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('CRM marketing returns', () => {
  it('counts leads and won deals for a campaign, takes hand-entered spend, and keeps it private to the business', async () => {
    const m = `/v1/crm/${a.business.id}/marketing`;
    const c = await go(a.user, 'POST', `/v1/crm/${a.business.id}/campaigns`, { name: 'Spring flyers', channel: 'facebook', destinationUrl: 'https://example.org/spring' });
    expect(c.statusCode, c.body).toBe(201); const id = c.json().id;
    let r = (await go(a.user, 'GET', m)).json();
    expect(r.campaigns[0]).toMatchObject({ name: 'Spring flyers', leads: 0, won: 0, wonValueCents: 0, spentCents: null, costPerLeadCents: null });
    for (const n of ['Ann', 'Bo']) expect((await go(a.user, 'POST', `/v1/crm/${a.business.id}/contacts`, { firstName: n, source: 'social', sourceDetail: `campaign:${id}` })).statusCode).toBe(201);
    const ct = (await go(a.user, 'POST', `/v1/crm/${a.business.id}/contacts`, { firstName: 'Cy', source: 'manual' })).json();
    const cid = ct.contact?.id ?? ct.id;
    // Choosing the campaign on an existing contact assigns it; its deals follow.
    expect((await go(a.user, 'PATCH', `/v1/crm/${a.business.id}/contacts/${cid}`, { sourceDetail: `campaign:${id}` })).statusCode).toBe(200);
    const o = await go(a.user, 'POST', `/v1/crm/${a.business.id}/opportunities`, { name: 'Roof for Cy', contactId: cid, valueCents: 480000 });
    expect(o.statusCode, o.body).toBe(201);
    await t.db.system(s => s.query(`update crm_opportunities set status = 'won', won_at = now() where contact_id = $1`, [cid]));
    expect((await go(a.user, 'PUT', `${m}/campaigns/${id}`, { spendCents: 30000, impressions: 10, adClicks: 11 })).statusCode).toBe(400);
    expect((await go(a.user, 'PUT', `${m}/campaigns/${id}`, { spendCents: 30000, impressions: 12000, adClicks: 240 })).statusCode).toBe(200);
    r = (await go(a.user, 'GET', m)).json();
    expect(r.campaigns[0]).toMatchObject({ leads: 3, won: 1, wonValueCents: 480000, spentCents: 30000, impressions: 12000, adClicks: 240, costPerLeadCents: 10000, wonValueToSpend: 16 });
    expect(r.sources.find((s: any) => s.source === 'social').contacts).toBe(2);
    expect(r.definitions).toMatch(/entered by hand/);
    expect((await go(b.user, 'GET', m)).statusCode).toBe(403);
    expect((await go(b.user, 'PUT', `/v1/crm/${b.business.id}/marketing/campaigns/${id}`, { spendCents: 1, impressions: 1, adClicks: 0 })).statusCode).toBe(404);
    const csv = await go(a.user, 'GET', `${m}?format=csv&section=campaigns`);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.body).toContain('Spring flyers'); expect(csv.body).toContain('480000');
  });

  it('keeps a monthly marketing plan with budget, lead goal and status', async () => {
    const m = `/v1/crm/${a.business.id}/marketing`;
    expect((await go(a.user, 'POST', `${m}/plan`, { month: '2027-13', objective: 'x', channel: 'Email' })).statusCode).toBe(400);
    const p = await go(a.user, 'POST', `${m}/plan`, { month: '2027-02', objective: 'Fill the February mixer', channel: 'Member events', budgetCents: 50000, leadGoal: 25 });
    expect(p.statusCode, p.body).toBe(201);
    expect((await go(a.user, 'PATCH', `${m}/plan/${p.json().id}`, { status: 'active' })).statusCode).toBe(200);
    expect((await go(b.user, 'PATCH', `/v1/crm/${b.business.id}/marketing/plan/${p.json().id}`, { status: 'canceled' })).statusCode).toBe(404);
    const r = (await go(a.user, 'GET', m)).json();
    expect(r.plan[0]).toMatchObject({ month: '2027-02-01', objective: 'Fill the February mixer', budgetCents: 50000, leadGoal: 25, status: 'active' });
    expect((await go(a.user, 'GET', `${m}?format=csv&section=plan`)).body).toContain('2027-02,Fill the February mixer');
  });
});
