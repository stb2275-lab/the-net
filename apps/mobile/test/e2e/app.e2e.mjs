// End-to-end run of the mobile app (web build, phone viewport) against a live local THE NET API and database.
// Run: API on :4000 with CORS_ORIGINS including http://localhost:8081, then `node --test test/e2e/app.e2e.mjs` from apps/mobile.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { buildAll, call, PASSWORD } from './fixture.mjs';
import { serve } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, '..', '..', 'dist-web');
const APP = 'http://localhost:8081';
const SHOTS = process.env.SHOTS_DIR ?? null;
let srv, browser, ctx, page, fx;

const shot = async (name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, name + '.png') }); } };
const tid = (id) => page.getByTestId(id);
async function go(path) { await page.goto(APP + path); await page.waitForLoadState('networkidle'); }

before(async () => {
  fx = await buildAll();
  srv = await serve(DIST, 8081);
  browser = await chromium.launch();
  ctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US', ...(SHOTS ? { deviceScaleFactor: 2 } : {}) });
  page = await ctx.newPage();
});
after(async () => { await browser?.close(); srv?.close(); });

test('guest home shows the app-channel Spotlight of the Month, the revenue tally and upcoming events', async () => {
  await go('/');
  await tid('spotlight-feature').first().waitFor();
  const text = await tid('home').innerText();
  assert.match(text, new RegExp(`Alpha Roofing ${fx.tag} keeps Dallas dry`));
  assert.doesNotMatch(text, new RegExp(`Gamma Insurance ${fx.tag} web only story`), 'a spotlight with mobile visibility off must not show on the mobile home page');
  const api = (await call('GET', '/v1/revenue-reports/network')).json.network;
  const shown = await tid('revenue-tally-amount').innerText();
  assert.equal(shown, new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: api.amountCents % 100 ? 2 : 0 }).format(api.amountCents / 100));
  assert.match(text, new RegExp(`Rooftop Mixer ${fx.tag}`));
  for (const label of ['Home', 'Social', 'Discover', 'Messages', 'My Business']) assert.ok(await page.getByRole('tab', { name: label }).count() || await page.getByText(label, { exact: true }).count(), `tab ${label}`);
  await shot('01-home-guest');
});

test('Spotlight page shows the story in full and the Spotlight History', async () => {
  await go('/spotlight');
  await tid('spotlight-feature').first().waitFor();
  assert.match(await tid('spotlight').innerText(), /Spotlight History/);
  await shot('02-spotlight');
});

test('a member signs in with a mobile session', async () => {
  await go('/sign-in');
  await tid('sign-in-email').fill(fx.b.user.email);
  await tid('sign-in-password').fill(PASSWORD);
  await tid('sign-in-submit').click();
  await tid('welcome').waitFor();
  assert.equal(await tid('welcome').innerText(), fx.b.user.name);
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const sessions = (await call('GET', '/v1/auth/sessions', { token })).json.sessions;
  assert.equal(sessions.find(s => s.current).client, 'mobile');
  await shot('03-home-member');
});

test('Discover finds a member, the member page opens, and Message starts a real conversation', async () => {
  await go('/discover');
  await tid('directory-search').fill(`Alpha Roofing ${fx.tag}`);
  const row = tid('directory-row').filter({ hasText: `Alpha Roofing ${fx.tag}` }).first();
  await row.waitFor();
  await shot('04-discover');
  await row.click();
  await tid('member-message').waitFor();
  await shot('05-member');
  await tid('member-message').click();
  await tid('message-body').waitFor();
  const body = `Hello from the app ${fx.tag}`;
  await tid('message-body').fill(body);
  await tid('message-send').click();
  await page.getByText(body).waitFor();
  await shot('06-conversation');
  const convs = (await call('GET', '/v1/messages/conversations', { token: fx.a.user.token })).json.conversations;
  const msgs = (await call('GET', `/v1/messages/conversations/${convs[0].id}/messages`, { token: fx.a.user.token })).json.messages;
  assert.equal(msgs.at(-1).body, body);
});

test('event RSVP from the phone registers the member', async () => {
  await go(`/events/${fx.eventId}`);
  await tid('rsvp').waitFor();
  await tid('policy-accept').click();
  await tid('rsvp').click();
  await tid('rsvp-result').waitFor();
  assert.match(await tid('rsvp-result').innerText(), /registered/i);
  const d = (await call('GET', `/v1/events/${fx.eventId}`, { token: fx.b.user.token })).json;
  assert.equal(d.myRegistration.status, 'confirmed');
  await shot('07-event');
});

test('Member-to-Member Revenue: report from the phone, totals add up as entered', async () => {
  await go('/business/revenue');
  await tid('revenue-search').fill(`Gamma Insurance ${fx.tag}`);
  await tid('revenue-hit').filter({ hasText: `Gamma Insurance ${fx.tag}` }).first().click();
  await tid('revenue-amount').fill('2,500');
  await tid('revenue-submit').click();
  await tid('revenue-result').waitFor();
  assert.match(await tid('revenue-result').innerText(), /saved/);
  const r = (await call('GET', `/v1/revenue-reports?businessId=${fx.b.business.id}`, { token: fx.b.user.token })).json;
  assert.ok(r.reports.some(x => x.amountCents === 250000 && x.fromBusiness.id === fx.c.business.id));
  assert.equal(r.generated.amountCents, r.reports.reduce((n, x) => n + x.amountCents, 0));
  await page.getByText('$2,500').first().waitFor();
  await shot('08-revenue');
});

