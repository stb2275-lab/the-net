import { createHmac, randomBytes } from 'node:crypto';
// RFC 6238 TOTP with SHA-1, 6 digits, 30 second steps, which every common authenticator app supports.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf: Buffer) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string) {
  const clean = s.replace(/=+$/, '').toUpperCase().replace(/\s/g, '');
  let bits = 0, val = 0; const out: number[] = [];
  for (const ch of clean) { const i = B32.indexOf(ch); if (i < 0) throw new Error('bad base32'); val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export const newTotpSecret = () => base32Encode(randomBytes(20));
export function hotp(secret: Buffer, counter: number, digits = 6) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', secret).update(c).digest();
  const o = h[h.length - 1]! & 15;
  const code = ((h[o]! & 127) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(code % 10 ** digits).padStart(digits, '0');
}
export function totp(secretB32: string, at = Date.now(), step = 30, digits = 6) {
  return hotp(base32Decode(secretB32), Math.floor(at / 1000 / step), digits);
}
/** Accepts the current step and one step either side for clock drift. */
export function verifyTotp(secretB32: string, code: string, at = Date.now()) {
  if (!/^\d{6}$/.test(code)) return false;
  return [-1, 0, 1].some(w => totp(secretB32, at + w * 30000) === code);
}
export const otpauthUri = (secret: string, account: string) =>
  `otpauth://totp/${encodeURIComponent('THE NET:' + account)}?secret=${secret}&issuer=${encodeURIComponent('THE NET')}&algorithm=SHA1&digits=6&period=30`;
