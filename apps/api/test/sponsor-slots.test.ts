// RR-124 (S25-0340, S25-0342, S25-0343): sponsored placements can run on Spotlight, industry community and products pages.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const later = new Date(Date.now() + 20 * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const body = (slot: string, h: string) => ({ sponsorName: 'Slot Sponsor Co', slot, headline: h, body: 'Short note', targetUrl: 'https://example.org/offer', startsOn: today, endsOn: later });

describe('New sponsored slots', () => {
  it('accepts spotlight, communities and products, refuses an unknown slot', async () => {
    for (const s of ['spotlight', 'communities', 'products']) {
      const r = await t.app.inject({ method: 'POST', url: '/v1/governance/ads', headers: admin.auth, payload: body(s, 'Placement ' + s) });
      expect(r.statusCode, r.body).toBe(201);
    }
    const bad = await t.app.inject({ method: 'POST', url: '/v1/governance/ads', headers: admin.auth, payload: body('sidebar', 'Bad slot') });
    expect(bad.statusCode).toBe(400);
  });
  it('an approved products placement is listed publicly for that slot only, and its click counts', async () => {
    const id = (await t.app.inject({ method: 'POST', url: '/v1/governance/ads', headers: admin.auth, payload: body('products', 'Products slot live') })).json().id;
    const before = (await t.app.inject({ method: 'GET', url: '/v1/governance/ads?slot=products' })).json().ads.map((a: { id: string }) => a.id);
    expect(before).not.toContain(id);
    const rv = await t.app.inject({ method: 'POST', url: `/v1/governance/ads/${id}/review`, headers: admin.auth, payload: { decision: 'approved' } });
    expect(rv.statusCode, rv.body).toBe(200);
    const pub = (await t.app.inject({ method: 'GET', url: '/v1/governance/ads?slot=products' })).json();
    expect(pub.label).toBe('Sponsored');
    expect(pub.ads.map((a: { id: string }) => a.id)).toContain(id);
    const other = (await t.app.inject({ method: 'GET', url: '/v1/governance/ads?slot=spotlight' })).json().ads.map((a: { id: string }) => a.id);
    expect(other).not.toContain(id);
    const c = await t.app.inject({ method: 'GET', url: `/v1/governance/ads/${id}/click` });
    expect(c.statusCode).toBe(302);
    expect(c.headers.location).toBe('https://example.org/offer');
    const n = (await t.db.system(q => q.query('select count(*)::int n from ad_clicks where ad_id = $1', [id]))).rows[0].n;
    expect(n).toBe(1);
  });
  it('the database refuses an unknown slot on placements and agreements', async () => {
    await expect(t.db.system(q => q.query(`update ad_placements set slot = 'sidebar' where id = (select id from ad_placements limit 1)`))).rejects.toThrow(/slot_check/);
    const cons = (await t.db.system(q => q.query(`select pg_get_constraintdef(oid) d from pg_constraint where conname = 'sponsor_agreements_slot_check'`))).rows[0].d as string;
    for (const s of ['spotlight', 'communities', 'products']) expect(cons).toContain(s);
  });
});
