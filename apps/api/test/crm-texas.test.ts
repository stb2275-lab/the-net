// W-40 (Steven, 16 December 2026: "in the CRM make sure we can market all buisness in the texas area"; card answer "Texas public list plus regions").
// A business loads a list it has the right to use, such as the Texas Comptroller's Active Sales Tax Permit Holders file, into its own private CRM,
// picks businesses by county, city, ZIP, NAICS or a saved region, adds them to the Prospecting pipeline or exports them, and marks do-not-contact.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makeBusiness, makePaidBusiness, type TestApp, type User } from './helpers.js';

let t: TestApp; let owner: User; let biz: { id: string }; let outsider: User;
const base = () => `/v1/crm/${biz.id}`;

// Column names as the Comptroller file uses them, after lower-casing and dropping spaces and underscores.
const CSV = [
  'Taxpayer Number,Taxpayer Name,Outlet Number,Outlet Name,Outlet Address,Outlet City,Outlet State,Outlet Zip Code,Outlet County Code,Outlet NAICS Code',
  '32011111111,ALPHA HOLDINGS LLC,00001,Alpha Coffee,100 Main St,Dallas,TX,75201,057,722515',
  '32011111111,ALPHA HOLDINGS LLC,00002,Alpha Coffee Uptown,200 McKinney Ave,Dallas,TX,752041234,057,722515',
  '32022222222,BRAVO PLUMBING INC,00001,Bravo Plumbing,5 Elm St,Fort Worth,TX,76102,220,238220',
  '32033333333,CHARLIE SIGNS,00001,Charlie Signs,9 Oak St,Plano,TX,75074,043,339950',
  '32044444444,DELTA,00001,,1 Nowhere,Austin,TX,78701,227,541110',
  '32011111111,ALPHA HOLDINGS LLC,00001,Alpha Coffee,100 Main St,Dallas,TX,75201,057,722515',
].join('\n');

