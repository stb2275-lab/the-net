// RR-128 (verifier note on RR-124): sponsored placements start and end on Central days, not UTC days, and a click or a seen placement is
// recorded on the Central day.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeApp, makeAdmin, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let ct: string;
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const shift = (k: number) => { const d = new Date(ct + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const make = async (h: string, on: string) => {
  const id = (await t.app.inject({ method: 'POST', url: '/v1/governance/ads', headers: admin.auth, payload: { sponsorName: 'Central Day Co', slot: 'communities', headline: h, targetUrl: 'https://example.org/ct', startsOn: on, endsOn: on } })).json().id as string;
  expect((await t.app.inject({ method: 'POST', url: `/v1/governance/ads/${id}/review`, headers: admin.auth, payload: { decision: 'approved' } })).statusCode).toBe(200);
  return id;
};
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); ct = (await sys(`select ((now() at time zone 'America/Chicago')::date)::text d`)).rows[0].d; });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Placement days on Central time', () => {
  it('runs a one-day placement on the Central day only', async () => {
    const today = await make('Central today ' + ct, ct); const yday = await make('Central yesterday ' + ct, shift(-1)); const tmrw = await make('Central tomorrow ' + ct, shift(1));
    const ids = (await t.app.inject({ method: 'GET', url: '/v1/governance/ads?slot=communities' })).json().ads.map((a: { id: string }) => a.id);
    expect(ids).toContain(today); expect(ids).not.toContain(yday); expect(ids).not.toContain(tmrw);
    expect((await t.app.inject({ method: 'GET', url: `/v1/governance/ads/${today}/click`, headers: { 'user-agent': 'Mozilla/5.0 CT' } })).statusCode).toBe(302);
    expect((await sys('select day::text d from ad_clicks where ad_id = $1', [today])).rows.map(r => r.d)).toEqual([ct]);
    await t.app.inject({ method: 'POST', url: '/v1/governance/ads/impressions', headers: { 'user-agent': 'Mozilla/5.0 CT' }, payload: { adIds: [today, tmrw] } });
    expect((await sys('select ad_id, day::text d from ad_impressions where ad_id = any($1::uuid[])', [[today, tmrw]])).rows).toEqual([{ ad_id: today, d: ct }]);
    // The UTC and Central days differ only from 6 PM to midnight Central, so the routes are also checked for the server-day form.
    const src = readFileSync(new URL('../src/routes/v1/governance.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/current_date between starts_on and ends_on/);
    expect(src).not.toMatch(/insert into ad_clicks\(ad_id, visitor_hash\)/);
    for (const id of [today, yday, tmrw]) await t.app.inject({ method: 'POST', url: `/v1/governance/ads/${id}/review`, headers: admin.auth, payload: { decision: 'ended' } });
  });
});
