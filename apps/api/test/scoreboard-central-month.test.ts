// RR-96 (verifier note on RR-93): Share Scoreboard months follow Central time. A share made at 10 PM Central on October 31 counts in October,
// not November, on the public and the portal scoreboard, and the default month is the current Central month.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Scoreboard months in Central time', () => {
  it('counts a share by its Central date and defaults to the current Central month', async () => {
    const n = Math.floor(Math.random() * 1e9).toString(36);
    const a = await makeActiveMember(t, admin, `Central Giver ${n}`); const b = await makeActiveMember(t, admin, `Central Featured ${n}`);
    // Central is UTC-5 until 2 AM on November 1, 2026: 03:00 and 04:30 UTC on November 1 are 10 PM and 11:30 PM on October 31 in Central; 06:00 UTC is 1 AM on November 1.
    await t.db.system(s => s.query(`insert into shares (association_id, business_id, user_id, featured_business_id, platform, url, created_at)
      select association_id, $1, $3, $2, 'x', 'https://x.com/p/' || $4 || '-' || g, ts from businesses, (values (1, '2026-11-01 03:00Z'::timestamptz), (2, '2026-11-01 06:00Z'), (3, '2026-11-01 04:30Z')) v(g, ts) where id = $1`,
      [a.business.id, b.business.id, a.user.id, n]));
    const pub = async (m: string) => ((await t.app.inject({ method: 'GET', url: `/v1/spotlight/scoreboard/public?month=${m}` })).json().leaders as any[]).find(l => l.name === `Central Giver ${n}`)?.given ?? 0;
    expect(await pub('2026-10-01')).toBe(2);
    expect(await pub('2026-11-01')).toBe(1);
    const portal = async (m: string) => (await t.app.inject({ method: 'GET', url: `/v1/spotlight/scoreboard?month=${m}&businessId=${a.business.id}`, headers: a.user.auth })).json();
    expect((await portal('2026-10-01')).mine).toMatchObject({ given: 2 });
    expect((await portal('2026-11-01')).mine).toMatchObject({ given: 1 });
    expect((await portal('2026-11-01')).leaders.find((l: any) => l.name === `Central Giver ${n}`)).toMatchObject({ given: 1 });
    const central = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' }).format(new Date()) + '-01';
    const dbCentral = (await t.db.system(s => s.query(`select to_char(date_trunc('month', now() at time zone 'America/Chicago'), 'YYYY-MM-DD') m`))).rows[0].m;
    expect(central).toBe(dbCentral);
    expect((await t.app.inject({ method: 'GET', url: '/v1/spotlight/scoreboard/public' })).json().month).toBe(central);
    expect((await t.app.inject({ method: 'GET', url: '/v1/spotlight/scoreboard', headers: a.user.auth })).json().month).toBe(central);
  });
});
