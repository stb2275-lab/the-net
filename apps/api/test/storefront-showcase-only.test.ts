// Steven, 19 Dec 2026: no member money runs through THE NET and visitors are not sent to members' own websites.
// Storefront buttons are on-site requests only; Buy now and Visit website are refused by the API and by the database.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let seller: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); seller = await makeActiveMember(t, admin, 'Showcase Supply'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

const base = { kind: 'physical', name: 'Shingle kit', category: 'Roofing', description: 'A shingle repair kit shown on the member page.', pricingMode: 'fixed', priceCents: 9000 };
const post = (extra: Record<string, unknown>) => t.app.inject({ method: 'POST', url: '/v1/listings', headers: seller.user.auth, payload: { ...base, businessId: seller.business.id, ...extra } });

describe('storefront showcase only', () => {
  it('refuses Buy now and Visit website as the main button or an extra button', async () => {
    expect((await post({ primaryAction: 'buy_now' })).statusCode).toBe(400);
    expect((await post({ primaryAction: 'visit_website', externalUrl: 'https://example.com' })).statusCode).toBe(400);
    expect((await post({ primaryAction: 'request_quote', secondaryActions: ['buy_now'] })).statusCode).toBe(400);
  });

  it('keeps on-site requests and never stores or returns a website link', async () => {
    const r = await post({ primaryAction: 'request_information', secondaryActions: ['request_quote'], externalUrl: 'https://example.com/shop' });
    expect(r.statusCode).toBe(201);
    const got = (await t.app.inject({ method: 'GET', url: `/v1/listings/${r.json().id}`, headers: seller.user.auth })).json().listing;
    expect(got.primaryAction).toBe('request_information');
    expect(got).not.toHaveProperty('externalUrl');
    const row = (await t.db.system(s => s.query('select external_url from listings where id = $1', [r.json().id]))).rows[0];
    expect(row.external_url).toBeNull();
  });

  it('the database refuses checkout and website buttons even outside the API', async () => {
    const assoc = (await t.db.system(s => s.query('select association_id from businesses where id = $1', [seller.business.id]))).rows[0].association_id;
    for (const act of ['buy_now', 'visit_website']) {
      await expect(t.db.system(s => s.query(`insert into listings(association_id, business_id, kind, name, pricing_mode, price_cents, primary_action, external_url) values ($1,$2,'physical','X','fixed',100,$3,'https://example.com')`, [assoc, seller.business.id, act]))).rejects.toThrow(/listings_primary_action_check/);
    }
    await expect(t.db.system(s => s.query(`insert into listings(association_id, business_id, kind, name, pricing_mode, primary_action, secondary_actions) values ($1,$2,'service','Y','request','request_quote','{visit_website}')`, [assoc, seller.business.id]))).rejects.toThrow(/listings_secondary_actions_on_site/);
  });

  it('member pages no longer hand visitors an outside booking link', async () => {
    const put = await t.app.inject({ method: 'PUT', url: `/v1/pages/${seller.business.id}`, headers: seller.user.auth, payload: { tagline: 'Roof repair', bookingUrl: 'https://example.com/book' } });
    expect(put.statusCode).toBeLessThan(300);
    const view = await t.app.inject({ method: 'GET', url: `/v1/pages/${seller.business.id}/preview`, headers: seller.user.auth });
    expect(view.statusCode).toBe(200);
    expect(view.json().page.tagline).toBe('Roof repair');
    expect(view.json().page.bookingUrl).toBeNull();
  });

  it('the member page shows contact details and hours the business chose, and never a website', async () => {
    const other = await makeActiveMember(t, admin, 'Showcase Visitor');
    const put = await t.app.inject({ method: 'PUT', url: '/v1/cards/mine', headers: seller.user.auth, payload: { businessId: seller.business.id, personName: 'Sam Seller',
      phone: '214-555-0100', email: 'sam@example.com', address: '1 Main St, Dallas', hours: 'Mon to Fri 8 to 5', phoneLevel: 'public', emailLevel: 'members', addressLevel: 'hidden', hoursLevel: 'public', websiteLevel: 'public' } });
    expect(put.statusCode).toBeLessThan(300);
    const guest = (await t.app.inject({ method: 'GET', url: `/v1/cards/page/${seller.business.id}` })).json().contact;
    expect(guest).toEqual({ personName: 'Sam Seller', phone: '214-555-0100', hours: 'Mon to Fri 8 to 5' });
    const member = (await t.app.inject({ method: 'GET', url: `/v1/cards/page/${seller.business.id}`, headers: other.user.auth })).json().contact;
    expect(member.email).toBe('sam@example.com');
    expect(member).not.toHaveProperty('address');
    expect(member).not.toHaveProperty('website');
    await t.app.inject({ method: 'PUT', url: '/v1/cards/mine', headers: seller.user.auth, payload: { businessId: seller.business.id, phone: '214-555-0100', phoneLevel: 'public', onPage: false } });
    expect((await t.app.inject({ method: 'GET', url: `/v1/cards/page/${seller.business.id}` })).json().contact).toBeNull();
  });
});

describe('featuring a fellow member product', () => {
  it('features other members published items only, at most six, and hides an item once it is unpublished', async () => {
    const other = await makeActiveMember(t, admin, 'Featured Maker');
    const mk = async (name: string, who = other) => {
      const r = await t.app.inject({ method: 'POST', url: '/v1/listings', headers: who.user.auth, payload: { ...base, name, primaryAction: 'request_quote', businessId: who.business.id } });
      const id = r.json().id as string;
      await t.app.inject({ method: 'POST', url: `/v1/listings/${id}/publish`, headers: who.user.auth, payload: { publish: true } });
      return id;
    };
    const theirs = await mk('Cedar planter box'); const own = await mk('Own shingle kit', seller);
    const put = (ids: string[], who = seller) => t.app.inject({ method: 'PUT', url: `/v1/listings/featured-on/${seller.business.id}`, headers: who.user.auth, payload: { listingIds: ids } });
    expect((await put([own])).statusCode).toBe(400);
    expect((await put([theirs], other)).statusCode).toBe(403);
    expect((await put([theirs])).statusCode).toBe(200);
    const shown = (await t.app.inject({ method: 'GET', url: `/v1/listings/featured-on/${seller.business.id}` })).json().listings;
    expect(shown.map((l: any) => l.id)).toEqual([theirs]);
    expect(shown[0].businessName).toBe(other.business.displayName ?? shown[0].businessName);
    const seven = await Promise.all(Array.from({ length: 7 }, (_, i) => mk('Planter ' + i)));
    expect((await put(seven)).statusCode).toBe(400);
    await t.app.inject({ method: 'POST', url: `/v1/listings/${theirs}/publish`, headers: other.user.auth, payload: { publish: false } });
    expect((await t.app.inject({ method: 'GET', url: `/v1/listings/featured-on/${seller.business.id}` })).json().listings).toHaveLength(0);
    const assoc = (await t.db.system(s => s.query('select association_id from businesses where id = $1', [seller.business.id]))).rows[0].association_id;
    await expect(t.db.system(s => s.query('insert into page_featured_listings(association_id, business_id, listing_id) values ($1,$2,$3)', [assoc, seller.business.id, own]))).rejects.toThrow(/featured_listing_invalid/);
  });
});
