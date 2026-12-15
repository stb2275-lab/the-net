import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makeAdmin, makeActiveMember, makeBusiness, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let seller: Awaited<ReturnType<typeof makeActiveMember>>; let buyer: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  seller = await makeActiveMember(t, admin, 'Seller Supply'); buyer = await makeActiveMember(t, admin, 'Buyer Build');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

const base = { kind: 'service', name: 'Roof inspection', category: 'Roofing', description: 'Full drone and hands-on roof inspection with a written report.',
  pricingMode: 'fixed', priceCents: 25000, memberPriceCents: 20000, primaryAction: 'request_quote' };

async function listing(extra: Record<string, unknown> = {}) {
  const r = await t.app.inject({ method: 'POST', url: '/v1/listings', headers: seller.user.auth, payload: { ...base, businessId: seller.business.id, ...extra } });
  if (r.statusCode !== 201) throw new Error(r.body);
  const id = r.json().id as string;
  const p = await t.app.inject({ method: 'POST', url: `/v1/listings/${id}/publish`, headers: seller.user.auth, payload: { publish: true } });
  return { id, status: p.json().status as string };
}

describe('storefront listings', () => {
  it('publishes a clean listing and shows the member price only to active members', async () => {
    const l = await listing();
    expect(l.status).toBe('published');
    const anon = (await t.app.inject({ method: 'GET', url: `/v1/listings/${l.id}` })).json();
    expect(anon.listing.priceCents).toBe(25000);
    expect(anon.listing.memberPriceCents).toBeNull();
    const mem = (await t.app.inject({ method: 'GET', url: `/v1/listings/${l.id}`, headers: buyer.user.auth })).json();
    expect(mem.listing.memberPriceCents).toBe(20000);
  });

  it('blocks prohibited terms and holds review terms for a moderator', async () => {
    await t.app.inject({ method: 'POST', url: '/v1/listings/moderation/prohibited-terms', headers: admin.auth, payload: { term: 'counterfeit', category: 'illegal goods', action: 'block' } });
    await t.app.inject({ method: 'POST', url: '/v1/listings/moderation/prohibited-terms', headers: admin.auth, payload: { term: 'guaranteed returns', category: 'financial claims', action: 'review' } });
    const blocked = await listing({ name: 'Counterfeit handbags' });
    expect(blocked.status).toBe('rejected');
    const held = await listing({ name: 'Business coaching', description: 'Guaranteed returns in 30 days.' });
    expect(held.status).toBe('pending_review');
    expect((await t.app.inject({ method: 'GET', url: `/v1/listings?businessId=${seller.business.id}&q=coaching` })).json().listings).toHaveLength(0);
    const own = (await t.app.inject({ method: 'GET', url: `/v1/listings?businessId=${seller.business.id}&manage=true&q=coaching`, headers: seller.user.auth })).json().listings;
    expect(own.map((x: any) => x.status)).toContain('pending_review');
    expect((await t.app.inject({ method: 'GET', url: `/v1/listings?businessId=${seller.business.id}&manage=true&q=coaching`, headers: buyer.user.auth })).json().listings).toHaveLength(0);
    const queue = (await t.app.inject({ method: 'GET', url: '/v1/listings/moderation/queue', headers: admin.auth })).json().listings;
    expect(queue.some((x: { id: string }) => x.id === held.id)).toBe(true);
    const m = await t.app.inject({ method: 'POST', url: `/v1/listings/${held.id}/moderate`, headers: admin.auth, payload: { decision: 'reject', note: 'Earnings claims need substantiation.' } });
    expect(m.json().status).toBe('rejected');
    const audit = (await t.db.system(s => s.query(`select action from audit_log where target_id = $1 order by id`, [held.id]))).rows.map(r => r.action);
    expect(audit).toContain('listing.moderate_reject');
  });

  it('a non-member of the business cannot edit or publish its listing', async () => {
    const l = await listing();
    const r = await t.app.inject({ method: 'PUT', url: `/v1/listings/${l.id}`, headers: buyer.user.auth, payload: { ...base, name: 'Hijacked' } });
    expect([403, 404]).toContain(r.statusCode);
    const p = await t.app.inject({ method: 'POST', url: `/v1/listings/${l.id}/publish`, headers: buyer.user.auth, payload: { publish: false } });
    expect([403, 404]).toContain(p.statusCode);
  });

  it('an edited published listing is checked again before it shows', async () => {
    const l = await listing();
    await t.app.inject({ method: 'PUT', url: `/v1/listings/${l.id}`, headers: seller.user.auth, payload: { ...base, description: 'Now with guaranteed returns' } });
    const st = (await t.db.system(s => s.query('select status from listings where id = $1', [l.id]))).rows[0].status;
    expect(st).toBe('pending_review');
  });

  it('a business without an active membership cannot publish', async () => {
    const u = await register(t, 'Unpaid Owner');
    const b = await makeBusiness(t, u, 'Unpaid Co');
    const r = await t.app.inject({ method: 'POST', url: '/v1/listings', headers: u.auth, payload: { ...base, businessId: b.id } });
    const p = await t.app.inject({ method: 'POST', url: `/v1/listings/${r.json().id}/publish`, headers: u.auth, payload: { publish: true } });
    expect(p.json().error).toBe('membership_not_active');
  });

  it('saves listings per member', async () => {
    const l = await listing();
    await t.app.inject({ method: 'POST', url: `/v1/listings/${l.id}/save`, headers: buyer.user.auth, payload: { saved: true } });
    const mine = (await t.app.inject({ method: 'GET', url: '/v1/listings?saved=true', headers: buyer.user.auth })).json().listings;
    expect(mine.map((x: { id: string }) => x.id)).toContain(l.id);
    const theirs = (await t.app.inject({ method: 'GET', url: '/v1/listings?saved=true', headers: seller.user.auth })).json().listings;
    expect(theirs.map((x: { id: string }) => x.id)).not.toContain(l.id);
  });
});