beforeAll(async () => {
  t = await makeApp();
  owner = await register(t, 'Texas List Owner');
  biz = await makePaidBusiness(t, owner, 'Lone Star Marketing');
  outsider = await register(t, 'Texas Outsider');
  await makePaidBusiness(t, outsider, 'Outsider Texas Co');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Texas business list in the CRM', () => {
  it('previews the Comptroller columns, then loads businesses with no email or text permission and no duplicates', async () => {
    const pv = await t.app.inject({ method: 'POST', url: `${base()}/texas/import/preview`, headers: owner.auth, payload: { csv: CSV } });
    expect(pv.statusCode).toBe(200);
    const p = pv.json();
    expect(p.mapping).toMatchObject({ taxpayer_number: 0, outlet_number: 2, name: 3, street: 4, city: 5, state: 6, zip: 7, county: 8, naics: 9 });
    expect(p).toMatchObject({ total: 6, usable: 5, duplicateInFile: 1, hasEmailColumn: false, alreadyLoaded: 0 });
    expect(p.sample[1]).toMatchObject({ externalId: '32011111111-00002', zip: '75204-1234', county: '057' });
    expect(p.sample[4].problems).toContain('no business name');

    const no = await t.app.inject({ method: 'POST', url: `${base()}/texas/import/commit`, headers: owner.auth, payload: { csv: CSV, listSource: 'Comptroller permit holders' } });
    expect(no.statusCode).toBe(400);
    const cm = await t.app.inject({ method: 'POST', url: `${base()}/texas/import/commit`, headers: owner.auth, payload: { csv: CSV, listSource: 'Comptroller permit holders', rightToUse: true } });
    expect(cm.json()).toEqual({ created: 4, updated: 0, skipped: 2 });
    const again = await t.app.inject({ method: 'POST', url: `${base()}/texas/import/commit`, headers: owner.auth, payload: { csv: CSV, listSource: 'Comptroller permit holders', rightToUse: true } });
    expect(again.json()).toEqual({ created: 0, updated: 4, skipped: 2 });
    const rows = (await t.db.system(s => s.query('select name, tags, phone, address from crm_companies where business_id = $1 and list_source is not null order by name', [biz.id]))).rows;
    expect(rows.map(r => r.name)).toEqual(['Alpha Coffee', 'Alpha Coffee Uptown', 'Bravo Plumbing', 'Charlie Signs']);
    expect(rows[0].tags).toEqual(['Texas list']);
    expect(rows[0].address).toBe('100 Main St, Dallas, TX 75201');
    expect((await t.db.system(s => s.query('select count(*)::int n from crm_contacts where business_id = $1', [biz.id]))).rows[0].n).toBe(0);
  });

  it('filters by county, city, ZIP prefix and NAICS, with counts by county', async () => {
    const all = (await t.app.inject({ method: 'GET', url: `${base()}/texas?state=TX`, headers: owner.auth })).json();
    expect(all.total).toBe(4);
    expect(all.byCounty).toContainEqual({ county: '057', count: 2 });
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas?county=057`, headers: owner.auth })).json().total).toBe(2);
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas?city=fort%20worth`, headers: owner.auth })).json().items[0].name).toBe('Bravo Plumbing');
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas?zip=750,761`, headers: owner.auth })).json().total).toBe(2);
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas?naics=7225`, headers: owner.auth })).json().total).toBe(2);
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas?q=signs`, headers: owner.auth })).json().items[0].name).toBe('Charlie Signs');
    const places = (await t.app.inject({ method: 'GET', url: `${base()}/texas/places?state=TX`, headers: owner.auth })).json();
    expect(places.counties.map((x: any) => x.value)).toEqual(['043', '057', '220']);
  });

  it('saves a region from the loaded counties and cities and filters by it', async () => {
    const bad = await t.app.inject({ method: 'POST', url: `${base()}/regions`, headers: owner.auth, payload: { name: 'Empty' } });
    expect(bad.statusCode).toBe(400);
    const r = await t.app.inject({ method: 'POST', url: `${base()}/regions`, headers: owner.auth, payload: { name: 'Dallas and Plano', counties: ['057'], cities: ['Plano'] } });
    expect(r.statusCode).toBe(201);
    const id = r.json().region.id;
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas?regionId=${id}`, headers: owner.auth })).json().total).toBe(3);
    const up = await t.app.inject({ method: 'PUT', url: `${base()}/regions/${id}`, headers: owner.auth, payload: { name: 'Fort Worth', zipPrefixes: ['761'] } });
    expect(up.json().region.zipPrefixes).toEqual(['761']);
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas?regionId=${id}`, headers: owner.auth })).json().total).toBe(1);
    expect((await t.app.inject({ method: 'GET', url: `${base()}/regions`, headers: owner.auth })).json().regions).toHaveLength(1);
    expect((await t.app.inject({ method: 'DELETE', url: `${base()}/regions/${id}`, headers: owner.auth })).statusCode).toBe(200);
  });

  it('adds picked businesses to Prospecting once, and skips and never exports do-not-contact businesses', async () => {
    const list = (await t.app.inject({ method: 'GET', url: `${base()}/texas?county=057`, headers: owner.auth })).json().items;
    const dncNoReason = await t.app.inject({ method: 'POST', url: `${base()}/texas/do-not-contact`, headers: owner.auth, payload: { companyIds: [list[0].id], on: true } });
    expect(dncNoReason.statusCode).toBe(400);
    expect((await t.app.inject({ method: 'POST', url: `${base()}/texas/do-not-contact`, headers: owner.auth, payload: { companyIds: [list[0].id], on: true, reason: 'Asked not to be contacted' } })).json().changed).toBe(1);
    const pr = await t.app.inject({ method: 'POST', url: `${base()}/texas/prospect`, headers: owner.auth, payload: { filter: { county: '057', includeDoNotContact: true } } });
    expect(pr.json()).toMatchObject({ added: 1, alreadyInProspecting: 0, skippedDoNotContact: 1 });
    const pr2 = await t.app.inject({ method: 'POST', url: `${base()}/texas/prospect`, headers: owner.auth, payload: { companyIds: list.map((x: any) => x.id) } });
    expect(pr2.json()).toMatchObject({ added: 0, alreadyInProspecting: 1, skippedDoNotContact: 1 });
    const opp = (await t.db.system(s => s.query(`select o.stage_key, p.kind from crm_opportunities o join crm_pipelines p on p.id = o.pipeline_id where o.company_id = $1`, [list[1].id]))).rows;
    expect(opp).toEqual([{ stage_key: 'identified', kind: 'prospecting' }]);
    const shown = (await t.app.inject({ method: 'GET', url: `${base()}/texas?county=057`, headers: owner.auth })).json();
    expect(shown.total).toBe(1);
    expect(shown.items[0].inProspecting).toBe(true);
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas?county=057&includeDoNotContact=false`, headers: owner.auth })).json().total).toBe(1);
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas?county=057&includeDoNotContact=true`, headers: owner.auth })).json().total).toBe(2);
    const dncList = (await t.app.inject({ method: 'GET', url: `${base()}/texas?onlyDoNotContact=true`, headers: owner.auth })).json();
    expect(dncList.items.map((x: any) => [x.name, x.doNotContactReason])).toEqual([[list[0].name, 'Asked not to be contacted']]);
    const ex = await t.app.inject({ method: 'GET', url: `${base()}/texas/export.csv?state=TX&includeDoNotContact=true`, headers: owner.auth });
    expect(ex.statusCode).toBe(200);
    expect(ex.headers['content-type']).toContain('text/csv');
    expect(ex.body.split('\r\n')[0]).toBe('Business name,Street,City,County,State,ZIP,NAICS,Phone,Website,List');
    expect(ex.body).not.toContain(list[0].name + ',');
    expect(ex.body.trim().split('\r\n')).toHaveLength(4);
  });

  it('keeps one business out of another business list', async () => {
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas`, headers: outsider.auth })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'POST', url: `${base()}/texas/import/preview`, headers: outsider.auth, payload: { csv: CSV } })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: `${base()}/texas/export.csv`, headers: outsider.auth })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: `${base()}/regions`, headers: outsider.auth })).statusCode).toBe(403);
    const n = await t.db.tx({ userId: outsider.id, mfa: false }, s => s.query('select (select count(*) from crm_regions where business_id = $1)::int r, (select count(*) from crm_companies where business_id = $1)::int c', [biz.id]));
    expect(n.rows[0]).toEqual({ r: 0, c: 0 });
  });
});
