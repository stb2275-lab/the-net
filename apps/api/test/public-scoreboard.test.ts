// RR-93: the Share Scoreboard on the public website. Visitors see listed member businesses ranked by shares given this month, with members
// featured and shares received; no post links, reach or ids. Businesses without a current membership are left out.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, makeBusiness, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const pub = () => t.app.inject({ method: 'GET', url: '/v1/spotlight/scoreboard/public' });

describe('Public Share Scoreboard', () => {
  it('ranks listed members by shares given, for visitors, without links, reach or ids', async () => {
    const n = Math.floor(Math.random() * 1e9).toString(36);
    const a = await makeActiveMember(t, admin, `Scoreboard Giver ${n}`); const b = await makeActiveMember(t, admin, `Scoreboard Featured ${n}`);
    const share = (u: User, biz: string, featured: string, i: number) => t.app.inject({ method: 'POST', url: '/v1/spotlight/shares', headers: u.auth,
      payload: { businessId: biz, featuredBusinessId: featured, platform: 'linkedin', url: `https://www.linkedin.com/posts/test-${n}-${i}`, reach: 500 } });
    for (const i of [1, 2]) { const r = await share(a.user, a.business.id, b.business.id, i); expect(r.statusCode, r.body).toBeLessThan(300); }
    // A business that never got a membership is not listed, so its shares do not show.
    const lone = await register(t, 'Unlisted Sharer'); const lb = await makeBusiness(t, lone, `Unlisted Sharer ${n}`);
    await t.db.system(s => s.query(`insert into shares (association_id, business_id, user_id, featured_business_id, platform, url) select association_id, $1, $3, $2, 'x', 'https://x.com/p/1' from businesses where id = $1`, [lb.id, b.business.id, lone.id]));

    const r = await pub();
    expect(r.statusCode).toBe(200);
    const leaders = r.json().leaders as any[];
    const mine = leaders.find(l => l.name === `Scoreboard Giver ${n}`);
    expect(mine).toEqual({ name: `Scoreboard Giver ${n}`, slug: a.business.slug, given: 2, membersFeatured: 1, received: 0 });
    expect(leaders.find(l => l.name === `Unlisted Sharer ${n}`)).toBeUndefined();
    expect(leaders.find(l => l.name === `Scoreboard Featured ${n}`)).toBeUndefined();
    for (const l of leaders) expect(Object.keys(l).sort()).toEqual(['given', 'membersFeatured', 'name', 'received', 'slug']);
    expect(JSON.stringify(r.json())).not.toMatch(/linkedin\.com/);
    // Ranked by shares given, highest first.
    for (let i = 1; i < leaders.length; i++) expect(leaders[i - 1].given).toBeGreaterThanOrEqual(leaders[i].given);
  });
});
