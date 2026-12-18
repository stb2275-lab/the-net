// RR-101 (verifier note, 18 December 2026): with many upcoming events, the portal calendar and the member's own list lost events past a
// cap of 100. The events list now accepts up to 500 rows for a date span, and the member's registrations can be read up to a given time.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const get = (url: string) => t.app.inject({ method: 'GET', url, headers: admin.auth });

describe('Events list span', () => {
  it('accepts up to 500 rows and refuses more', async () => {
    const from = new Date().toISOString(); const to = new Date(Date.now() + 400 * 864e5).toISOString();
    const r = await get(`/v1/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&limit=500`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().events.length).toBeLessThanOrEqual(500);
    expect((await get('/v1/events?limit=501')).statusCode).toBe(400);
  });
  it('mine=true with to= returns only registrations starting by that time', async () => {
    const to = new Date(Date.now() + 30 * 864e5).toISOString();
    const r = await get(`/v1/events?mine=true&limit=500&to=${encodeURIComponent(to)}`);
    expect(r.statusCode).toBe(200);
    for (const e of r.json().events) expect(Date.parse(e.startsAt)).toBeLessThanOrEqual(Date.parse(to));
  });
});
