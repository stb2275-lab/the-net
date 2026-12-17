// B-15 Member-only offers: a member business posts an offer, other members in good standing claim a single-use code with a QR pass, the offering
// business redeems it once, limits hold, other members never see who claimed, and savings count only once the buyer confirms them.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let seller: M; let buyer: M; let other: M; let visitor: User;
const call = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/offers' + url, headers: u ? u.auth : {}, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  seller = await makeActiveMember(t, admin, 'Offer Seller Co');
  buyer = await makeActiveMember(t, admin, 'Offer Buyer Co');
  other = await makeActiveMember(t, admin, 'Offer Other Co');
  visitor = await register(t, 'Offer Visitor');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('member-only offers', () => {
  let offer = ''; let claim = ''; let code = ''; let limited = '';
  it('a business in good standing posts an offer; others cannot post for it', async () => {
    expect((await call(buyer.user, 'POST', '/', { businessId: seller.business.id, title: 'Not mine', details: 'Trying to post for another business.' })).statusCode).toBe(403);
    const r = await call(seller.user, 'POST', '/', { businessId: seller.business.id, title: '15 percent off printing', details: 'Fifteen percent off any print order for members of THE NET.', terms: 'One order per pass.' });
    expect(r.statusCode).toBe(201); offer = r.json().id;
    limited = (await call(seller.user, 'POST', '/', { businessId: seller.business.id, title: 'Free design consult', details: 'One free hour of design time.', totalLimit: 1 })).json().id;
  });

  it('active members see offers; a visitor without membership does not', async () => {
    const seen = (await call(buyer.user, 'GET', '/')).json().offers.map((o: any) => o.title);
    expect(seen).toContain('15 percent off printing');
    expect((await call(visitor, 'GET', '/')).statusCode).toBe(403);
    expect((await call(null, 'GET', '/')).statusCode).toBe(401);
  });

  it('claiming gives a single-use code; own offers and over-limit claims are refused', async () => {
    expect((await call(seller.user, 'POST', `/${offer}/claim`, { businessId: seller.business.id })).statusCode).toBe(400);
    const r = await call(buyer.user, 'POST', `/${offer}/claim`, { businessId: buyer.business.id });
    expect(r.statusCode).toBe(201); claim = r.json().claimId; code = r.json().code;
    expect(code).toMatch(/^[A-Z2-9]{10}$/);
    expect((await call(buyer.user, 'POST', `/${offer}/claim`, { businessId: buyer.business.id })).statusCode).toBe(409);
    expect((await call(buyer.user, 'POST', `/${limited}/claim`, { businessId: buyer.business.id })).statusCode).toBe(201);
    expect((await call(other.user, 'POST', `/${limited}/claim`, { businessId: other.business.id })).statusCode).toBe(409);
    const notified = (await t.db.system(s => s.query(`select count(*)::int n from notifications where event_key = 'offer.claimed' and user_id = $1`, [seller.user.id]))).rows[0].n;
    expect(notified).toBeGreaterThanOrEqual(2);
  });

  it('claims are seen only by the two businesses involved, and the QR pass only by the claimant', async () => {
    expect((await call(buyer.user, 'GET', `/claims?businessId=${buyer.business.id}&side=claimed`)).json().claims.map((c: any) => c.code)).toContain(code);
    expect((await call(seller.user, 'GET', `/claims?businessId=${seller.business.id}&side=offered`)).json().claims.length).toBe(2);
    expect((await call(other.user, 'GET', `/claims?businessId=${seller.business.id}&side=offered`)).statusCode).toBe(403);
    const assoc = (await t.db.system(s => s.query('select association_id a from member_offers where id = $1', [offer]))).rows[0].a;
    const leak = await t.db.tx({ userId: other.user.id, mfa: false, associationId: assoc }, s => s.query('select count(*)::int n from offer_claims'));
    expect(leak.rows[0].n).toBe(0);
    const qr = await call(buyer.user, 'GET', `/claims/${claim}/qr.png`);
    expect(qr.statusCode).toBe(200); expect(qr.headers['content-type']).toBe('image/png');
    expect([403, 404]).toContain((await call(other.user, 'GET', `/claims/${claim}/qr.png`)).statusCode);
  });

  it('the offering business redeems a code once; another business cannot redeem it', async () => {
    expect((await call(other.user, 'POST', '/redeem', { businessId: other.business.id, code })).statusCode).toBe(404);
    expect((await call(seller.user, 'POST', '/redeem', { businessId: seller.business.id, code: code.toLowerCase(), savingsCents: 4500 })).statusCode).toBe(200);
    expect((await call(seller.user, 'POST', '/redeem', { businessId: seller.business.id, code })).statusCode).toBe(409);
  });

  it('savings count only after the buyer confirms, and can be answered once', async () => {
    expect((await call(buyer.user, 'GET', `/claims?businessId=${buyer.business.id}&side=claimed`)).json().confirmedSavingsCents).toBe(0);
    expect((await call(seller.user, 'POST', `/claims/${claim}/savings`, { answer: 'confirm' })).statusCode).toBe(403);
    expect((await call(buyer.user, 'POST', `/claims/${claim}/savings`, { answer: 'confirm' })).statusCode).toBe(200);
    expect((await call(buyer.user, 'POST', `/claims/${claim}/savings`, { answer: 'dispute' })).statusCode).toBe(409);
    expect((await call(buyer.user, 'GET', `/claims?businessId=${buyer.business.id}&side=claimed`)).json().confirmedSavingsCents).toBe(4500);
    expect((await call(seller.user, 'GET', `/claims?businessId=${seller.business.id}&side=offered`)).json().confirmedSavingsCents).toBe(4500);
  });

  it('a paused offer cannot be claimed and an ended offer cannot be reopened', async () => {
    expect((await call(seller.user, 'POST', `/${offer}/status`, { status: 'paused' })).statusCode).toBe(200);
    expect((await call(other.user, 'POST', `/${offer}/claim`, { businessId: other.business.id })).statusCode).toBe(409);
    expect((await call(buyer.user, 'GET', '/')).json().offers.map((o: any) => o.id)).not.toContain(offer);
    expect((await call(seller.user, 'POST', `/${offer}/status`, { status: 'ended' })).statusCode).toBe(200);
    expect((await call(seller.user, 'POST', `/${offer}/status`, { status: 'active' })).statusCode).toBe(409);
  });
});
