import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, enableMfa, uniq, type TestApp } from './helpers.js';
import { totp } from '../src/security/totp.js';

let t: TestApp;
beforeAll(async () => { t = await makeApp(); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('registration and sign in', () => {
  it('registers, rejects duplicates and weak passwords', async () => {
    const u = await register(t);
    const dup = await t.app.inject({ method: 'POST', url: '/v1/auth/register', payload: { email: u.email, password: 'correct horse battery staple', displayName: 'X' } });
    expect(dup.statusCode).toBe(409);
    const weak = await t.app.inject({ method: 'POST', url: '/v1/auth/register', payload: { email: `${uniq()}@example.org`, password: 'short', displayName: 'X' } });
    expect(weak.statusCode).toBe(400);
  });

  it('queues a verification email instead of sending it', async () => {
    const u = await register(t);
    const m = (await t.db.system(s => s.query(`select status, template_key, body_text from outbound_messages where user_id = $1`, [u.id]))).rows;
    expect(m).toHaveLength(1);
    expect(m[0].template_key).toBe('verify_email');
    expect(m[0].status).toBe('queued');
  });

  it('web sign in sets an httpOnly session cookie and requires the CSRF token on writes', async () => {
    const u = await register(t);
    const r = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'correct horse battery staple', client: 'web' } });
    expect(r.statusCode).toBe(200);
    const sess = r.cookies.find(c => c.name === 'thenet_session')!;
    const csrf = r.cookies.find(c => c.name === 'thenet_csrf')!;
    expect(sess.httpOnly).toBe(true);
    expect(r.json().token).toBeUndefined();
    const cookies = { thenet_session: sess.value, thenet_csrf: csrf.value };
    const noCsrf = await t.app.inject({ method: 'PATCH', url: '/v1/auth/me', cookies, payload: { headline: 'Roofer' } });
    expect(noCsrf.statusCode).toBe(403);
    const ok = await t.app.inject({ method: 'PATCH', url: '/v1/auth/me', cookies, headers: { 'x-csrf-token': csrf.value }, payload: { headline: 'Roofer' } });
    expect(ok.statusCode).toBe(200);
    const badOrigin = await t.app.inject({ method: 'PATCH', url: '/v1/auth/me', cookies, headers: { 'x-csrf-token': csrf.value, origin: 'https://evil.example' }, payload: { headline: 'x' } });
    expect(badOrigin.statusCode).toBe(403);
  });

  it('rejects a wrong password and locks after ten failures', async () => {
    const u = await register(t);
    for (let i = 0; i < 10; i++) {
      const r = await t.app.inject({ method: 'POST', url: '/v1/auth/login', remoteAddress: `10.0.${i}.1`, payload: { email: u.email, password: 'wrong password value' } });
      expect(r.statusCode).toBe(401);
    }
    const r = await t.app.inject({ method: 'POST', url: '/v1/auth/login', remoteAddress: '10.9.9.9', payload: { email: u.email, password: 'correct horse battery staple' } });
    expect(r.json().error).toBe('account_locked');
  });

  it('logout revokes the session', async () => {
    const u = await register(t);
    expect((await t.app.inject({ method: 'GET', url: '/v1/auth/me', headers: u.auth })).statusCode).toBe(200);
    await t.app.inject({ method: 'POST', url: '/v1/auth/logout', headers: u.auth });
    expect((await t.app.inject({ method: 'GET', url: '/v1/auth/me', headers: u.auth })).statusCode).toBe(401);
  });

  it('password reset uses a single-use token and signs out other sessions', async () => {
    const u = await register(t);
    await t.app.inject({ method: 'POST', url: '/v1/auth/password/forgot', payload: { email: u.email } });
    const body = (await t.db.system(s => s.query(`select body_text from outbound_messages where user_id = $1 and template_key = 'reset_password'`, [u.id]))).rows[0].body_text as string;
    const token = body.match(/token=([\w-]+)/)![1]!;
    const r = await t.app.inject({ method: 'POST', url: '/v1/auth/password/reset', payload: { token, password: 'a brand new pass phrase' } });
    expect(r.statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/v1/auth/me', headers: u.auth })).statusCode).toBe(401);
    const again = await t.app.inject({ method: 'POST', url: '/v1/auth/password/reset', payload: { token, password: 'another new pass phrase' } });
    expect(again.statusCode).toBe(400);
    const unknown = await t.app.inject({ method: 'POST', url: '/v1/auth/password/forgot', payload: { email: 'nobody-here@example.org' } });
    expect(unknown.statusCode).toBe(200);
  });
});

describe('multifactor authentication', () => {
  it('enables TOTP, stores the secret encrypted, and verifies on a new session', async () => {
    const u = await register(t);
    const { secret, recoveryCodes } = await enableMfa(t, u);
    const row = (await t.db.system(s => s.query('select totp_secret_enc from user_mfa where user_id = $1', [u.id]))).rows[0];
    expect(row.totp_secret_enc).not.toContain(secret);
    const login = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'correct horse battery staple', client: 'mobile' } });
    expect(login.json().mfaRequired).toBe(true);
    const h = { authorization: `Bearer ${login.json().token}` };
    expect((await t.app.inject({ method: 'POST', url: '/v1/auth/mfa/verify', headers: h, payload: { code: '000000' } })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'POST', url: '/v1/auth/mfa/verify', headers: h, payload: { code: totp(secret) } })).statusCode).toBe(200);
    const login2 = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'correct horse battery staple', client: 'mobile' } });
    const h2 = { authorization: `Bearer ${login2.json().token}` };
    expect((await t.app.inject({ method: 'POST', url: '/v1/auth/mfa/verify', headers: h2, payload: { code: recoveryCodes[0] } })).json().method).toBe('recovery');
    const login3 = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'correct horse battery staple', client: 'mobile' } });
    const h3 = { authorization: `Bearer ${login3.json().token}` };
    expect((await t.app.inject({ method: 'POST', url: '/v1/auth/mfa/verify', headers: h3, payload: { code: recoveryCodes[0] } })).statusCode).toBe(400);
  });
});
