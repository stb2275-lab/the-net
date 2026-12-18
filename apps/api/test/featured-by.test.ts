// RR-161 (LP-0028): Featured by on a member page lists the people of other listed member businesses who posted about it (a recorded share
// featuring it, or a repost or quote of its published post): first name and business, newest first, each person once, 8 at most with the
// total. The business's own people and unlisted businesses are left out. Unlisted pages give 404.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; const others: M[] = [];
const n = Math.random().toString(36).slice(2, 7);
const go = (url: string) => t.app.inject({ method: 'GET', url, headers: { 'x-thenet-association': 'the-net' } });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const share = (from: M, i: number, mins: number) => sys(`insert into shares(association_id, business_id, user_id, featured_business_id, platform, url, created_at)
  select association_id, $1, $2, $3, 'facebook', $4, now() - make_interval(mins => $5) from businesses where id = $1`, [from.business.id, from.user.id, host.business.id, `https://www.facebook.com/fb-${n}-${i}`, mins]);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeActiveMember(t, admin, `Fb Host ${n}`);
  for (let i = 0; i < 10; i++) others.push(await makeActiveMember(t, admin, `Fb Giver${i} ${n}`));
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Featured by', () => {
  it('lists each person once, newest first, with first name and business, 8 at most plus the total', async () => {
    expect((await go(`/v1/businesses/${host.business.id}/featured-by`)).json()).toEqual({ total: 0, people: [] });
    for (let i = 0; i < 9; i++) await share(others[i]!, i, 100 - i);
    await share(others[0]!, 99, 1); // a second, newer share by the first giver: listed once, now newest
    const orig = (await sys(`insert into posts(association_id, business_id, author_user_id, kind, body, status, published_at) select association_id, $1, $2, 'text', 'Host post', 'published', now() - interval '3 hours' from businesses where id = $1 returning id`, [host.business.id, host.user.id])).rows[0].id;
    await sys(`insert into posts(association_id, business_id, author_user_id, kind, body, status, published_at, quote_of) select association_id, $1, $2, 'text', 'Quote', 'published', now(), $3 from businesses where id = $1`, [others[9]!.business.id, others[9]!.user.id, orig]);
    const r = await go(`/v1/businesses/${host.business.id}/featured-by`);
    expect(r.statusCode, r.body).toBe(200);
    const j = r.json();
    expect(j.total).toBe(10);
    expect(j.people).toHaveLength(8);
    expect(j.people[0]).toEqual({ firstName: 'Fb', business: { name: `Fb Giver9 ${n}`, slug: others[9]!.business.slug ?? expect.any(String) } });
    expect(j.people.slice(1, 3).map((x: any) => x.business.name)).toEqual([`Fb Giver0 ${n}`, `Fb Giver8 ${n}`]);
    expect(JSON.stringify(j)).not.toMatch(/facebook\.com|user|email|id"/i);
  });

  it('leaves out unlisted businesses and answers 404 for an unlisted page', async () => {
    await sys(`update memberships set status = 'canceled' where business_id = $1`, [others[9]!.business.id]);
    const j = (await go(`/v1/businesses/${host.business.id}/featured-by`)).json();
    expect(j.total).toBe(9);
    expect(j.people.map((x: any) => x.business.name)).not.toContain(`Fb Giver9 ${n}`);
    expect((await go(`/v1/businesses/${others[9]!.business.id}/featured-by`)).statusCode).toBe(404);
    expect((await go(`/v1/businesses/00000000-0000-4000-8000-000000000000/featured-by`)).statusCode).toBe(404);
  });
});
