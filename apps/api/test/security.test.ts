import { describe, it, expect } from 'vitest';
import { hotp, totp, base32Encode, verifyTotp } from '../src/security/totp.js';
import { FieldCrypto } from '../src/security/fieldcrypto.js';
import { passwordProblem, hashPassword, verifyPassword } from '../src/security/password.js';

describe('TOTP (RFC 6238 Appendix B vectors, SHA-1)', () => {
  const key = Buffer.from('12345678901234567890');
  const cases: [number, string][] = [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']];
  for (const [t, code] of cases) it(`T=${t}`, () => expect(hotp(key, Math.floor(t / 30), 8)).toBe(code));
  it('accepts one step of drift and rejects two', () => {
    const s = base32Encode(key); const now = 1_700_000_000_000;
    expect(verifyTotp(s, totp(s, now - 30000), now)).toBe(true);
    expect(verifyTotp(s, totp(s, now - 90000), now)).toBe(false);
    expect(verifyTotp(s, 'abcdef', now)).toBe(false);
  });
});

describe('field encryption', () => {
  const fc = new FieldCrypto('11'.repeat(32));
  it('round trips and binds additional data', () => {
    const c = fc.encrypt('secret value', 'mfa:1');
    expect(c).not.toContain('secret');
    expect(fc.decrypt(c, 'mfa:1')).toBe('secret value');
    expect(() => fc.decrypt(c, 'mfa:2')).toThrow();
  });
  it('detects tampering', () => {
    const c = fc.encrypt('abc'); const parts = c.split('.'); parts[3] = Buffer.from('xyz').toString('base64url');
    expect(() => fc.decrypt(parts.join('.'))).toThrow();
  });
});

describe('passwords', () => {
  it('enforces length and email checks', () => {
    expect(passwordProblem('short', 'a@b.c')).toBe('password_too_short');
    expect(passwordProblem('janedoe-is-great', 'janedoe@x.com')).toBe('password_contains_email');
    expect(passwordProblem('a long enough phrase', 'jo@x.com')).toBeNull();
  });
  it('hashes with argon2id', async () => {
    const h = await hashPassword('a long enough phrase');
    expect(h.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(h, 'a long enough phrase')).toBe(true);
    expect(await verifyPassword(h, 'wrong phrase here')).toBe(false);
  });
});
