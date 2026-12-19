// RR-174: the public read rule on ad_placements uses the Central day (as the API has since RR-128), not current_date, which is the UTC day.
// Between 00:00 and 06:00 UTC the old rule hid today's Central placements from visitors and showed yesterday's.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('ad read rule on Central days', () => {
  it('names the Central day and not current_date', async () => {
    const q = (await t.db.system(x => x.query(`select qual from pg_policies where tablename = 'ad_placements' and policyname = 'ad_r'`))).rows[0].qual as string;
    expect(q).toMatch(/America\/Chicago/); expect(q).not.toMatch(/CURRENT_DATE/i);
  });
  it('a visitor sees a placement that runs on the Central day only, whatever the UTC day is', async () => {
    const ct = (await t.db.system(x => x.query(`select ((now() at time zone 'America/Chicago')::date)::text d`))).rows[0].d;
    const id = (await t.app.inject({ method: 'POST', url: '/v1/governance/ads', headers: admin.auth, payload: { sponsorName: 'Row Rule Co', slot: 'spotlight', headline: 'Row rule ' + ct, targetUrl: 'https://example.org/rr', startsOn: ct, endsOn: ct } })).json().id;
    expect((await t.app.inject({ method: 'POST', url: `/v1/governance/ads/${id}/review`, headers: admin.auth, payload: { decision: 'approved' } })).statusCode).toBe(200);
    const assoc = (await t.db.system(x => x.query("select id from associations where slug = 'the-net'"))).rows[0].id;
    const seen = await t.db.tx({ associationId: assoc, userId: null as any, mfa: false }, x => x.query('select id from ad_placements where id = $1', [id]));
    expect(seen.rows.map(r => r.id)).toEqual([id]);
  });
});
