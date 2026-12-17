// RR-84 (S25-0450): the CRM reports carry customer retention: customers, repeat rate, retention over 365 days, lapsed
// customers with names, and renewals from the Renewals pipeline. Values are worked out by hand from the rows made here.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>;
const inj = (method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: `/v1/crm/${m.business.id}` + url, headers: m.user.auth, payload: payload as any });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Retention Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Customer retention report', () => {
  it('counts customers, repeat and retained customers, lapsed customers and renewals', async () => {
    const empty = (await inj('GET', '/reports')).json().retention;
    expect(empty).toMatchObject({ customers: 0, repeatRate: null, retentionRate: null, lapsed: 0, lapsedCustomers: [], renewals: { renewed: 0, notRenewed: 0, open: 0, renewalRate: null } });

    const contact = async (n: string) => (await inj('POST', '/contacts', { firstName: n, lastName: 'Buyer' })).json().contact.id;
    const win = async (cid: string, daysAgo: number, pipelineId?: string) => {
      const o = (await inj('POST', '/opportunities', { name: `Deal ${cid.slice(0, 4)} ${daysAgo}`, contactId: cid, valueCents: 10000, ...(pipelineId ? { pipelineId } : {}) })).json().opportunity;
      await inj('PATCH', `/opportunities/${o.id}`, { stage: 'won' });
      await t.db.system(s => s.query(`update crm_opportunities set won_at = now() - make_interval(days => $2) where id = $1`, [o.id, daysAgo]));
      return o.id;
    };
    // A: first win 500 days ago, again 30 days ago -> customer, repeat, earlier, retained.
    const a = await contact('Avery'); await win(a, 500); await win(a, 30);
    // B: one win 400 days ago -> customer, earlier, lapsed.
    const b = await contact('Blake'); await win(b, 400);
    // C: one win 10 days ago -> customer only.
    const c = await contact('Casey'); await win(c, 10);
    // D: two wins 700 and 450 days ago -> customer, repeat, earlier, lapsed.
    const d = await contact('Drew'); await win(d, 700); await win(d, 450);

    const pipe = (await inj('POST', '/pipelines', { kind: 'renewals' })).json();
    const r1 = (await inj('POST', '/opportunities', { name: 'Renewal 1', contactId: c, pipelineId: pipe.id })).json().opportunity;
    await inj('PATCH', `/opportunities/${r1.id}`, { stage: 'renewed' });
    const r2 = (await inj('POST', '/opportunities', { name: 'Renewal 2', contactId: b, pipelineId: pipe.id })).json().opportunity;
    await inj('PATCH', `/opportunities/${r2.id}`, { stage: 'not_renewed', lossReason: 'Moved away' });
    await inj('POST', '/opportunities', { name: 'Renewal 3', contactId: a, pipelineId: pipe.id });

    const r = (await inj('GET', '/reports')).json();
    // The renewed deal is also a win for C (won now): C has 2 wins, first 10 days ago.
    expect(r.retention).toMatchObject({ customers: 4, repeatCustomers: 3, repeatRate: 75, earlierCustomers: 3, retained: 1, retentionRate: 33.3, lapsed: 2,
      renewals: { renewed: 1, notRenewed: 1, open: 1, renewalRate: 50 } });
    expect(r.retention.lapsedCustomers.map((x: any) => [x.name, x.wins])).toEqual([['Blake Buyer', 1], ['Drew Buyer', 2]]);
    expect(r.definitions.retentionRate).toMatch(/365 days/);
  });
});
