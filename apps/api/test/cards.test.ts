// B-08 Digital business card (MBP 20 acceptance: scan a card as a guest and a member, neither sees hidden fields, revoking the link disables both
// views), plus a contact exchange both sides approve, saved in each CRM with the meeting and a follow-up reminder.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let owner: M; let member: M; let other: M; let visitor: User; let tok = '';
const call = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/cards' + url, headers: u ? u.auth : { 'x-thenet-association': 'the-net' }, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  owner = await makeActiveMember(t, admin, 'Card Owner Roofing');
  member = await makeActiveMember(t, admin, 'Card Scanner Supply');
  other = await makeActiveMember(t, admin, 'Card Bystander Co');
  visitor = await register(t, 'Card Visitor');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('digital business card', () => {
  it('only owners and managers set the card; each field has its own audience', async () => {
    expect((await call(member.user, 'PUT', '/mine', { businessId: owner.business.id, personName: 'X' })).statusCode).toBe(403);
    const r = await call(owner.user, 'PUT', '/mine', { businessId: owner.business.id, personName: 'Dana Reyes', personTitle: 'Owner', phone: '214-555-0101', email: 'dana@example.org',
      address: '100 Main St, Dallas TX', nameLevel: 'public', phoneLevel: 'members', emailLevel: 'exchange', addressLevel: 'hidden', websiteLevel: 'public', showServices: true });
    expect(r.statusCode).toBe(200);
    const mine = (await call(owner.user, 'GET', `/mine?businessId=${owner.business.id}`)).json().card;
    tok = mine.token; expect(tok).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(mine.preview.guest).toMatchObject({ personName: 'Dana Reyes', phone: null, email: null, address: null });
    expect(mine.preview.member).toMatchObject({ phone: '214-555-0101', email: null, address: null });
    expect(mine.preview.exchange).toMatchObject({ email: 'dana@example.org', address: null });
    expect((await call(other.user, 'GET', `/mine?businessId=${owner.business.id}`)).statusCode).toBe(403);
  });

  it('a guest and a member scan the card and neither sees hidden fields', async () => {
    const guest = (await call(null, 'GET', `/scan/${tok}`)).json().card;
    expect(guest).toMatchObject({ business: 'Card Owner Roofing', personName: 'Dana Reyes', phone: null, email: null, address: null, viewer: 'guest' });
    expect((await call(visitor, 'GET', `/scan/${tok}`)).json().card.phone).toBeNull();
    const mem = (await call(member.user, 'GET', `/scan/${tok}?viewerBiz=${member.business.id}`)).json().card;
    expect(mem).toMatchObject({ phone: '214-555-0101', email: null, address: null, viewer: 'member' });
    const v = await call(null, 'GET', `/scan/${tok}/vcard`);
    expect(v.headers['content-type']).toContain('text/vcard');
    expect(v.body).toContain('FN:Dana Reyes'); expect(v.body).not.toContain('214-555-0101'); expect(v.body).not.toContain('dana@example.org');
    // Another business's id does not unlock exchange fields for someone outside it.
    expect((await call(other.user, 'GET', `/scan/${tok}?viewerBiz=${member.business.id}`)).json().card.viewer).toBe('member');
  });

  it('a contact exchange needs the card business to approve; approval saves both contacts with the meeting and a follow-up', async () => {
    expect((await call(visitor, 'POST', `/scan/${tok}/exchange`, { businessId: member.business.id })).statusCode).toBe(403);
    expect((await call(owner.user, 'POST', `/scan/${tok}/exchange`, { businessId: owner.business.id })).statusCode).toBe(400);
    const r = await call(member.user, 'POST', `/scan/${tok}/exchange`, { businessId: member.business.id, metAt: 'December mixer', metOn: '2026-12-10', note: 'Talked about supply pricing' });
    expect(r.statusCode).toBe(201); const id = r.json().id;
    expect((await call(member.user, 'POST', `/scan/${tok}/exchange`, { businessId: member.business.id })).statusCode).toBe(409);
    expect((await call(member.user, 'POST', `/exchanges/${id}`, { action: 'approve' })).statusCode).toBe(403);
    expect((await call(other.user, 'GET', `/exchanges?businessId=${owner.business.id}`)).statusCode).toBe(403);
    expect((await call(owner.user, 'GET', `/exchanges?businessId=${owner.business.id}`)).json().exchanges[0]).toMatchObject({ direction: 'incoming', status: 'requested', metAt: 'December mixer', other: { name: 'Card Scanner Supply' } });
    expect((await call(owner.user, 'POST', `/exchanges/${id}`, { action: 'approve' })).statusCode).toBe(200);
    expect((await call(owner.user, 'POST', `/exchanges/${id}`, { action: 'decline' })).statusCode).toBe(409);
    const saved = (await t.db.system(s => s.query(`select c.business_id, c.first_name, c.email, c.phone, c.source, c.source_detail, k.title, k.due_at from crm_contacts c join crm_tasks k on k.contact_id = c.id
      where c.business_id in ($1,$2) and c.source = 'qr' order by c.business_id = $1 desc`, [member.business.id, owner.business.id]))).rows;
    expect(saved.length).toBe(2);
    expect(saved[0]).toMatchObject({ business_id: member.business.id, first_name: 'Dana Reyes', email: 'dana@example.org', phone: '214-555-0101' });
    expect(saved[0].source_detail).toContain('December mixer');
    expect(saved[1].business_id).toBe(owner.business.id);
    expect(new Date(saved[0].due_at).getTime()).toBeGreaterThan(Date.now());
    // After the exchange the member sees exchange fields on a scan, still never the hidden address.
    expect((await call(member.user, 'GET', `/scan/${tok}?viewerBiz=${member.business.id}`)).json().card).toMatchObject({ email: 'dana@example.org', address: null, viewer: 'exchange' });
    expect((await call(member.user, 'POST', `/scan/${tok}/exchange`, { businessId: member.business.id })).statusCode).toBe(409);
  });

  it('revoking the link disables both views; a new link works and the old one stays dead', async () => {
    expect((await call(member.user, 'POST', '/mine/link', { businessId: owner.business.id, action: 'revoke' })).statusCode).toBe(403);
    expect((await call(owner.user, 'POST', '/mine/link', { businessId: owner.business.id, action: 'revoke' })).statusCode).toBe(200);
    expect((await call(null, 'GET', `/scan/${tok}`)).statusCode).toBe(404);
    expect((await call(member.user, 'GET', `/scan/${tok}?viewerBiz=${member.business.id}`)).statusCode).toBe(404);
    expect((await call(owner.user, 'GET', `/mine/qr.png?businessId=${owner.business.id}`)).statusCode).toBe(404);
    expect((await call(owner.user, 'POST', '/mine/link', { businessId: owner.business.id, action: 'new' })).statusCode).toBe(200);
    const fresh = (await call(owner.user, 'GET', `/mine?businessId=${owner.business.id}`)).json().card.token;
    expect(fresh).not.toBe(tok);
    expect((await call(null, 'GET', `/scan/${fresh}`)).statusCode).toBe(200);
    expect((await call(null, 'GET', `/scan/${tok}`)).statusCode).toBe(404);
    const qr = await call(owner.user, 'GET', `/mine/qr.png?businessId=${owner.business.id}`);
    expect(qr.statusCode).toBe(200); expect(qr.headers['content-type']).toBe('image/png');
  });

  it('the card row with private values is not readable by other members directly', async () => {
    const assoc = (await t.db.system(s => s.query('select association_id a from business_cards where business_id = $1', [owner.business.id]))).rows[0].a;
    const n = (await t.db.tx({ userId: other.user.id, mfa: false, associationId: assoc }, s => s.query('select count(*)::int n from business_cards'))).rows[0].n;
    expect(n).toBe(0);
  });
});
