// RR-177 (found in the RR-176 web run, 19 December 2026): a POST with content-type application/json and no body answered 500
// "Something went wrong on our side". Requests Fastify cannot read now answer with their own 4xx status.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Requests the API cannot read', () => {
  it('an empty JSON body is a 400, not a server error', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/v1/events/00000000-0000-4000-8000-000000000000/publish', headers: { ...admin.auth, 'content-type': 'application/json' } });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toMatchObject({ error: 'bad_request' });
  });
  it('a body that is not JSON is a 400', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/v1/events/00000000-0000-4000-8000-000000000000/publish', headers: { ...admin.auth, 'content-type': 'application/json' }, payload: '{not json' });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toMatchObject({ error: 'bad_request' });
  });
  it('an unsupported content type is a 415', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/v1/events/00000000-0000-4000-8000-000000000000/publish', headers: { ...admin.auth, 'content-type': 'application/x-thing' }, payload: 'x' });
    expect(r.statusCode).toBe(415);
  });
});
