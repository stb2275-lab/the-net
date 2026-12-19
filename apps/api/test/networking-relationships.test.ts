// RR-176 (C21-0115, C21-0116, C21-0118, C21-0119, C21-0120, C21-0122): relationship finder on the networking page.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let me: M; let cust: M; let supp: M; let subc: M; let jm: M; let comp: M; let prof: M; let shop: M; let known: M; let off: M; let other: M; let blank: M;
let assoc: string;
const n = Math.random().toString(36).slice(2, 8);
const city = `Rftown ${n}`; const offer = `zq${n}gutters`; const seek = `zq${n}lumber`; const target = `zq${n}homeowners`;
const go = (u: User, url: string) => t.app.inject({ method: 'GET', url, headers: u.auth });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const set = (m: M, cols: string, vals: unknown[]) => sys(`update businesses set ${cols}, match_discovery_enabled = true where id = $1`, [m.business.id, ...vals]);
const find = async (type: string, u: User = me.user, biz = me.business.id) => {
  const r = await go(u, `/v1/networking/relationships?businessId=${biz}&type=${type}`);
  expect(r.statusCode, r.body).toBe(200); return r.json();
};
const ids = (o: any) => o.matches.map((x: any) => x.businessId);

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  const mk = (s: string) => makeActiveMember(t, admin, `Rf ${s} ${n}`);
  [me, cust, supp, subc, jm, comp, prof, shop, known, off, other, blank] = [await mk('Me'), await mk('Cust'), await mk('Supp'), await mk('Subc'), await mk('Jm'), await mk('Comp'),
    await mk('Prof'), await mk('Shop'), await mk('Known'), await mk('Off'), await mk('Other'), await mk('Blank')];
  assoc = (await sys('select association_id x from businesses where id = $1', [me.business.id])).rows[0].x;
  await set(me, `primary_industry_id = 21, city = $2, services_text = $3, seeks_from_members = $4, target_customers = $5`, [city, `We clean ${offer} on houses`, `Need a source of ${seek}`, `Local ${target} in Texas`]);
  await set(cust, `primary_industry_id = 2, city = $2, seeks_from_members = $3`, [city, `Looking for someone for ${offer}`]);
  await set(supp, `primary_industry_id = 19, services_text = $2`, [`Wholesale supplier of ${seek} and boards`]);
  await set(subc, `primary_industry_id = 21, city = $2, services_text = $3`, [city, 'We take subcontract work for home service companies']);
  await set(jm, `primary_industry_id = 30, city = $2, target_customers = $3, partnership_preferences = 'Co-marketing with trades'`, [city, `${target} planning a remodel`]);
  await set(comp, `primary_industry_id = 21, target_customers = $2`, [`${target}`]);
  await set(prof, `primary_industry_id = 20, city = $2, verification_status = 'verified'`, [city]);
  await set(shop, `primary_industry_id = 15, city = $2, target_customers = 'Small businesses and offices'`, [city]);
  await sys(`insert into listings(association_id, business_id, kind, name, description, pricing_mode, price_cents, status, primary_action) values ($1,$2,'physical',$3,'Bulk boxes.','fixed',4000,'published','request_information')`,
    [assoc, shop.business.id, `Office ${seek} kit`]);
  await sys(`update businesses set services_text = null, summary = null, offers_to_members = null, seeks_from_members = null, target_customers = null where id = $1`, [blank.business.id]);
  // Known already received a referral from Me, Off turned matchmaking off: neither may appear even though both look for what Me offers.
  await set(known, `seeks_from_members = $2`, [`We want ${offer}`]);
  await sys(`update businesses set seeks_from_members = $2, match_discovery_enabled = false where id = $1`, [off.business.id, `We want ${offer}`]);
  await sys(`insert into referrals(association_id, referring_business_id, referring_user_id, receiving_business_id, prospect_label, summary, dedupe_key, stage)
    values ($1,$2,$3,$4,'Homeowner','Needs a quote','rf1${n}','submitted')`, [assoc, me.business.id, me.user.id, known.business.id]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Relationship finder', () => {
  it('lists the six relationship kinds with the rule for each', async () => {
    const o = await find('customers');
    expect(o.types.map((x: any) => x.key)).toEqual(['customers', 'suppliers', 'subcontracting', 'joint_marketing', 'professional_services', 'purchasing']);
    expect(o.rule).toBe('Member businesses that say they are looking for what your business offers.');
  });

  it('potential customers are businesses looking for what the business offers, never one it already deals with or that turned matchmaking off', async () => {
    const o = await find('customers');
    expect(ids(o)).toContain(cust.business.id);
    expect(ids(o)).not.toContain(known.business.id);
    expect(ids(o)).not.toContain(off.business.id);
    expect(ids(o)).not.toContain(me.business.id);
    const c = o.matches.find((x: any) => x.businessId === cust.business.id);
    expect(c.reasons).toEqual(expect.arrayContaining([`Says it is looking for: ${offer}`, `Same city: ${city}`]));
    expect(c.links).toEqual({ view: `/m/${c.slug}`, introduction: `/portal/introductions?tab=ask&to=${cust.business.id}`, referral: `/portal/referrals?tab=new&to=${cust.business.id}` });
  });

  it('suppliers offer what the business is looking for', async () => {
    const o = await find('suppliers');
    expect(ids(o)).toContain(supp.business.id);
    expect(ids(o)).not.toContain(cust.business.id);
    expect(o.matches.find((x: any) => x.businessId === supp.business.id).reasons).toEqual(expect.arrayContaining([`Offers what you are looking for: ${seek}`, 'Describes itself as a supplier, wholesaler or distributor']));
  });

  it('matches whole words only, so a word inside a longer word is not a match', async () => {
    // App thread, 19 December 2026 05:19 UTC: "lumber" matched a plumbing business ("plumber"). Words now match on word boundaries.
    await set(other, `services_text = $2`, [`Licensed p${seek}ing crew`]);
    expect(ids(await find('suppliers'))).not.toContain(other.business.id);
    await set(other, `services_text = $2`, [`We sell ${seek}, delivered`]);
    expect(ids(await find('suppliers'))).toContain(other.business.id);
    await sys('update businesses set services_text = null where id = $1', [other.business.id]);
  });

  it('subcontracting finds businesses that say they give or take subcontract work', async () => {
    const o = await find('subcontracting');
    expect(o.matches.find((x: any) => x.businessId === subc.business.id).reasons).toContain('Says it gives or takes subcontract work');
  });

  it('joint marketing is a different industry selling to the same customers, so a competitor is left out', async () => {
    const o = await find('joint_marketing');
    expect(ids(o)).toContain(jm.business.id);
    expect(ids(o)).not.toContain(comp.business.id);
    expect(o.matches.find((x: any) => x.businessId === jm.business.id).reasons).toEqual(expect.arrayContaining([`Sells to the same customers: ${target}`, 'Different industry, so you are not competing', 'Open to partnerships']));
  });

  it('professional services and business purchasing', async () => {
    const p = await find('professional_services');
    expect(p.matches.find((x: any) => x.businessId === prof.business.id).reasons).toEqual(expect.arrayContaining(['Industry: Professional services', 'Verified business information']));
    const s = await find('purchasing');
    expect(s.matches.find((x: any) => x.businessId === shop.business.id).reasons).toEqual(expect.arrayContaining(['Sells to other businesses', `Offers what you are looking for: ${seek}`]));
  });

  it('says what to fill in when the profile has nothing to match on', async () => {
    const o = await find('customers', blank.user, blank.business.id);
    expect(o.matches).toEqual([]);
    expect(o.missing).toMatch(/Add what your business offers in My Profile/);
    expect((await find('joint_marketing', blank.user, blank.business.id)).missing).toMatch(/Add who your customers are/);
  });

  it('is only for the business\'s own people and only for listed kinds', async () => {
    expect((await go(other.user, `/v1/networking/relationships?businessId=${me.business.id}&type=customers`)).statusCode).toBe(403);
    expect((await go(me.user, `/v1/networking/relationships?businessId=${me.business.id}&type=competitors`)).statusCode).toBe(400);
  });
});
