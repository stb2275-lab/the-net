// RR-56 (register MT-0007 "Assign contacts and deals in their edit forms."; verifier note on RR-52: a deal could not be assigned on its own).
// A deal assigned to a campaign counts for that campaign even when its contact belongs to another; 'none' makes it follow its contact again.
// Attempt 2 (verifier, RR-56 attempt 1 rejected): the deal's own source is never changed by assigning or clearing a campaign.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>; let b: typeof a;
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, 'Assign Alpha'); b = await makeActiveMember(t, admin, 'Assign Beta'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('campaign assignment on deals', () => {
  it('a deal is assigned to a campaign on its own, cleared back to its contact, and kept to the business', async () => {
    const crm = `/v1/crm/${a.business.id}`;
    const mk = async (name: string) => (await go(a.user, 'POST', `${crm}/campaigns`, { name, channel: 'facebook', destinationUrl: 'https://example.org/' + name.toLowerCase() })).json().id as string;
    const one = await mk('Flyers'); const two = await mk('Radio');
    const ct = (await go(a.user, 'POST', `${crm}/contacts`, { firstName: 'Dee', source: 'social', sourceDetail: `campaign:${one}` })).json();
    const cid = ct.contact?.id ?? ct.id;
    const o = (await go(a.user, 'POST', `${crm}/opportunities`, { name: 'Deck for Dee', contactId: cid, valueCents: 250000, source: 'spotlight' })).json();
    const oid = o.opportunity?.id ?? o.id;
    await t.db.system(s => s.query(`update crm_opportunities set status = 'won', won_at = now() where id = $1`, [oid]));
    const by = async () => Object.fromEntries((await go(a.user, 'GET', `${crm}/marketing`)).json().campaigns.map((c: any) => [c.name, [c.won, c.wonValueCents, c.leads]]));
    expect(await by()).toEqual({ Flyers: [1, 250000, 1], Radio: [0, 0, 0] });
    expect((await go(a.user, 'PATCH', `${crm}/opportunities/${oid}`, { campaignId: two })).statusCode).toBe(200);
    expect(await by()).toEqual({ Flyers: [0, 0, 1], Radio: [1, 250000, 0] });
    const list = (await go(a.user, 'GET', `${crm}/opportunities?status=won`)).json().opportunities;
    expect(list.find((x: any) => x.id === oid)).toMatchObject({ campaignId: two, source: 'spotlight' });
    expect((await go(a.user, 'PATCH', `${crm}/opportunities/${oid}`, { campaignId: 'none' })).statusCode).toBe(200);
    expect(await by()).toEqual({ Flyers: [1, 250000, 1], Radio: [0, 0, 0] });
    const after = (await go(a.user, 'GET', `${crm}/opportunities?status=won`)).json().opportunities.find((x: any) => x.id === oid);
    expect(after).toMatchObject({ campaignId: null, source: 'spotlight' });
    expect((await t.db.system(s => s.query('select source from crm_opportunities where id = $1', [oid]))).rows[0].source).toBe('spotlight');
    // Another business's campaign cannot be used, and another business cannot touch the deal.
    const theirs = (await go(b.user, 'POST', `/v1/crm/${b.business.id}/campaigns`, { name: 'Theirs', channel: 'facebook', destinationUrl: 'https://example.org/t' })).json().id;
    expect((await go(a.user, 'PATCH', `${crm}/opportunities/${oid}`, { campaignId: theirs })).statusCode).toBe(404);
    expect((await go(b.user, 'PATCH', `${crm}/opportunities/${oid}`, { campaignId: two })).statusCode).toBe(403);
  });
});
