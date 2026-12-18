// RR-112 (S25-0364 to S25-0372, matching member app R-118): a CRM campaign has an optional type from a fixed list. Empty means no type and
// anything outside the list is refused. The type is saved, returned on the list, can be changed or cleared by owners and managers, and the
// list filters by type (or by no type).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { CAMPAIGN_TYPES } from '../src/routes/v1/crm.js';
let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>; let b: typeof a;
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, 'Type Alpha'); b = await makeActiveMember(t, admin, 'Type Beta'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('campaign types', () => {
  it('the list is the nine agreed types in the agreed order', () => {
    expect(CAMPAIGN_TYPES).toEqual(['product_launch', 'grand_opening', 'business_introduction', 'educational_video', 'event_promotion', 'business_anniversary',
      'community_initiative', 'special_offer', 'new_service_announcement']);
  });

  it('a type is saved, empty means none, an unknown type is refused, and the list filters by type', async () => {
    const crm = `/v1/crm/${a.business.id}`;
    const mk = (name: string, campaignType?: string) => go(a.user, 'POST', `${crm}/campaigns`, { name, channel: 'instagram', destinationUrl: 'https://example.org/' + name.toLowerCase().replace(/ /g, '-'), ...(campaignType === undefined ? {} : { campaignType }) });
    const launch = await mk('Spring launch', 'product_launch'); expect(launch.statusCode).toBe(201);
    const open = await mk('Ribbon cutting', 'grand_opening'); expect(open.statusCode).toBe(201);
    const blank = await mk('Plain post', ''); expect(blank.statusCode).toBe(201);
    const none = await mk('No type given'); expect(none.statusCode).toBe(201);
    expect((await mk('Bad type', 'flash_sale')).statusCode).toBe(400);
    const all = (await go(a.user, 'GET', `${crm}/campaigns`)).json();
    expect(Object.fromEntries(all.campaigns.map((c: any) => [c.name, c.campaignType]))).toEqual({ 'Spring launch': 'product_launch', 'Ribbon cutting': 'grand_opening', 'Plain post': null, 'No type given': null });
    const launches = (await go(a.user, 'GET', `${crm}/campaigns?type=product_launch`)).json();
    expect(launches).toMatchObject({ type: 'product_launch' });
    expect(launches.campaigns.map((c: any) => c.name)).toEqual(['Spring launch']);
    expect((await go(a.user, 'GET', `${crm}/campaigns?type=none`)).json().campaigns.map((c: any) => c.name).sort()).toEqual(['No type given', 'Plain post']);
    expect((await go(a.user, 'GET', `${crm}/campaigns?type=special_offer`)).json().campaigns).toEqual([]);
    expect((await go(a.user, 'GET', `${crm}/campaigns?type=flash_sale`)).statusCode).toBe(400);
  });

  it('owners change or clear the type; other businesses cannot, and unknown types are refused', async () => {
    const crm = `/v1/crm/${a.business.id}`;
    const id = (await go(a.user, 'POST', `${crm}/campaigns`, { name: 'Anniversary week', channel: 'facebook', destinationUrl: 'https://example.org/anniversary' })).json().id;
    expect((await go(a.user, 'PATCH', `${crm}/campaigns/${id}`, { campaignType: 'business_anniversary' })).json()).toEqual({ ok: true, campaignType: 'business_anniversary' });
    expect((await go(a.user, 'GET', `${crm}/campaigns?type=business_anniversary`)).json().campaigns.map((c: any) => c.id)).toEqual([id]);
    expect((await go(a.user, 'PATCH', `${crm}/campaigns/${id}`, { campaignType: 'flash_sale' })).statusCode).toBe(400);
    expect((await go(b.user, 'PATCH', `${crm}/campaigns/${id}`, { campaignType: 'special_offer' })).statusCode).toBe(403);
    expect((await go(b.user, 'PATCH', `/v1/crm/${b.business.id}/campaigns/${id}`, { campaignType: 'special_offer' })).statusCode).toBe(404);
    expect((await go(a.user, 'PATCH', `${crm}/campaigns/${id}`, { campaignType: '' })).json()).toEqual({ ok: true, campaignType: null });
    expect((await go(a.user, 'GET', `${crm}/campaigns?type=business_anniversary`)).json().campaigns).toEqual([]);
    await go(a.user, 'PATCH', `${crm}/campaigns/${id}`, { campaignType: 'special_offer' });
    expect((await go(a.user, 'PATCH', `${crm}/campaigns/${id}`, { campaignType: 'none' })).json()).toEqual({ ok: true, campaignType: null });
  });
});
