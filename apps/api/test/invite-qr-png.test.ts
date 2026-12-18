// RR-120 (C21-0134, for the phone app): the invitation QR code as a PNG, with the same access check as the SVG.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import QRCode from 'qrcode';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User | null, url: string) => t.app.inject({ method: 'GET', url, headers: u ? u.auth : {} });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Png Alpha ${n}`); b = await makeActiveMember(t, admin, `Png Beta ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('invitation QR code as PNG', () => {
  it('gives the business its own link as a PNG QR code and refuses others', async () => {
    const r = await go(a.user, `/v1/onboarding/invite-link.png?businessId=${a.business.id}`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('image/png');
    expect(r.headers['cache-control']).toBe('private, no-store');
    expect(r.rawPayload.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    const url = `${t.app.cfg.PUBLIC_WEB_URL}/join?ref=${encodeURIComponent(a.business.slug)}`;
    const want = await QRCode.toBuffer(url, { type: 'png', width: 800, margin: 2, errorCorrectionLevel: 'M' });
    expect(r.rawPayload.equals(want)).toBe(true);
    expect((await go(b.user, `/v1/onboarding/invite-link.png?businessId=${a.business.id}`)).statusCode).toBe(403);
    expect((await go(null, `/v1/onboarding/invite-link.png?businessId=${a.business.id}`)).statusCode).toBe(401);
    expect((await go(a.user, '/v1/onboarding/invite-link.png?businessId=nope')).statusCode).toBe(400);
  });
});