test('a scanned business card link opens the card and exchanges contact details', async () => {
  await go(`/c/${fx.cardToken}`);
  await tid('card-view').getByText(fx.a.name).first().waitFor();
  await tid('met-at').fill('Rooftop Mixer');
  await tid('exchange').click();
  await tid('exchange-result').waitFor();
  assert.match(await tid('exchange-result').innerText(), /exchanged/i);
  await shot('09-card');
});

test('QR scan screen sends a THE NET link to the right screen and refuses other codes', async () => {
  await go('/business/scan');
  await tid('scan-link').fill('https://example.com/c/abc');
  await tid('scan-open').click();
  await tid('scan-error').waitFor();
  await tid('scan-link').fill(`https://thenetdfw.com/m/${fx.a.business.slug}`);
  await tid('scan-open').click();
  await tid('member').waitFor();
  assert.match(await tid('member').innerText(), new RegExp(fx.a.name));
});

test('Create Post keeps an offline draft on the phone, then publishes to the shared feed', async () => {
  await go('/compose');
  const text = `Looking for a commercial electrician referral ${fx.tag}`;
  await tid('compose-body').fill(text);
  await page.waitForTimeout(900);
  const local = await page.evaluate(() => localStorage.getItem('thenet.drafts'));
  assert.ok(local && local.includes(text), 'draft is kept on the device while typing');
  await shot('10-compose');
  await tid('compose-publish').click();
  await tid('compose-result').waitFor();
  const feed = (await call('GET', '/v1/social/feed?limit=20', { token: fx.a.user.token })).json.posts;
  assert.ok(feed.some(p => p.body === text), 'the post appears in the feed the website reads');
  const after = await page.evaluate(() => localStorage.getItem('thenet.drafts'));
  assert.ok(!after || !after.includes(text), 'the device draft is cleared once published');
});

test('a draft saved on the server opens in the app to continue editing', async () => {
  const draft = (await call('POST', '/v1/social/posts', { token: fx.b.user.token, body: { kind: 'text', body: `Website draft ${fx.tag}`, businessId: fx.b.business.id, action: 'draft' } })).json;
  assert.ok(draft.id);
  await go('/business/drafts');
  await tid('server-draft').first().waitFor();
  await page.getByText(`Website draft ${fx.tag}`).click();
  await page.waitForFunction((t) => document.querySelector('[data-testid="compose-body"]')?.value === t, `Website draft ${fx.tag}`);
});

test('Social feed lists posts and a like is saved', async () => {
  const text = `Looking for a commercial electrician referral ${fx.tag}`;
  await go('/feed');
  const card = tid('post-card').filter({ hasText: text }).first();
  await card.waitFor();
  await card.getByRole('button', { name: /^Like/ }).click();
  await card.getByRole('button', { name: /^Liked/ }).waitFor();
  const post = (await call('GET', '/v1/social/feed?limit=20', { token: fx.b.user.token })).json.posts.find(p => p.body === text);
  assert.equal(post.myReaction, 'like');
  await shot('11-social');
});

test('My Business menu and Spanish language', async () => {
  await go('/business');
  await tid('menu-revenue').waitFor();
  await shot('12-my-business');
  await go('/business/settings');
  await tid('lang-es').click();
  await page.getByText('Idioma').waitFor();
  await go('/');
  await page.getByText('Negocio Destacado del Mes').first().waitFor();
  await page.getByText('Ingresos entre Miembros').first().waitFor();
  await shot('13-home-spanish');
  await go('/business/settings');
  await tid('lang-en').click();
});

test('account deletion: sole-owner warning, request with confirmation, stored with client mobile, then cancelled', async () => {
  await go('/business/settings');
  await tid('deletion-sole-owner').waitFor();
  assert.match(await tid('deletion-sole-owner').innerText(), new RegExp(fx.b.name));
  await tid('delete-account').click();
  await tid('delete-reason').fill('Testing the request from the app');
  await tid('delete-confirm').click();
  await tid('deletion-open').waitFor();
  assert.match(await tid('settings-result').innerText(), /deletion request was received/);
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const r = (await call('GET', '/v1/auth/me/deletion-request', { token })).json.request;
  assert.equal(r.status, 'requested');
  assert.equal(r.client, 'mobile');
  assert.equal((await call('GET', '/v1/auth/me', { token: fx.b.user.token })).status, 401, 'other sessions are signed out');
  await shot('14-deletion');
  await tid('delete-cancel').click();
  await tid('delete-account').waitFor();
  assert.equal((await call('GET', '/v1/auth/me/deletion-request', { token })).json.request.status, 'cancelled');
});

test('every route a menu links to renders a built screen, never not found', async () => {
  for (const p of ['/', '/feed', '/discover', '/messages', '/business', '/events', '/spotlight', '/business/revenue', '/business/referrals', '/business/card', '/business/scan',
    '/business/notifications', '/business/settings', '/business/drafts', '/business/events', '/compose', `/m/${fx.a.business.slug}`, `/events/${fx.eventId}`, `/c/${fx.cardToken}`]) {
    await go(p);
    assert.equal(await tid('not-found').count(), 0, `${p} rendered not found`);
  }
  await go('/no-such-screen');
  await tid('not-found').waitFor();
});
