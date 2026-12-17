// RR-94 (S25-0230, S25-0231, S25-0232): Find me someone like this filters by service territory, business capabilities and
// professional qualifications. Every word typed must appear; national or international businesses cover any territory.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let s: M; let a: M; let b: M; let c: M;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
const word = 'quarzite' + Math.random().toString(36).slice(2, 7);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  [s, a, b, c] = [await makeActiveMember(t, admin, 'Terr Seed Stone'), await makeActiveMember(t, admin, 'Terr Alpha Stone'), await makeActiveMember(t, admin, 'Terr Beta Stone'), await makeActiveMember(t, admin, 'Terr Gamma Stone')];
  await t.db.system(x => x.query(`update businesses set services_text = $2, city = null, region = null, service_area = null, service_scope = 'local', qualifications = null where id = any($1)`,
    [[s, a, b, c].map(m => m.business.id), `Custom ${word} countertops`]));
});
afterAll(async () => { await t.app.close(); await t.db.close(); });
const got = async (qs = '') => ((await inj(s.user, 'GET', `/matchmaker/like-this?kind=business&id=${s.business.id}&limit=40${qs}`)).json().matches as any[])
  .filter(m => [a, b, c].some(x => x.business.id === m.businessId));
const names = async (qs = '') => (await got(qs)).map(m => m.name).sort();

describe('Matchmaker territory, capability and qualification filters', () => {
  it('owners set them on their profile and each filter keeps only businesses that match every word', async () => {
    expect((await inj(a.user, 'PATCH', `/businesses/${a.business.id}`, { city: 'Plano', region: 'TX', serviceArea: 'Collin County and Denton County', qualifications: 'Licensed Texas contractor, OSHA 30 certified' })).statusCode).toBe(200);
    expect((await inj(b.user, 'PATCH', `/businesses/${b.business.id}`, { city: 'Tulsa', region: 'OK', serviceScope: 'national', qualifications: 'Natural Stone Institute accredited' })).statusCode).toBe(200);
    expect((await inj(c.user, 'PATCH', `/businesses/${c.business.id}`, { city: 'Dallas', region: 'TX', serviceArea: 'Dallas County', offersToMembers: 'Waterjet cutting and edge polishing' })).statusCode).toBe(200);
    expect(await names()).toEqual(['Terr Alpha Stone', 'Terr Beta Stone', 'Terr Gamma Stone']);
    // Territory: city, region and service area; a national business covers any territory.
    expect(await names('&territory=' + encodeURIComponent('Denton County'))).toEqual(['Terr Alpha Stone', 'Terr Beta Stone']);
    expect(await names('&territory=plano')).toEqual(['Terr Alpha Stone', 'Terr Beta Stone']);
    expect(await names('&territory=' + encodeURIComponent('Dallas County'))).toEqual(['Terr Beta Stone', 'Terr Gamma Stone']);
    expect(await names('&territory=' + encodeURIComponent('Harris County'))).toEqual(['Terr Beta Stone']);
    // Capability: services, summary, offers to members and published listings.
    expect(await names('&capability=waterjet')).toEqual(['Terr Gamma Stone']);
    expect(await names('&capability=' + encodeURIComponent('edge polishing'))).toEqual(['Terr Gamma Stone']);
    expect(await names('&capability=' + encodeURIComponent('edge sealing'))).toEqual([]);
    const lst = await t.db.system(x => x.query(`insert into listings(association_id, business_id, kind, name, category, description, pricing_mode, status, primary_action)
      select association_id, id, 'service', 'Stone sealing service', 'Sealing', 'Edge sealing for counters', 'request', 'published', 'request_quote' from businesses where id = $1 returning id`, [a.business.id]));
    expect(lst.rowCount).toBe(1);
    expect(await names('&capability=' + encodeURIComponent('edge sealing'))).toEqual(['Terr Alpha Stone']);
    // Qualification: the qualifications the business wrote.
    expect(await names('&qualification=osha')).toEqual(['Terr Alpha Stone']);
    expect(await names('&qualification=' + encodeURIComponent('stone accredited'))).toEqual(['Terr Beta Stone']);
    expect(await names('&qualification=' + encodeURIComponent('osha accredited'))).toEqual([]);
    // Filters combine.
    expect(await names('&territory=tx&qualification=licensed')).toEqual(['Terr Alpha Stone']);
    // Each result says why and shows the fields.
    const al = (await got('&territory=plano&qualification=osha'))[0];
    expect(al).toMatchObject({ name: 'Terr Alpha Stone', serviceArea: 'Collin County and Denton County', serviceScope: 'local', qualifications: 'Licensed Texas contractor, OSHA 30 certified' });
    expect(al.reasons).toEqual(expect.arrayContaining(['Serves plano', 'Lists the qualification: osha']));
    const be = (await got('&territory=' + encodeURIComponent('Harris County')))[0];
    expect(be.reasons).toContain('Covers Harris County (serves customers nationally)');
    const res = (await inj(s.user, 'GET', `/matchmaker/like-this?kind=business&id=${s.business.id}&territory=plano&capability=sealing`)).json();
    expect(res.filters).toMatchObject({ territory: 'plano', capability: 'sealing', qualification: null });
    expect((await inj(s.user, 'GET', `/matchmaker/like-this?kind=business&id=${s.business.id}&territory=${'x'.repeat(101)}`)).statusCode).toBe(400);
  });
});
