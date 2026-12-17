import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, type TestApp } from './helpers.js';

// The mobile app's web preview sends PATCH, PUT and DELETE cross-origin; the preflight must allow them for a listed origin.
let t: TestApp;
beforeAll(async () => { t = await makeApp(); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('cross-origin preflight', () => {
  it('allows PATCH, PUT and DELETE from a listed origin', async () => {
    const r = await t.app.inject({ method: 'OPTIONS', url: '/v1/health', headers: { origin: t.cfg.PUBLIC_WEB_URL, 'access-control-request-method': 'PATCH' } });
    expect(r.statusCode).toBeLessThan(300);
    const allowed = String(r.headers['access-control-allow-methods'] ?? '');
    for (const m of ['PATCH', 'PUT', 'DELETE']) expect(allowed).toContain(m);
  });
});
