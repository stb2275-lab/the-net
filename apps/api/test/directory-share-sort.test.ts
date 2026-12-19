// RR-160 (LP-0022): in one industry of the directory, the members who gave the most shares this Central month come first (recorded shares
// plus reposts or quotes of another member's post, as on the Share Scoreboard); members with none follow by name. Needs an industry.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let ind: number;
const n = Math.random().toString(36).slice(2, 7);
// RR-198: paging the directory is for paid members (visitors get the first few only), so these calls are made as member a.
const go = (url: string) => t.app.inject({ method: 'GET', url, headers: a.user.auth });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const share = (from: M, to: M, i: number, at = 'now()') => sys(`insert into shares(association_id, business_id, user_id, featured_business_id, platform, url, created_at)
  select association_id, $1, $2, $3, 'linkedin', $4, ${at} from businesses where id = $1`, [from.business.id, from.user.id, to.business.id, `https://www.linkedin.com/posts/sort-${n}-${i}`]);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  // Names chosen so plain name order is A, B, C; shares should reorder them.
  a = await makeActiveMember(t, admin, `Aa Sort ${n}`); b = await makeActiveMember(t, admin, `Bb Sort ${n}`); c = await makeActiveMember(t, admin, `Cc Sort ${n}`);
  ind = (await sys(`insert into industries(slug, name_en, name_es) values ($1, $2, $2) returning id`, [`share-sort-${n}`, `Share Sort ${n}`])).rows[0].id;
  for (const m of [a, b, c]) await sys(`insert into business_industries(business_id, industry_id) values ($1, $2)`, [m.business.id, ind]);
  await share(c, a, 1); await share(c, b, 2); await share(b, a, 3);
  await share(a, b, 4, `now() - interval '45 days'`); await share(a, c, 5, `now() - interval '45 days'`); await share(a, b, 6, `now() - interval '70 days'`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Directory sorted by shares given', () => {
  it('puts the members who gave the most shares this month first in their industry', async () => {
    const r = await go(`/v1/businesses?industryId=${ind}&sort=shares`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().businesses.map((x: any) => [x.name, x.sharesGiven])).toEqual([[`Cc Sort ${n}`, 2], [`Bb Sort ${n}`, 1], [`Aa Sort ${n}`, 0]]);
    expect(r.json().month).toMatch(/^\d{4}-\d{2}$/);
    expect((await go(`/v1/businesses?industryId=${ind}`)).json().businesses.map((x: any) => x.name)).toEqual([`Aa Sort ${n}`, `Bb Sort ${n}`, `Cc Sort ${n}`]);
  });

  it('counts a repost of another member\'s post, pages with an offset cursor, and needs an industry', async () => {
    const orig = (await sys(`insert into posts(association_id, business_id, author_user_id, kind, body, status, published_at) select association_id, $1, $2, 'text', 'Original post', 'published', now() from businesses where id = $1 returning id`, [b.business.id, b.user.id])).rows[0].id;
    for (const i of [1, 2]) await sys(`insert into posts(association_id, business_id, author_user_id, kind, body, status, published_at, repost_of) select association_id, $1, $2, 'text', $3, 'published', now(), $4 from businesses where id = $1`, [a.business.id, a.user.id, `Repost ${i}`, orig]);
    const p1 = (await go(`/v1/businesses?industryId=${ind}&sort=shares&limit=2`)).json();
    expect(p1.businesses.map((x: any) => [x.name, x.sharesGiven])).toEqual([[`Aa Sort ${n}`, 2], [`Cc Sort ${n}`, 2]]);
    expect(p1.nextCursor).toBe('o:2');
    const p2 = (await go(`/v1/businesses?industryId=${ind}&sort=shares&limit=2&cursor=o:2`)).json();
    expect(p2.businesses.map((x: any) => x.name)).toEqual([`Bb Sort ${n}`]); expect(p2.nextCursor).toBeNull();
    expect((await go(`/v1/businesses?sort=shares`)).statusCode).toBe(400);
    expect((await go(`/v1/businesses?industryId=${ind}&sort=shares&cursor=abc`)).statusCode).toBe(400);
  });
});
