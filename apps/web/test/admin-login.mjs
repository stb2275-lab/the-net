// Signs in the administrator named in the ADMIN_CRED file (email, password, TOTP secret) and returns API headers and a website cookie.
import { createHmac } from 'node:crypto';
import { readFileSync, writeFileSync, openSync, closeSync, unlinkSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const API = process.env.API_URL ?? 'http://localhost:4000';
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secret) {
  let bits = 0, val = 0; const out = [];
  for (const ch of secret.replace(/=+$/, '').toUpperCase()) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', Buffer.from(out)).update(c).digest(); const o = h[h.length - 1] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}

// The sign-in route allows 20 sign-ins per 15 minutes, and the suite has more administrator tests than that.
// So one signed-in, two-step-verified session is shared by all test files through a file in the temp folder,
// and a lock file makes sure only one file signs in at a time.
async function signIn(cred, base) {
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email: cred.email, password: cred.password, client: 'mobile' }) })).json();
  assert.ok(login.token, 'login returned a session');
  const h = { ...base, authorization: `Bearer ${login.token}` };
  const mfa = await fetch(API + '/v1/auth/mfa/verify', { method: 'POST', headers: h, body: JSON.stringify({ code: totp(cred.secret) }) });
  assert.ok(mfa.status < 300, await mfa.clone().text());
  return login.token;
}

export async function adminSession() {
  assert.ok(process.env.ADMIN_CRED, 'ADMIN_CRED must name the administrator credential file');
  const cred = JSON.parse(readFileSync(process.env.ADMIN_CRED, 'utf8'));
  const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
  const key = createHash('sha256').update(API + cred.email).digest('hex').slice(0, 16);
  const file = join(tmpdir(), `thenet-admin-${key}.json`), lock = file + '.lock';
  const pack = token => ({ h: { ...base, authorization: `Bearer ${token}` }, cookie: `thenet_session=${token}` });
  for (let i = 0; i < 300; i++) {
    if (existsSync(file)) {
      const { token } = JSON.parse(readFileSync(file, 'utf8'));
      const me = await fetch(API + '/v1/admin/applications?status=submitted', { headers: pack(token).h });
      if (me.status === 200) return pack(token);
      try { unlinkSync(file); } catch {}
    }
    let fd = null;
    try { if (Date.now() - statSync(lock).mtimeMs > 60000) unlinkSync(lock); } catch {}
    try { fd = openSync(lock, 'wx'); } catch {}
    if (fd !== null) {
      try { const token = await signIn(cred, base); writeFileSync(file, JSON.stringify({ token }), { mode: 0o600 }); return pack(token); }
      finally { closeSync(fd); try { unlinkSync(lock); } catch {} }
    }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('could not get an administrator session');
}
