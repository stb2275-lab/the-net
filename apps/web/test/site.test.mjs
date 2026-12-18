// Runs against a started website (WEB_URL, default http://localhost:3000) wired to a running THE NET API.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const PUBLIC = ['/', '/about', '/members', '/events', '/spotlight', '/media', '/sponsors', '/community', '/academy', '/exchange', '/impact', '/join', '/login', '/contact'];
const PORTAL = ['/portal', '/portal/profile', '/portal/database', '/portal/rooms', '/portal/scoreboard', '/portal/library', '/portal/interviews', '/portal/events',
  '/portal/sponsors', '/portal/numbers', '/portal/feed', '/portal/crm', '/portal/workflows', '/portal/storefront', '/portal/agents', '/portal/community',
  '/portal/messages', '/portal/brand-kit', '/portal/promotion', '/portal/members', '/portal/members?tab=map', '/portal/referrals', '/portal/network', '/portal/classroom', '/portal/grants',
  '/portal/governance', '/portal/admin', '/portal/events?tab=invites', '/portal/events?tab=host', '/portal/events?tab=hosting', '/portal/agents?tab=runs',
  ...['board', 'committees', 'recognition', 'credentials', 'policy', 'groupbuy', 'ads'].map(t => `/portal/governance?tab=${t}`),
  ...['applications', 'membership', 'courses', 'eic', 'stats', 'ledger', 'agents', 'calls', 'spotlight', 'contact', 'branding', 'chapters', 'controls'].map(t => `/portal/admin?tab=${t}`),
  '/portal/saved', '/portal/notifications', '/portal/settings', '/portal/settings?tab=notifications', '/portal/settings?tab=account',
  '/portal/introductions', '/portal/introductions?tab=ask', '/portal/introductions?tab=mine', '/portal/introductions?tab=make', '/portal/inquiries', '/portal/inquiries?tab=sent',
  '/portal/bids', '/portal/bids?tab=add', '/portal/bids?tab=sources', '/portal/reports', '/portal/publishing', '/portal/whiteboard', '/portal/moderation',
  '/portal/crm?tab=social', '/portal/crm?tab=forms', '/portal/members?tab=chapters',
  ...['meetings', 'quotes', 'jobs', 'discussions', 'resources', 'wanted', 'barter'].map(t => `/portal/network?tab=${t}`)];
const get = (p, h = {}) => fetch(WEB + p, { redirect: 'manual', headers: h });

test('every public page answers 200 with the site header and footer', async () => {
  for (const p of PUBLIC) {
    const r = await get(p); assert.equal(r.status, 200, p);
    const html = await r.text();
    assert.match(html, /Apply for membership/, `${p} header`);
    assert.match(html, /TheNetDFW\.com/, `${p} footer`);
    assert.doesNotMatch(html, /lorem ipsum|placeholder text|sample data/i, `${p} has no filler text`);
  }
});

test('portal pages send signed-out visitors to sign in', async () => {
  for (const p of PORTAL) {
    const r = await get(p); assert.equal(r.status, 307, p);
    assert.match(r.headers.get('location') ?? '', /\/login\?next=/, p);
  }
});

test('unknown pages return 404 and member pages for unknown slugs return 404', async () => {
  assert.equal((await get('/no-such-page')).status, 404);
  assert.equal((await get('/m/no-such-business-here')).status, 404);
});

test('search engines are kept out until indexing is turned on', async () => {
  const r = await get('/robots.txt'); const t = await r.text();
  assert.match(t, /Disallow: \//);
  assert.match((await get('/')).headers.get('x-robots-tag') ?? '', /noindex/);
});

test('security headers are present', async () => {
  const h = (await get('/')).headers;
  assert.equal(h.get('x-content-type-options'), 'nosniff');
  assert.ok(h.get('referrer-policy'));
  assert.ok(h.get('x-frame-options') || /frame-ancestors/.test(h.get('content-security-policy') ?? ''));
});

test('health route reports the API connection', async () => {
  const r = await get('/api/health'); assert.equal(r.status, 200);
  const j = await r.json(); assert.equal(j.api, 'ok');
});

test('join form rejects an incomplete application', async () => {
  const r = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'x@example.org' }) });
  assert.equal(r.status, 400);
});

test('application, sign-in and every portal page work end to end', async () => {
  const email = `site-test-${Date.now()}@example.org`;
  const ind = (await (await fetch((process.env.API_URL ?? 'http://localhost:4000') + '/v1/industries', { headers: { 'x-thenet-association': 'the-net' } })).json()).industries[0].id;
  const r = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password: 'Correct-Horse-Battery-71', name: 'Site Test', business: `Site Test Co ${Date.now()}`, city: 'Dallas', industry: String(ind), services: 'Testing the website', attest: 'yes' }) });
  assert.equal(r.status, 201, await r.clone().text());
  const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
  assert.match(cookie, /^thenet_session=/);
  assert.match(r.headers.get('set-cookie') ?? '', /HttpOnly/i);
  for (const p of PORTAL) {
    const pr = await get(p, { cookie }); assert.equal(pr.status, 200, p);
    const html = await pr.text();
    assert.doesNotMatch(html, /THE NET service is not reachable/, `${p} reached the API`);
  }
  const out = await fetch(WEB + '/api/session', { method: 'DELETE', headers: { cookie } });
  assert.ok(out.status < 400);
  const login = await fetch(WEB + '/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'Correct-Horse-Battery-71' }) });
  assert.equal(login.status, 200, await login.clone().text());
  const bad = await fetch(WEB + '/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'wrong-password-123456' }) });
  assert.ok(bad.status >= 400);
});
