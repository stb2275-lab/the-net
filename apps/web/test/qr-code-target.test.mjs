// W-03 (verifier, 16 December 2026): the downloaded QR code pointed at /b/<slug>, which the website does not have, so every scan opened a 404.
// This test downloads the QR code a member gets from the profile, decodes it, and opens the address it holds. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('the profile QR code decodes to the member page and that page opens', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses.find(b => ['active', 'past_due', 'grace'].includes(b.membershipStatus));
  assert.ok(biz, 'the administrator has a business in standing');
  const profile = await (await fetch(WEB + '/portal/profile', { headers: { cookie } })).text();
  assert.ok(profile.includes(`href="/api/pages/${biz.id}/qr"`), 'QR download offered for a business in standing');

  const res = await fetch(WEB + `/api/pages/${biz.id}/qr`, { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const png = PNG.sync.read(Buffer.from(await res.arrayBuffer()));
  const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.ok(code, 'QR code decodes');
  const target = new URL(code.data);
  assert.equal(target.pathname, `/m/${biz.slug}`);
  assert.equal(target.searchParams.get('src'), 'qr');
  // Open the encoded path on the website under test (the encoded host is PUBLIC_WEB_URL of the API).
  const page = await fetch(WEB + target.pathname + target.search);
  assert.equal(page.status, 200, `${target.pathname}${target.search} opens`);
  assert.match(await page.text(), new RegExp(biz.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('the QR download is not offered while the public page is not live', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: { 'x-thenet-association': 'the-net' } })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Pending QR Co ${stamp}`; const email = `pending-qr-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Pending QR Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Pending QR test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: { 'x-thenet-association': 'the-net', 'content-type': 'application/json' }, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  const profile = await (await fetch(WEB + '/portal/profile', { headers: { cookie: `thenet_session=${login.token}` } })).text();
  assert.ok(!profile.includes('Download my QR code'), 'no QR download for an approved unpaid member');
});
