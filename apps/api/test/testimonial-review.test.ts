// Click test P2-W01: testimonials sent through a member's link wait in an office list; a reviewer outside the business approves or
// turns them down, the business owner hears the result, and an approved testimonial shows on the member page.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, register, makePaidBusiness, type TestApp, type User } from './helpers.js';

let t: TestApp; let owner: User; let reviewer: User; let biz: { id: string };
const H = { 'x-thenet-association': 'the-net' };
const inj = (method: string, url: string, payload?: unknown, u: User | null = owner) => t.app.inject({ method: method as any, url, headers: u ? u.auth : H, payload: payload as any });
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;

beforeAll(async () => {
  t = await makeApp();
  reviewer = await makeAdmin(t, 'content_moderator');
  owner = await register(t, 'Review Owner');
  biz = await makePaidBusiness(t, owner, 'Testimonial Review Co');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

async function send(body: string) {
  const c = (await inj('POST', `/v1/crm/${biz.id}/contacts`, { firstName: 'Lee', lastName: 'Buyer', allowDuplicate: true })).json().contact.id;
  const link = (await inj('POST', `/v1/crm/${biz.id}/contacts/${c}/testimonial-request`)).json().link as string;
  const token = link.split('/testimonial/')[1]!;
  const sub = await inj('POST', `/v1/testimonial-requests/${token}`, { giverName: 'Lee B.', relationship: 'customer', body, consent: true }, null);
  expect(sub.statusCode, sub.body).toBe(201);
  return sub.json().id as string;
}

describe('testimonial review', () => {
  it('lists pending testimonials for reviewers only and approves them onto the member page', async () => {
    const id = await send('Fast, careful work on our office move.');
    expect((await inj('GET', '/v1/pages/testimonials/pending')).statusCode).toBe(403);
    const list = (await inj('GET', '/v1/pages/testimonials/pending', undefined, reviewer)).json().testimonials;
    expect(list.find((x: any) => x.id === id)).toMatchObject({ business: 'Testimonial Review Co', name: 'Lee B.', viaLink: true, canReview: true });
    expect((await inj('POST', `/v1/pages/testimonials/${id}/review`, { decision: 'approved' }, reviewer)).statusCode).toBe(200);
    expect((await inj('GET', '/v1/pages/testimonials/pending', undefined, reviewer)).json().testimonials.map((x: any) => x.id)).not.toContain(id);
    const n = await q(`select title, link from notifications where user_id = $1 and event_key = 'testimonial.reviewed'`, [owner.id]);
    expect(n[0]).toMatchObject({ title: 'A testimonial was approved and is on your page', link: '/portal/profile' });
    expect((await q('select status from testimonials where id = $1', [id]))[0].status).toBe('approved');
  });

  it('a reviewer cannot decide a testimonial for their own business', async () => {
    const id = await send('Second testimonial for the own-business check.');
    await q(`insert into business_members(business_id, user_id, role) values ($1, $2, 'assistant') on conflict do nothing`, [biz.id, reviewer.id]);
    const r = await inj('POST', `/v1/pages/testimonials/${id}/review`, { decision: 'approved' }, reviewer);
    expect(r.statusCode).toBe(403); expect(r.json().error).toBe('own_business');
    expect((await inj('GET', '/v1/pages/testimonials/pending', undefined, reviewer)).json().testimonials.find((x: any) => x.id === id).canReview).toBe(false);
  });
});
