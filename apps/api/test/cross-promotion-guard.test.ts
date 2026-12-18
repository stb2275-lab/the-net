// RR-146 (verifier note on RR-139): at the database, the partner can change only the answer of a cross-promotion request: not the link,
// campaign details or sender; only from requested to accepted or declined, once; and only as the signed-in user. The answer route still works.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let own: M; let p1: M; let p2: M; let assoc: string; let x1: string; let x2: string;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const as = (u: User, q: string, p: unknown[] = []) => t.db.tx({ userId: u.id, mfa: false, associationId: assoc }, x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  own = await makeActiveMember(t, admin, `Xg Owner ${n}`); p1 = await makeActiveMember(t, admin, `Xg One ${n}`); p2 = await makeActiveMember(t, admin, `Xg Two ${n}`);
  assoc = (await sys('select association_id x from businesses where id = $1', [own.business.id])).rows[0].x;
  const c = await go(own.user, 'POST', `/v1/crm/${own.business.id}/campaigns`, { name: 'Fall Gutter Check', channel: 'instagram', destinationUrl: 'https://own.example.com/fall', startsOn: '2027-09-01', endsOn: '2027-09-30' });
  expect(c.statusCode).toBe(201);
  const r = await go(own.user, 'POST', '/v1/cross-promotions/send', { businessId: own.business.id, campaignId: c.json().id, goal: 'Gutters cleaned before the leaves fall.', partnerIds: [p1.business.id, p2.business.id] });
  expect(r.statusCode, r.body).toBe(200);
  const ids = (await sys('select id, to_business_id b from cross_promotions where from_business_id = $1', [own.business.id])).rows;
  x1 = ids.find(r => r.b === p1.business.id).id; x2 = ids.find(r => r.b === p2.business.id).id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Cross-promotion answer guard', () => {
  it('refuses a partner changing the link, campaign details or sender, or answering in someone else\'s name', async () => {
    await expect(as(p1.user, `update cross_promotions set link = 'https://evil.example.com/x' where id = $1`, [x1])).rejects.toThrow(/only the answer can change/);
    await expect(as(p1.user, `update cross_promotions set campaign_name = 'Changed', status = 'accepted', answered_by = app.uid(), answered_at = now() where id = $1`, [x1])).rejects.toThrow(/only the answer can change/);
    await expect(as(p1.user, `update cross_promotions set status = 'accepted', answered_by = $2, answered_at = now() where id = $1`, [x1, own.user.id])).rejects.toThrow(/signed-in user/);
    await expect(as(p1.user, `update cross_promotions set status = 'requested', answered_by = app.uid(), answered_at = now() where id = $1`, [x1])).rejects.toThrow(/already answered/);
    expect((await sys('select link, status from cross_promotions where id = $1', [x1])).rows[0]).toEqual({ link: expect.stringMatching(/^https:\/\/own\.example\.com\/fall/), status: 'requested' });
  });

  it('the answer route still accepts and declines once; a second answer is refused at the database', async () => {
    expect((await go(p1.user, 'POST', `/v1/cross-promotions/${x1}/answer`, { accept: true })).statusCode).toBeLessThan(300);
    expect((await go(p2.user, 'POST', `/v1/cross-promotions/${x2}/answer`, { accept: false })).statusCode).toBeLessThan(300);
    expect((await sys('select status from cross_promotions where id = any($1::uuid[]) order by status', [[x1, x2]])).rows.map(r => r.status)).toEqual(['accepted', 'declined']);
    await expect(as(p1.user, `update cross_promotions set status = 'declined', answered_by = app.uid(), answered_at = now() where id = $1`, [x1])).rejects.toThrow(/already answered/);
  });
});
