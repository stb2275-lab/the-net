// RR-85 (S25-0413, S25-0414): a government bid becomes a deal in the Bids pipeline and a grant project a deal in the Grants
// pipeline; each deal follows its bid or project (stage, value, close date, won or lost with the reason), one deal each.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u ? u.auth : {}, payload: payload as any });
const deals = async () => (await inj(m.user, 'GET', `/crm/${m.business.id}/opportunities`)).json().opportunities;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Bids And Grants Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Bids and grants in the CRM', () => {
  it('a bid is a Bids deal that follows the bid to awarded', async () => {
    const r = await inj(m.user, 'POST', '/ecosystem/bids', { businessId: m.business.id, title: 'Janitorial services', agency: 'City of Dallas', level: 'city', estValueCents: 5000000, dueAt: '2027-03-01T22:00:00Z' });
    expect(r.statusCode).toBe(201);
    const bid = r.json().id ?? r.json().bid?.id;
    const pipes = (await inj(m.user, 'GET', `/crm/${m.business.id}/pipelines`)).json().pipelines;
    const bidsPipe = pipes.find((p: any) => p.kind === 'bids');
    let d = (await deals()).find((x: any) => x.govBidId === bid);
    expect(d).toMatchObject({ pipelineId: bidsPipe.id, name: 'Janitorial services (City of Dallas)', stage: 'found', status: 'open', valueCents: 5000000, probability: 5, source: 'bid' });
    expect(String(d.expectedClose).slice(0, 10)).toBe('2027-03-01');
    await inj(m.user, 'POST', `/ecosystem/bids/${bid}`, { status: 'submitted' });
    d = (await deals()).find((x: any) => x.govBidId === bid);
    expect(d).toMatchObject({ stage: 'submitted', status: 'open', probability: 30 });
    await inj(m.user, 'POST', `/ecosystem/bids/${bid}`, { status: 'awarded', awardValueCents: 4750000 });
    d = (await deals()).find((x: any) => x.govBidId === bid);
    expect(d).toMatchObject({ stage: 'awarded', status: 'won', valueCents: 4750000, probability: 100 });
    expect(d.wonAt).toBeTruthy();
    expect((await deals()).filter((x: any) => x.govBidId === bid)).toHaveLength(1);
    // The 0078 backfill statement run again keeps one deal per bid.
    await t.db.system(s => s.query('select app.bid_deal_for(g) from gov_bids g where id = $1', [bid]));
    expect((await deals()).filter((x: any) => x.govBidId === bid)).toHaveLength(1);
    const lost = (await inj(m.user, 'POST', '/ecosystem/bids', { businessId: m.business.id, title: 'Snow removal', agency: 'Dallas County' })).json();
    const lostId = lost.id ?? lost.bid?.id;
    await inj(m.user, 'POST', `/ecosystem/bids/${lostId}`, { status: 'no_bid' });
    expect((await deals()).find((x: any) => x.govBidId === lostId)).toMatchObject({ stage: 'not_awarded', status: 'lost', lossReason: 'Decided not to bid' });
  });

  it('a grant project is a Grants deal that follows the project', async () => {
    await inj(m.user, 'POST', '/grants/advisory/ack', { version: (await inj(null, 'GET', '/grants/reference')).json().advisory.version });
    const r = await inj(m.user, 'POST', '/grants/projects', { businessId: m.business.id, name: 'Workforce training grant', funder: 'Texas Workforce Commission', ceilingCents: 25000000, closeAt: '2099-06-01T17:00:00Z' });
    expect(r.statusCode).toBe(201);
    const pid = r.json().id;
    let d = (await deals()).find((x: any) => x.grantProjectId === pid);
    expect(d).toMatchObject({ name: 'Workforce training grant (Texas Workforce Commission)', stage: 'found', status: 'open', valueCents: 25000000, source: 'grant' });
    expect(String(d.expectedClose).slice(0, 10)).toBe('2099-06-01');
    expect((await inj(m.user, 'PATCH', `/grants/projects/${pid}`, { pipeline: 'preparing' })).statusCode).toBe(200);
    expect((await deals()).find((x: any) => x.grantProjectId === pid)).toMatchObject({ stage: 'writing', status: 'open' });
    await t.db.system(s => s.query(`update grant_projects set pipeline = 'declined' where id = $1`, [pid]));
    d = (await deals()).find((x: any) => x.grantProjectId === pid);
    expect(d).toMatchObject({ stage: 'declined', status: 'lost', lossReason: 'Declined by the funder' });
    const pipes = (await inj(m.user, 'GET', `/crm/${m.business.id}/pipelines`)).json().pipelines;
    expect(pipes.find((p: any) => p.id === d.pipelineId).kind).toBe('grants');
  });
});
