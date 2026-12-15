// Legal information voice agent: the admin area shows the call log and transcripts and runs test calls.
// Needs an administrator account with two-step sign-in in the database the API uses. ADMIN_CRED names a JSON file with email, password and secret.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secret) {
  let bits = 0, val = 0; const out = [];
  for (const ch of secret.replace(/=+$/, '').toUpperCase()) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', Buffer.from(out)).update(c).digest(); const o = h[h.length - 1] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}

test('the admin Calls tab runs a test call, declines legal advice and keeps the transcript', async () => {
  assert.ok(process.env.ADMIN_CRED, 'ADMIN_CRED must name the administrator credential file');
  const cred = JSON.parse(readFileSync(process.env.ADMIN_CRED, 'utf8'));
  const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email: cred.email, password: cred.password, client: 'mobile' }) })).json();
  assert.ok(login.token, 'login returned a session');
  const h = { ...base, authorization: `Bearer ${login.token}` };
  const mfa = await fetch(API + '/v1/auth/mfa/verify', { method: 'POST', headers: h, body: JSON.stringify({ code: totp(cred.secret) }) });
  assert.ok(mfa.status < 300, await mfa.clone().text());
  const cookie = `thenet_session=${login.token}`;

  const page = await (await fetch(WEB + '/portal/admin?tab=calls', { headers: { cookie } })).text();
  assert.match(page, /Phone answering/);
  assert.match(page, /Start test call/);
  assert.match(page, /Call log/);
  assert.match(page, /never gives legal advice/);

  const c = await (await fetch(API + '/v1/voice/test-calls', { method: 'POST', headers: h, body: JSON.stringify({ caller: 'Website test' }) })).json();
  const id = c.call.id;
  await fetch(API + `/v1/voice/calls/${id}/turns`, { method: 'POST', headers: h, body: JSON.stringify({ text: 'Should I sign this lease?' }) });
  await fetch(API + `/v1/voice/calls/${id}/end`, { method: 'POST', headers: h, body: '{}' });
  const view = await (await fetch(WEB + `/portal/admin?tab=calls&call=${id}`, { headers: { cookie } })).text();
  assert.match(view, /Should I sign this lease\?/);
  assert.match(view, /Legal advice request declined/);
  assert.match(view, /licensed attorney/);
  assert.match(view, /Advice declined, attorney referral offered/);
});
