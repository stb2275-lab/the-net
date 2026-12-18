// RR-105 (verifier note on RR-100): the community address name 'public' is reserved for the public communities list, in the database as well
// as in the API, so a direct write cannot take it either.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, industryId, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let cid: string;
const n = Math.random().toString(36).slice(2, 8);
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  const r = await t.app.inject({ method: 'POST', url: '/v1/communities', headers: admin.auth, payload: { name: `Slug Guard ${n}`, industryIds: [await industryId(t, 'construction')] } });
  expect(r.statusCode).toBe(201); cid = r.json().id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Reserved community address name', () => {
  it('the database refuses the slug public on update and insert; other slugs still save', async () => {
    await expect(sys(`update industry_communities set slug = 'public' where id = $1`, [cid])).rejects.toThrow(/industry_communities_slug_not_public/);
    const row = (await sys('select association_id, created_by from industry_communities where id = $1', [cid])).rows[0];
    await expect(sys(`insert into industry_communities(association_id, slug, name, created_by) values ($1, 'public', 'Direct insert', $2)`, [row.association_id, row.created_by])).rejects.toThrow(/industry_communities_slug_not_public/);
    await sys(`update industry_communities set slug = $2 where id = $1`, [cid, `slug-guard-ok-${n}`]);
    expect((await sys('select slug from industry_communities where id = $1', [cid])).rows[0].slug).toBe(`slug-guard-ok-${n}`);
    expect((await t.app.inject({ method: 'PATCH', url: `/v1/communities/${cid}`, headers: admin.auth, payload: { slug: 'public' } })).statusCode).toBe(400);
  });
});