describe('story pages', () => {
  it('cannot publish an empty page, then publishes and respects section visibility', async () => {
    const id = seller.business.id;
    const empty = await t.app.inject({ method: 'POST', url: `/v1/pages/${id}/publish`, headers: seller.user.auth, payload: { publish: true } });
    expect(empty.json().error).toBe('page_empty');
    await t.app.inject({ method: 'PUT', url: `/v1/pages/${id}/sections/who_i_am`, headers: seller.user.auth, payload: { locale: 'en', body: 'Third generation roofer in Dallas.', visibility: 'public' } });
    await t.app.inject({ method: 'PUT', url: `/v1/pages/${id}/sections/how_members_help_me`, headers: seller.user.auth, payload: { locale: 'en', body: 'Introductions to property managers.', visibility: 'members' } });
    await t.app.inject({ method: 'PUT', url: `/v1/pages/${id}/sections/business_goals`, headers: seller.user.auth, payload: { locale: 'en', body: 'Open a second crew by spring.', visibility: 'private' } });
    const pub = await t.app.inject({ method: 'POST', url: `/v1/pages/${id}/publish`, headers: seller.user.auth, payload: { publish: true } });
    expect(pub.statusCode).toBe(200);
    const keys = (r: { sections: { key: string }[] }) => r.sections.map(s => s.key).sort();
    const anon = (await t.app.inject({ method: 'GET', url: `/v1/pages/by-slug/${seller.business.slug}` })).json();
    expect(keys(anon)).toEqual(['who_i_am']);
    const mem = (await t.app.inject({ method: 'GET', url: `/v1/pages/by-slug/${seller.business.slug}`, headers: buyer.user.auth })).json();
    expect(keys(mem)).toEqual(['how_members_help_me', 'who_i_am']);
    const prev = (await t.app.inject({ method: 'GET', url: `/v1/pages/${id}/preview`, headers: seller.user.auth })).json();
    expect(keys(prev)).toEqual(['business_goals', 'how_members_help_me', 'who_i_am']);
    const notTeam = await t.app.inject({ method: 'GET', url: `/v1/pages/${id}/preview`, headers: buyer.user.auth });
    expect(notTeam.statusCode).toBe(403);
  });

  it('shows a testimonial only after review and requires a material connection for partners', async () => {
    const id = seller.business.id;
    const noConn = await t.app.inject({ method: 'POST', url: `/v1/pages/${id}/testimonials`, headers: seller.user.auth, payload: { giverName: 'Dana Ruiz', relationship: 'partner',
      body: 'They always show up on time.', consentEvidence: 'Email from Dana on 2026-11-02 approving use.', receivedAt: '2026-11-02' } });
    expect(noConn.json().error).toBe('material_connection_required');
    const tm = await t.app.inject({ method: 'POST', url: `/v1/pages/${id}/testimonials`, headers: seller.user.auth, payload: { giverName: 'Lee Park', relationship: 'customer',
      body: 'Found hail damage our insurer missed.', consentEvidence: 'Signed release form dated 2026-10-14.', receivedAt: '2026-10-14' } });
    expect(tm.json().status).toBe('pending');
    const before = (await t.app.inject({ method: 'GET', url: `/v1/pages/by-slug/${seller.business.slug}` })).json();
    expect(before.testimonials).toHaveLength(0);
    await t.app.inject({ method: 'POST', url: `/v1/pages/testimonials/${tm.json().id}/review`, headers: admin.auth, payload: { decision: 'approved' } });
    const after = (await t.app.inject({ method: 'GET', url: `/v1/pages/by-slug/${seller.business.slug}` })).json();
    expect(after.testimonials.map((x: { name: string }) => x.name)).toEqual(['Lee Park']);
  });

  it('gives the business team a QR code download and nobody else', async () => {
    expect((await t.app.inject({ method: 'GET', url: `/v1/pages/${seller.business.id}/qr.png` })).statusCode).toBe(401);
    expect((await t.app.inject({ method: 'GET', url: `/v1/pages/${seller.business.id}/qr.png`, headers: buyer.user.auth })).statusCode).toBe(403);
    const r = await t.app.inject({ method: 'GET', url: `/v1/pages/${seller.business.id}/qr.png`, headers: seller.user.auth });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('image/png');
    expect(r.rawPayload.subarray(0, 4).toString('hex')).toBe('89504e47');
  });
});

describe('media uploads', () => {
  it('refuses disallowed types and oversized files before any storage call', async () => {
    const exe = await t.app.inject({ method: 'POST', url: '/v1/media/uploads', headers: seller.user.auth, payload: { businessId: seller.business.id, mimeType: 'application/x-msdownload', bytes: 1000 } });
    expect(exe.json().error).toBe('file_type_not_allowed');
    const big = await t.app.inject({ method: 'POST', url: '/v1/media/uploads', headers: seller.user.auth, payload: { businessId: seller.business.id, mimeType: 'image/jpeg', bytes: 5e9 } });
    expect(big.json().error).toBe('file_too_large');
  });

  it('reports storage as not configured instead of pretending to upload', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/v1/media/uploads', headers: seller.user.auth, payload: { businessId: seller.business.id, mimeType: 'image/jpeg', bytes: 20000 } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toBe('storage_not_configured');
  });
});
