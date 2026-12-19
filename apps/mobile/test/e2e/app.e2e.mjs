// End-to-end run of the mobile app (web build, phone viewport) against a live local THE NET API and database.
// Run: API on :4000 with CORS_ORIGINS including http://localhost:8081, then `node --test test/e2e/app.e2e.mjs` from apps/mobile.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { API, buildAll, call, PASSWORD, setVerifiedPhone } from './fixture.mjs';
import { serve } from './serve.mjs';
import { period, onDay, centralDay, centralMidnight, addDays } from '../../src/lib/calendar.ts';

const here = dirname(fileURLToPath(import.meta.url));
// Website RR-184: THE NET's events office (the fixture admin) makes an event THE NET's own, the only kind with sign-up, tickets and check-in.
// A member event is saved without seats, so a seat limit the test needs is set afterwards as THE NET's events office would.
async function asNet(id, capacity) {
  const r = await call('POST', `/v1/events/${id}/network`, { token: fx.admin.token, body: { networkEvent: true } }); if (r.status >= 300) throw new Error(`network ${r.status} ${JSON.stringify(r.json)}`);
  if (capacity) execFileSync('psql', [process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev', '-qtAX', '-c', `update events set capacity = ${Number(capacity)} where id = '${id}'`]);
}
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

test('canceled events stay off the home strip and are labeled Canceled in the events list and on the event page', async () => {
  const ev = (await call('GET', `/v1/events?limit=12&from=${encodeURIComponent(new Date().toISOString())}`)).json.events;
  assert.ok(ev.some(e => e.id === fx.canceledId && e.status === 'canceled'), 'the API lists the canceled event');
  await go('/');
  await tid('event-card').first().waitFor();
  const home = await tid('home').innerText();
  assert.doesNotMatch(home, new RegExp(`Canceled Breakfast ${fx.tag}`));
  assert.match(home, new RegExp(`Rooftop Mixer ${fx.tag}`));
  await go('/events');
  const card = tid('event-card').filter({ hasText: `Canceled Breakfast ${fx.tag}` }).first();
  await card.waitFor();
  assert.equal(await card.getByTestId('event-canceled').innerText(), 'CANCELED');
  assert.equal(await tid('event-card').filter({ hasText: `Rooftop Mixer ${fx.tag}` }).getByTestId('event-canceled').count(), 0);
  await card.click();
  await tid('event-canceled-notice').waitFor();
  assert.match(await tid('event-canceled-notice').innerText(), /This event was canceled\. The venue closed for repairs\./);
  assert.equal(await tid('rsvp').count(), 0, 'no RSVP on a canceled event');
  await shot('24-canceled-event');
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
  // The receiving business sees the message in one of its conversations (the send can land a moment after the screen shows it).
  let last;
  for (let i = 0; i < 20 && last !== body; i++) {
    const convs = (await call('GET', '/v1/messages/conversations', { token: fx.a.user.token })).json.conversations;
    for (const c of convs) {
      const msgs = (await call('GET', `/v1/messages/conversations/${c.id}/messages`, { token: fx.a.user.token })).json.messages;
      if (msgs.some(m => m.body === body)) { last = body; break; }
    }
    if (last !== body) await page.waitForTimeout(250);
  }
  assert.equal(last, body);
});

test('event RSVP from the phone registers the member', async () => {
  await go(`/events/${fx.eventId}`);
  await tid('rsvp').waitFor();
  await tid('rsvp').waitFor(); if (await tid('policy-accept').count()) await tid('policy-accept').click();
  await tid('rsvp').click();
  await tid('rsvp-result').waitFor();
  assert.equal((await tid('rsvp-result').innerText()).trim(), 'You are registered. On the day, give your name at the door and the host checks you in.');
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
  // Wait for the member's name itself: the screen shows before its data loads.
  await tid('member').filter({ hasText: fx.a.name }).waitFor();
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

test('CRM: contacts load a page at a time, a contact opens, a note and a task are logged, a new contact is added', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const biz = fx.b.business.id;
  await go('/business');
  await tid('menu-crm').click();
  await tid('crm-contact').first().waitFor();
  assert.equal(await tid('crm-contact').count(), 25, 'first page holds 25 contacts');
  await tid('crm-pipeline').waitFor();
  await tid('crm-more').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="crm-contact"]').length > 25);
  const total = (await call('GET', `/v1/crm/${biz}/contacts?limit=200`, { token })).json.contacts.length;
  assert.equal(await tid('crm-contact').count(), Math.min(total, 50));
  await shot('15-crm');
  await tid('crm-search').fill(`Contact01 Lead ${fx.tag}`);
  const row = tid('crm-contact').filter({ hasText: `Contact01 Lead ${fx.tag}` }).first();
  await row.waitFor();
  await row.click();
  await tid('contact').waitFor();
  await tid('contact-call').waitFor();
  await tid('contact-mail').waitFor();
  await tid('kind-call').click();
  await tid('activity-body').fill(`Called about the spring order ${fx.tag}`);
  await tid('activity-save').click();
  await tid('contact-activity').filter({ hasText: `Called about the spring order ${fx.tag}` }).waitFor();
  // Every activity kind the website offers is offered here, and an event activity (also written by check-ins, website RR-159) is labeled Event.
  for (const k of ['note', 'call', 'meeting', 'email', 'sms', 'social', 'event', 'quote', 'reply']) await tid('kind-' + k).waitFor();
  await tid('kind-event').click();
  await tid('activity-body').fill(`Attended Rooftop Mixer ${fx.tag}`);
  await tid('activity-save').click();
  await tid('contact-activity').filter({ hasText: `Attended Rooftop Mixer ${fx.tag}` }).first().waitFor();
  assert.match(await tid('contact-activity').filter({ hasText: `Attended Rooftop Mixer ${fx.tag}` }).first().innerText(), /Event · /);
  await tid('task-title').fill(`Send the quote ${fx.tag}`);
  await tid('task-due').fill('2027-01-15');
  await tid('task-save').click();
  await tid('contact-task').filter({ hasText: `Send the quote ${fx.tag}` }).waitFor();
  let d = (await call('GET', `/v1/crm/${biz}/contacts/${fx.contactIds[0]}`, { token })).json;
  assert.equal(d.timeline.find(x => x.body === `Called about the spring order ${fx.tag}`)?.kind, 'call');
  const task = d.tasks.find(x => x.title === `Send the quote ${fx.tag}`);
  assert.equal(task.status, 'open');
  assert.equal(new Date(task.dueAt).toISOString().slice(0, 10), '2027-01-15');
  await tid('contact-task').filter({ hasText: `Send the quote ${fx.tag}` }).getByText('Mark done').click();
  await tid('contact-task').filter({ hasText: `Send the quote ${fx.tag}` }).getByText('Reopen').waitFor();
  d = (await call('GET', `/v1/crm/${biz}/contacts/${fx.contactIds[0]}`, { token })).json;
  assert.equal(d.tasks.find(x => x.title === `Send the quote ${fx.tag}`).status, 'done');
  await shot('16-contact');
  await go('/business/crm');
  await tid('crm-add-open').click();
  await tid('contact-first').fill('Delta');
  await tid('contact-last').fill(`Prospect ${fx.tag}`);
  await tid('contact-email').fill(`delta-${fx.tag}@example.org`);
  await tid('contact-save').click();
  await tid('contact').waitFor();
  assert.match(await tid('contact').innerText(), new RegExp(`Delta Prospect ${fx.tag}`));
  const found = (await call('GET', `/v1/crm/${biz}/contacts?q=${encodeURIComponent('delta-' + fx.tag)}`, { token })).json.contacts;
  assert.equal(found.length, 1);
  assert.equal(found[0].source, 'manual');
  await go('/business/crm');
  await tid('crm-add-open').click();
  await tid('contact-first').fill('Delta');
  await tid('contact-email').fill(`delta-${fx.tag}@example.org`);
  await tid('contact-save').click();
  await tid('contact-dups').waitFor();
  await tid('contact-dup').first().waitFor();
  assert.equal((await call('GET', `/v1/crm/${biz}/contacts?q=${encodeURIComponent('delta-' + fx.tag)}`, { token })).json.contacts.length, 1, 'a duplicate is not saved without asking');
});

test('Storefront: a new listing is saved as a draft, published, and taken down', async () => {
  const name = `Roof inspection ${fx.tag}`;
  await go('/business/store');
  await tid('store-new-open').click();
  await tid('lkind-service').click();
  await tid('listing-name').fill(name);
  await tid('listing-desc').fill('A full inspection with photos and a written report.');
  await tid('listing-price').fill('150');
  await tid('lact-request_information').click();
  await tid('listing-save').click();
  const card = tid('store-listing').filter({ hasText: name }).first();
  await card.waitFor();
  assert.match(await card.innerText(), /Status: Draft/);
  assert.match(await card.innerText(), /\$150/);
  await card.getByTestId('listing-publish').click();
  await card.getByText('Status: Published').waitFor();
  const pub = (await call('GET', `/v1/listings?businessId=${fx.b.business.id}`)).json.listings.find(l => l.name === name);
  assert.equal(pub.status, 'published');
  assert.equal(pub.priceCents, 15000);
  assert.equal(pub.kind, 'service');
  await shot('17-storefront');
  await card.getByTestId('listing-unpublish').click();
  await card.getByText('Status: Taken down').waitFor();
  assert.equal((await call('GET', `/v1/listings?businessId=${fx.b.business.id}`)).json.listings.find(l => l.name === name), undefined, 'a taken down listing no longer shows publicly');
});

test('Business numbers match the API by period, with the Growth Advisor and the monthly report', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const biz = fx.b.business.id;
  await go('/business/numbers');
  await tid('metric-received').waitFor();
  for (const period of ['month', 'lifetime']) {
    await tid('period-' + period).click();
    const m = (await call('GET', `/v1/revenue-reports/metrics?businessId=${biz}&period=${period}`, { token })).json;
    const rec = m.metrics.find(x => x.key === 'received');
    const shown = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: rec.value % 100 ? 2 : 0 }).format(rec.value / 100);
    await tid('metric-received').getByText(`Total business received: ${shown}`).waitFor();
    const given = m.metrics.find(x => x.key === 'given');
    assert.match(await tid('metric-given').innerText(), new RegExp(`${given.label}: \\$`));
  }
  await tid('metric-received').click();
  await tid('metric-received').getByText(/./).nth(1).waitFor();
  const adv = (await call('GET', `/v1/growth-advisor?businessId=${biz}`, { token })).json;
  assert.equal(await tid('advisor-summary').innerText(), adv.summary);
  assert.equal(await tid('advisor-finding').count(), adv.findings.length);
  await shot('18-numbers');
  const reports = (await call('GET', '/v1/monthly-reports', { token })).json.reports;
  const mine = reports.find(r => r.kind === 'owner' && r.subject === fx.b.name);
  assert.ok(mine, 'the owner report for this month was prepared');
  await tid('monthly-report').filter({ hasText: fx.b.name }).first().click();
  await tid('report').waitFor();
  const full = (await call('GET', `/v1/monthly-reports/${mine.id}`, { token })).json.report;
  assert.equal(await tid('report-section').count(), full.sections.length);
  assert.match(await tid('report').innerText(), new RegExp(full.sections[0].title));
  await shot('19-monthly-report');
});

test('Grant agent: the notice is acknowledged, a project starts, a rule and a notice check are recorded, a task is done', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  await go('/business');
  await tid('menu-grants').click();
  await tid('grant-advisory').waitFor();
  const adv = (await call('GET', '/v1/grants/advisory', { token })).json;
  assert.equal(adv.acknowledged, false);
  assert.match(await tid('grant-advisory').innerText(), new RegExp(adv.title, 'i'));
  await tid('grant-ack').click();
  await tid('grant-acked').waitFor();
  assert.equal((await call('GET', '/v1/grants/advisory', { token })).json.acknowledged, true);
  await tid('gtype-Smallbusiness').click();
  await tid('grant-search').fill('small business');
  await tid('grant-search-go').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="grant-search-off"]') || document.querySelector('[data-testid="grant-hit"]'));
  const off = await tid('grant-search-off').count();
  if (off) assert.match(await tid('grant-search-off').innerText(), /Grants\.gov/, 'when Grants.gov cannot be reached the app says so and shows no made-up results');
  await shot('22-grants');
  const name = `Workforce training grant ${fx.tag}`;
  await tid('grant-name').fill(name);
  await tid('grant-funder').fill('Texas Workforce Commission');
  await tid('grant-close').fill('2027-03-31');
  await tid('grant-start').click();
  await tid('grant').waitFor();
  const list = (await call('GET', '/v1/grants/projects', { token })).json.projects;
  const g = list.find(x => x.name === name);
  assert.ok(g, 'project saved');
  let d = (await call('GET', `/v1/grants/projects/${g.id}`, { token })).json;
  assert.equal(d.project.applicantType, 'Small business');
  assert.equal(d.project.funder, 'Texas Workforce Commission');
  assert.equal(await tid('grant-task').count(), d.tasks.length, 'standard opening tasks are listed');
  await tid('rcat-geography').click();
  await tid('rule-text').fill('Applicant must be located in Texas');
  await tid('rule-cite').fill('Notice section 3.1');
  await tid('rule-save').click();
  const card = tid('grant-rule').filter({ hasText: 'Applicant must be located in Texas' });
  await card.waitFor();
  await card.getByTestId('rule-pass').click();
  let r;
  for (let i = 0; i < 20; i++) {
    r = (await call('GET', `/v1/grants/projects/${g.id}`, { token })).json.rules.find(x => x.rule === 'Applicant must be located in Texas');
    if (r.result === 'pass') break;
    await page.waitForTimeout(250);
  }
  assert.deepEqual([r.category, r.citation, r.result], ['geography', 'Notice section 3.1', 'pass']);
  await tid('check-note').fill('Checked the notice page and the amendments list');
  await tid('check-save').click();
  await tid('grant-checked').waitFor();
  d = (await call('GET', `/v1/grants/projects/${g.id}`, { token })).json;
  assert.ok(d.project.noticeCheckedAt);
  const first = d.tasks[0];
  await tid('grant-task').filter({ hasText: first.title }).getByText('Mark done').click();
  await tid('grant-task').filter({ hasText: first.title }).getByText('Reopen').waitFor();
  d = (await call('GET', `/v1/grants/projects/${g.id}`, { token })).json;
  assert.equal(d.tasks.find(x => x.id === first.id).done, true);
  await shot('23-grant-project');
});

test('Funding sources: grant numbers, a saved opportunity becomes a project, feeds and research directories', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  await go('/business/grants');
  await tid('grants-leads-link').click();
  await tid('grant-analytics').waitFor();
  let a = (await call('GET', '/v1/grants/analytics', { token })).json;
  assert.match(await tid('ga-projects').innerText(), new RegExp(`Grant projects: ${a.projects} · Saved opportunities: ${a.savedOpportunities} · Open: ${a.openTasks}|Grant projects: ${a.projects}`));
  const title = `Main Street facade grant ${fx.tag}`;
  await tid('lead-title').fill(title);
  await tid('lead-issuer').fill('City of Dallas Office of Economic Development');
  await tid('lead-url').fill('https://dallascityhall.com/departments/ed');
  await tid('lead-close').fill('2027-04-30');
  await tid('lead-save').click();
  const card = tid('grant-lead').filter({ hasText: title }).first();
  await card.waitFor();
  const lead = (await call('GET', '/v1/grants/leads', { token })).json.leads.find(l => l.title === title);
  assert.deepEqual([lead.origin, lead.issuer, lead.closeDate, lead.projectId], ['manual', 'City of Dallas Office of Economic Development', '2027-04-30', null]);
  a = (await call('GET', '/v1/grants/analytics', { token })).json;
  assert.match(await tid('ga-projects').innerText(), new RegExp(`Saved opportunities: ${a.savedOpportunities}`));
  await card.getByTestId('lead-acquire').click();
  await tid('grant').waitFor();
  assert.match(await tid('grant').innerText(), new RegExp(title));
  const after = (await call('GET', '/v1/grants/leads', { token })).json.leads.find(l => l.id === lead.id);
  assert.ok(after.projectId, 'the opportunity is linked to its new project');
  const p = (await call('GET', `/v1/grants/projects/${after.projectId}`, { token })).json.project;
  assert.equal(p.name, title);
  await go('/business/grant-leads');
  await tid('grant-lead').filter({ hasText: title }).getByTestId('lead-open').waitFor();
  const dir = (await call('GET', '/v1/grants/directory', { token })).json;
  assert.equal(await tid('research-dir').count(), dir.researchDirectories.length);
  await tid('feed-' + dir.feeds[0].id).click();
  await tid('feed-keyword').fill('small business');
  await tid('feed-search').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="feed-message"]') || document.querySelector('[data-testid="feed-hit"]'), null, { timeout: 60000 });
  if (await tid('feed-message').count()) assert.match(await tid('feed-message').innerText(), new RegExp(dir.feeds[0].name), 'an unreachable feed is named and no records are invented');
  await shot('25-funding-sources');
});

test('AI assistants: listed, shown as off until the provider is approved, and the member can see the data an assistant is given', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  await go('/business/agents');
  await tid('agent-row').first().waitFor();
  const list = (await call('GET', '/v1/agents', { token })).json;
  assert.equal(await tid('agent-row').count(), list.agents.length);
  assert.equal(list.provider.enabled && list.provider.keyConfigured, false, 'the AI provider is off in this test database');
  await tid('agents-off').waitFor();
  await shot('20-agents');
  const first = list.agents.find(a => a.enabled);
  await tid('agent-row').filter({ hasText: first.name }).first().click();
  await tid('agent').waitFor();
  await tid('agent-off').waitFor();
  assert.equal(await tid('agent-send').isDisabled(), true, 'nothing can be sent while the provider is off');
  await tid('agent-data').click();
  await tid('agent-context').waitFor();
  const ctx = (await call('GET', `/v1/agents/${first.key}/context?businessId=${fx.b.business.id}`, { token })).json.context;
  assert.equal((await tid('agent-context').innerText()).trim(), ctx.trim());
  // Permission before member data goes to the AI provider (Apple 5.1.2(i), website RR-57): the disclosure is the API's text, and giving and withdrawing are recorded.
  const c0 = (await call('GET', '/v1/agents/consent', { token })).json;
  assert.equal(c0.given, false);
  assert.equal((await tid('agent').getByTestId('ai-consent-text').innerText()).trim(), c0.text.trim());
  assert.match(await tid('agent').getByTestId('ai-consent-state').innerText(), /only after you give permission/);
  await tid('agent').getByTestId('ai-consent-give').click();
  await tid('agent').getByTestId('ai-consent-withdraw').waitFor();
  const c1 = (await call('GET', '/v1/agents/consent', { token })).json;
  assert.equal(c1.given, true);
  assert.match(await tid('agent').getByTestId('ai-consent-state').innerText(), /You gave permission on/);
  assert.equal(await tid('agent-send').isDisabled(), true, 'the provider is still off, so nothing is sent');
  await tid('agent').getByTestId('ai-consent-withdraw').click();
  await tid('agent').getByTestId('ai-consent-give').waitFor();
  assert.equal((await call('GET', '/v1/agents/consent', { token })).json.given, false);
  await shot('21-agent');
});

test('long lists load more: the feed and the member directory fetch the next page', async () => {
  await go('/feed');
  await tid('post-card').first().waitFor();
  assert.equal(await tid('post-card').count(), 25);
  await tid('feed-more').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="post-card"]').length > 25);
  // The directory pages by cursor. The test asks the real API for pages of two so a few businesses need a second page.
  await page.route(/\/v1\/businesses\?limit=30/, async (route) => route.continue({ url: route.request().url().replace('limit=30', 'limit=2') }));
  await go('/discover');
  await tid('directory-row').first().waitFor();
  assert.equal(await tid('directory-row').count(), 2);
  await tid('directory-more').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="directory-row"]').length > 2);
  const names = await tid('directory-row').allInnerTexts();
  assert.equal(new Set(names).size, names.length, 'no business repeats across pages');
  await page.unroute(/\/v1\/businesses\?limit=30/);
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

test('accessibility: every screen passes the axe-core checks for WCAG 2.1 A and AA with no serious or critical issues', async () => {
  const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  const routes = ['/', '/feed', '/discover', '/messages', '/business', '/events', '/spotlight', `/m/${fx.a.business.slug}`, `/events/${fx.eventId}`, `/c/${fx.cardToken}`,
    '/business/revenue', '/business/referrals', '/business/card', '/business/notifications', '/business/settings', '/business/drafts', '/business/events', '/compose',
    '/business/crm', `/business/contact/${fx.contactIds[0]}`, '/business/store', '/business/numbers', '/business/agents', '/business/agent/marketing', '/business/grants', '/business/grant-leads', '/sign-in', '/office', '/business/weekly', `/like-this?kind=business&id=${fx.a.business.id}`, '/business/notification-settings', '/business/inquiries', '/business/hosting', `/business/host/${fx.canceledId}`, '/business/bring-three', `/m/${fx.b.business.slug}`, '/business/shares', '/business/offers', '/business/saved', '/business/privacy', '/business/introductions', '/business/network', '/business/introductions', '/business/introductions?tab=mine', '/business/introductions?tab=make', '/business/network', '/business/network?tab=quotes', '/business/network?tab=jobs', '/business/network?tab=discussions', '/business/network?tab=resources', '/business/network?tab=wanted', '/business/network?tab=barter', `/business/appeal/${fx.eventId}`, '/business/classroom', '/business/classroom?tab=mine', '/business/classroom?tab=levels', '/business/classroom?tab=mentors', '/business/bids', '/business/bids?tab=add', '/business/bids?tab=sources', '/business/my-posts', '/business/my-posts?status=removed', '/business/rooms', '/business/crm?tab=deals', '/business/library', '/business/governance?tab=board', '/business/governance?tab=committees', '/business/governance?tab=recognition', '/business/governance?tab=credentials', '/business/governance?tab=policy', '/business/governance?tab=groupbuy', '/business/governance?tab=ads', '/business/leadership', '/business/leadership?view=write', '/business/leadership?view=leaders', '/business/payments', '/business/whiteboard', '/business/sponsorship', '/f/AAAAAAAAAAAAAAAAAAAAAAAA', '/business/crm?tab=forms', '/business/crm?tab=social', '/business/crm?tab=marketing', '/business/crm?tab=appointments', '/business/crm?tab=appointments&when=past', '/business/crm?tab=referral', '/business/crm?tab=texas', '/business/crm?tab=tickets', '/business/workflows', '/business/share-kit', '/business/communities', '/business/members', '/business/database', '/business/publishing', '/communities', '/government-bids', '/grant-opportunities', '/media', '/contact', '/about', '/products', '/academy', '/community', '/business/settings', '/scoreboard', '/business/brand-kit', '/business/members?tab=social', '/business/promotion', '/business/industry-reports', '/business/on-my-site', `/r/AAAAAAAAAAAAAAAA`, '/s/AAAAAAAAAAAAAAAA', '/search', '/search?q=Dallas', '/business/networking', '/business/networking?tab=weekly', '/business/networking?tab=find', '/business/classroom?tab=teach', '/events?view=day', '/events?view=week', '/events?view=month', '/exchange/ask/00000000-0000-4000-8000-000000000000', '/reset-password', '/verify-email', '/business/interviews', '/business/profile', `/m/${fx.b.business.slug}?preview=1`, `/m/${fx.b.business.slug}?preview=1&lang=es`, '/business/inquiries?tab=pages', '/business/crm?tab=reports', `/business/rooms?invite=${fx.c.business.id}`, `/spotlight/ask/${fx.spotApp}`, `/m/${fx.a.business.slug}?src=qr`, '/business/offers?tab=passes', '/business/offers?tab=mine', '/business/saved', '/business/privacy',
    `/report?type=post&id=${fx.eventId}&userId=${fx.a.user.id}&name=Alpha`];
  const found = [];
  for (const r of routes) {
    await go(r);
    await page.waitForTimeout(400);
    await page.addScriptTag({ content: axe });
    const res = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations
      .filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\n')[1]) })));
    for (const v of res) found.push({ route: r, ...v });
  }
  if (found.length) console.log(JSON.stringify(found, null, 1));
  assert.deepEqual(found.map(f => `${f.route} ${f.id}`), []);
});

test('every route a menu links to renders a built screen, never not found', async () => {
  for (const p of ['/', '/feed', '/discover', '/messages', '/business', '/events', '/spotlight', '/business/revenue', '/business/referrals', '/business/card', '/business/scan',
    '/business/notifications', '/business/settings', '/business/drafts', '/business/events', '/compose', '/business/crm', '/business/store', '/business/numbers', '/business/agents', '/business/grants', '/business/grant-leads', '/office', '/business/weekly', '/business/hosting', `/business/host/${fx.canceledId}`, '/business/bring-three', '/business/shares', '/business/offers',
    `/business/contact/${fx.contactIds[0]}`, '/business/agent/marketing', `/m/${fx.a.business.slug}`, `/events/${fx.eventId}`, `/c/${fx.cardToken}`]) {
    await go(p);
    assert.equal(await tid('not-found').count(), 0, `${p} rendered not found`);
  }
  await go('/no-such-screen');
  await tid('not-found').waitFor();
});

test('office inbox: a message from THE NET office opens, the member replies and archives it', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const subject = `Office notice ${fx.tag}`;
  const sent = await call('POST', '/v1/admin-messages', { token: fx.admin.token, body: { subject, body: `Board meeting moves to Thursday ${fx.tag}`, audience: { kind: 'chosen', businessIds: [fx.b.business.id] } } });
  assert.equal(sent.status, 201, JSON.stringify(sent.json));
  await go('/messages');
  await tid('office-link').waitFor();
  assert.match(await tid('office-link').innerText(), /1 unread/);
  await tid('office-link').click();
  await tid('office-row').filter({ hasText: subject }).click();
  await tid('office-body').waitFor();
  assert.equal(await tid('office-body').innerText(), `Board meeting moves to Thursday ${fx.tag}`);
  const id = (await call('GET', '/v1/admin-messages/inbox', { token })).json.messages.find(m => m.subject === subject).id;
  assert.equal((await call('GET', '/v1/admin-messages/inbox', { token })).json.messages.find(m => m.id === id).unread, false, 'opening marks it read');
  await tid('office-reply-body').fill('We will be there.');
  await tid('office-reply-send').click();
  await tid('office-reply').filter({ hasText: 'We will be there.' }).waitFor();
  const thread = (await call('GET', `/v1/admin-messages/inbox/${id}`, { token })).json;
  assert.deepEqual(thread.replies.map(r => [r.fromMe, r.body]), [[true, 'We will be there.']]);
  await shot('32-office');
  await tid('office-archive').click();
  await tid('office').waitFor();
  assert.equal((await call('GET', '/v1/admin-messages/inbox', { token })).json.messages.some(m => m.id === id), false, 'archived');
});

test('daily dashboard on home and the weekly report match the API for the member business', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const biz = fx.b.business.id;
  const d = (await call('GET', `/v1/dashboard?businessId=${biz}`, { token })).json;
  await go('/');
  await tid('daily-dashboard').waitFor();
  const n = async id => Number((await tid(id).innerText()).trim().split(/\s/)[0]);
  assert.equal(await n('d-unread'), d.counts.unreadMessages);
  assert.equal(await n('d-referrals'), d.counts.referralsAwaiting);
  assert.equal(await n('d-matches'), d.counts.newMatches);
  assert.equal(await n('d-tasks'), d.counts.outstandingTasks);
  assert.equal(await n('d-inquiries'), d.counts.newInquiries);
  assert.equal(await n('d-grants'), d.counts.savedGrants);
  assert.ok(d.counts.outstandingTasks > 0, 'the fixture business has open CRM tasks');
  assert.equal(await tid('d-task').count(), d.tasks.length);
  assert.equal(await tid('d-match').count(), d.matches.length);
  await shot('33-dashboard');
  await tid('d-weekly').click();
  await tid('weekly').waitFor();
  const w = (await call('GET', `/v1/dashboard/weekly?businessId=${biz}`, { token })).json;
  for (const [g, f] of [['engagement', 'postsPublished'], ['engagement', 'reactionsReceived'], ['introductions', 'requested'], ['opportunities', 'referralsSent'], ['opportunities', 'grantOpportunitiesSaved']]) {
    await tid('w-' + f).waitFor();
    assert.match(await tid('w-' + f).innerText(), new RegExp(`\\b${w[g][f]}\\s*$`), f);
  }
  assert.match(await tid('w-revenueReported').innerText(), /\$/);
});

test('find me someone like this: matches with reasons from a member page, refine, save a business', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  await go(`/m/${fx.a.business.slug}`);
  await tid('member-like-this').click();
  await tid('like-this').waitFor();
  const api = (await call('GET', `/v1/matchmaker/like-this?kind=business&id=${fx.a.business.id}`, { token })).json;
  assert.ok(api.matches.length > 0, 'the fixture businesses share an industry and city');
  await tid('like-match').first().waitFor();
  assert.equal(await tid('like-match').count(), api.matches.length);
  assert.ok(await tid('like-match').filter({ hasText: api.matches[0].name }).count());
  assert.ok((await tid('like-reason').count()) >= api.matches.length, 'every match shows why');
  const local = (await call('GET', `/v1/matchmaker/like-this?kind=business&id=${fx.a.business.id}&refine=local`, { token })).json;
  await Promise.all([page.waitForResponse(r => r.url().includes('refine=local')), tid('refine-local').click()]);
  await page.waitForTimeout(300);
  assert.equal(await tid('like-match').count(), local.matches.length);
  const first = tid('like-match').first();
  const name = local.matches[0].name;
  await first.getByTestId('like-save').click();
  await tid('like-note').waitFor();
  const saved = (await call('GET', '/v1/ecosystem/saved', { token })).json.items;
  assert.ok(saved.some(i => i.kind === 'business' && i.refId === local.matches[0].businessId), `${name} saved`);
  await shot('34-like-this');
  // Also offered on posts and events.
  await go(`/events/${fx.eventId}`);
  await tid('event-like-this').waitFor();
  await go('/feed');
  await tid('post-like-this').first().waitFor();
});

test('polls and reposts: a member votes on a poll and reposts a post, and the repost links to the original', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a;
  const poll = (await call('POST', '/v1/social/posts', { token: a.user.token, body: { kind: 'poll', body: `Best day for the mixer ${fx.tag}`, businessId: a.business.id, visibility: 'public', pollOptions: ['Tuesday', 'Thursday'] } })).json;
  await go(`/social/p/${poll.id}`);
  const card = tid('post-card').first();
  await card.getByTestId('post-poll').waitFor();
  await card.getByTestId('poll-option').filter({ hasText: 'Thursday' }).click();
  await card.getByTestId('poll-option').filter({ hasText: 'Thursday · 1' }).waitFor();
  const p1 = (await call('GET', `/v1/social/posts/${poll.id}`, { token })).json.post;
  assert.equal(p1.poll.options.find(o => o.label === 'Thursday').votes, 1);
  assert.equal(p1.poll.myVote, p1.poll.options.find(o => o.label === 'Thursday').id);
  assert.equal(await card.getByTestId('poll-option').first().isDisabled(), true, 'one vote per member');

  await card.getByTestId('post-repost').click();
  await card.getByTestId('post-repost').filter({ hasText: /Reposted 1/ }).waitFor();
  assert.equal((await call('GET', `/v1/social/posts/${poll.id}`, { token })).json.post.counts.reposts, 1);
  const mine = (await call('GET', '/v1/social/feed?limit=50', { token })).json.posts.find(x => x.kind === 'repost' && x.repostOf === poll.id);
  assert.ok(mine, 'the repost is in the feed');
  await go(`/social/p/${mine.id}`);
  await tid('post-repost-label').waitFor();
  await tid('post-original').click();
  await page.waitForURL(u => u.pathname === `/social/p/${poll.id}`);
  await shot('35-poll-repost');
});

test('notification settings: a channel mode and quiet hours are saved, and member text consent needs a verified mobile number', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  await go('/business/settings');
  await tid('open-notif-settings').click();
  await tid('notification-settings').waitFor();
  await tid('pref-follower.new').waitFor();
  await tid('pref-follower.new-email-off').click();
  await tid('pref-follower.new-push-daily').click();
  await tid('quiet-start').fill('22:00');
  await tid('quiet-end').fill('07:00');
  await tid('prefs-save').click();
  await tid('prefs-result').waitFor();
  const p = (await call('GET', '/v1/notifications/preferences', { token })).json;
  const f = p.events.find(e => e.event === 'follower.new');
  assert.equal(f.channels.email, 'off');
  assert.equal(f.channels.push, 'daily');
  assert.equal(p.settings.quiet_start.slice(0, 5), '22:00');
  assert.equal(p.settings.quiet_end.slice(0, 5), '07:00');
  assert.equal(await tid('pref-follower.new-in_app-daily').count(), 0, 'in app is right away or off only');

  // Member texts: switches are locked without a verified number.
  assert.match(await tid('texts-phone').innerText(), /No verified mobile number/);
  assert.equal(await tid('texts-save').isDisabled(), true);
  assert.equal(await tid('text-updates').locator('input').isDisabled(), true);
  setVerifiedPhone(fx.b.user.id);
  await go('/business/notification-settings');
  await tid('texts-phone').filter({ hasText: '0147' }).waitFor();
  await tid('text-events').click();
  await tid('texts-save').click();
  await tid('texts-withdraw').waitFor();
  let tp = (await call('GET', '/v1/admin-messages/text/preferences', { token })).json;
  assert.deepEqual([tp.updates, tp.events, tp.mode], [false, true, 'test_only']);
  await shot('36-notification-settings');
  await tid('texts-withdraw').click();
  await tid('texts-save').waitFor();
  await page.waitForTimeout(500);
  tp = (await call('GET', '/v1/admin-messages/text/preferences', { token })).json;
  assert.deepEqual([tp.updates, tp.events], [false, false]);
});

test('referrals, storefront inquiries and comment replies: the member works each one from the phone and the API records it', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a, b = fx.b;
  // Referral received from Alpha: accept, then move it forward one stage.
  const inRef = (await call('POST', '/v1/referrals', { token: a.user.token, body: { fromBusinessId: a.business.id, toBusinessId: b.business.id, prospectLabel: `Plano office build ${fx.tag}`, summary: 'Needs a bakery for a weekly client breakfast.' } })).json;
  await go('/business/referrals');
  const row = tid('referral-row').filter({ hasText: `Plano office build ${fx.tag}` });
  await row.getByTestId('referral-accept').click();
  await row.getByTestId('referral-next').waitFor();
  assert.equal((await call('GET', `/v1/referrals/${inRef.id}`, { token })).json.referral.stage, 'accepted');
  await row.getByTestId('referral-next').click();
  await row.filter({ hasText: 'contact established' }).waitFor();
  // A new referral sent to Alpha from the phone, then withdrawn.
  await tid('referral-new-open').click();
  await tid('referral-search').fill(a.name);
  await tid('referral-search-go').click();
  await tid('referral-pick').filter({ hasText: a.name }).first().click();
  await tid('referral-label').fill(`Arlington warehouse roof ${fx.tag}`);
  await tid('referral-summary').fill('Warehouse owner asked for a roof inspection this month.');
  await tid('referral-send').click();
  await tid('referral-result').filter({ hasText: 'Referral sent' }).waitFor();
  const sent = (await call('GET', `/v1/referrals?businessId=${b.business.id}&box=sent`, { token })).json.referrals.find(r => r.prospectLabel === `Arlington warehouse roof ${fx.tag}`);
  assert.equal(sent.to.name, a.name);
  assert.equal(sent.stage, 'submitted');
  const outRow = tid('referral-row').filter({ hasText: `Arlington warehouse roof ${fx.tag}` });
  await outRow.getByTestId('referral-withdraw').click();
  await outRow.filter({ hasText: 'withdrawn' }).waitFor();

  // Inquiry to Alpha's published service from Alpha's member page.
  const lst = (await call('POST', '/v1/listings', { token: a.user.token, body: { businessId: a.business.id, kind: 'service', name: `Roof inspection ${fx.tag}`, pricingMode: 'request', primaryAction: 'request_information' } })).json;
  assert.equal((await call('POST', `/v1/listings/${lst.id}/publish`, { token: a.user.token, body: { publish: true } })).status, 200);
  await go(`/m/${a.business.slug}`);
  const card = tid('listing-card').filter({ hasText: `Roof inspection ${fx.tag}` });
  await card.getByTestId('inquiry-open').click();
  await card.getByTestId('inquiry-message').fill('Can you inspect our bakery roof next week.');
  assert.equal(await card.getByTestId('inquiry-send').isDisabled(), true, 'consent is required');
  await card.getByTestId('inquiry-consent').click();
  await card.getByTestId('inquiry-send').click();
  await card.getByTestId('inquiry-result').waitFor();
  const recv = (await call('GET', `/v1/ecosystem/inquiries?businessId=${a.business.id}`, { token: a.user.token })).json.received.find(q => q.listing.id === lst.id);
  assert.equal(recv.message, 'Can you inspect our bakery roof next week.');
  assert.equal(recv.from.businessId, b.business.id);
  // An inquiry Beta's business received, answered from the Storefront inquiries screen.
  const own = (await call('POST', '/v1/listings', { token, body: { businessId: b.business.id, kind: 'physical', name: `Breakfast trays ${fx.tag}`, pricingMode: 'request', primaryAction: 'request_information' } })).json;
  await call('POST', `/v1/listings/${own.id}/publish`, { token, body: { publish: true } });
  const q2 = (await call('POST', `/v1/ecosystem/listings/${own.id}/inquiries`, { token: a.user.token, body: { kind: 'inquiry', message: 'Forty trays for Friday please.', consent: true } })).json;
  await go('/business/inquiries');
  const irow = tid('inquiry-row').filter({ hasText: 'Forty trays for Friday please.' });
  await irow.getByTestId('inquiry-reply').fill('Yes, ready by 7 am.');
  await irow.getByTestId('inquiry-reply-send').click();
  await irow.getByTestId('inquiry-reply-text').waitFor();
  const q2r = (await call('GET', `/v1/ecosystem/inquiries?businessId=${b.business.id}`, { token })).json.received.find(q => q.id === q2.id);
  assert.deepEqual([q2r.status, q2r.sellerReply], ['replied', 'Yes, ready by 7 am.']);
  await tid('inq-sent').click();
  await tid('inquiry-row').filter({ hasText: 'Can you inspect our bakery roof' }).getByTestId('inquiry-withdraw').click();
  await tid('inquiry-row').filter({ hasText: 'Can you inspect our bakery roof' }).filter({ hasText: 'Withdrawn' }).waitFor();
  await shot('37-inquiries');

  // Comment reply.
  const post = (await call('POST', '/v1/social/posts', { token: a.user.token, body: { kind: 'text', body: `Reply check ${fx.tag}`, businessId: a.business.id, visibility: 'public' } })).json;
  const c1 = (await call('POST', `/v1/social/posts/${post.id}/comments`, { token: a.user.token, body: { body: 'Who can cater Friday.' } })).json;
  await go(`/social/p/${post.id}`);
  await tid('comment-reply-start').first().click();
  await tid('replying-to').waitFor();
  await tid('comment-body').fill('We can, message me.');
  await tid('comment-send').click();
  await tid('comment-reply').filter({ hasText: 'We can, message me.' }).waitFor();
  const cs = (await call('GET', `/v1/social/posts/${post.id}/comments`, { token })).json.comments;
  assert.equal(cs.find(c => c.body === 'We can, message me.').parentId, c1.id);
});

test('host events: a member business posts a member event, publishes it, sends invites and a reminder, sees who said I\'m in (no sign-up list on a member event, website RR-184), answers an invite that tells it to contact the host, and cancels', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a, b = fx.b;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 10 * 864e5));
  await go('/business');
  await tid('menu-hosting').click();
  await tid('hosting').waitFor();
  await tid('host-open').click();
  await tid('host-title').fill(`Bakery Breakfast ${fx.tag}`);
  await tid('host-kind-workshop').click();
  await tid('host-description').fill('Members meet over breakfast and trade referrals.');
  await tid('host-date').fill(day);
  await tid('host-start').fill('08:00');
  await tid('host-end').fill('07:00');
  await tid('host-venue').fill('Beta Bakery');
  await tid('host-address').fill('200 Elm St, Dallas, TX');
  // Website RR-184: a member event has no seats, no who-can-come and no cancellation policy.
  for (const x of ['host-capacity', 'host-guests-public', 'host-cancel-policy']) assert.equal(await tid(x).count(), 0, x);
  await tid('how-hosting').getByText('How member events work').waitFor();
  assert.equal(await tid('how-hosting-step').count(), 5);
  await tid('host-save').click();
  await tid('host-result').filter({ hasText: 'The end time must be after the start time.' }).waitFor();
  await tid('host-end').fill('10:00');
  await tid('host-save').click();
  await tid('host-event').waitFor();
  const mine = (await call('GET', '/v1/events?hosting=true&limit=60', { token })).json.events.find(e => e.title === `Bakery Breakfast ${fx.tag}`);
  assert.equal(mine.status, 'draft');
  assert.equal(mine.kind, 'workshop');
  assert.deepEqual([mine.networkEvent, mine.attend], [false, 'contact_host']);
  assert.equal(mine.visibility, 'members');
  const cst = new Date(`${day}T12:00:00Z`).toLocaleString('en-US', { timeZone: 'America/Chicago', timeZoneName: 'short' }).endsWith('CDT') ? '-05:00' : '-06:00';
  assert.equal(new Date(mine.startsAt).toISOString(), new Date(`${day}T08:00:00${cst}`).toISOString(), 'the start time is stored as 8:00 Central');
  assert.match(await tid('host-status').innerText(), /Draft/);
  await shot('31-host-draft');
  assert.equal((await tid('event-status').innerText()).trim(), 'Draft. Only you can see this event. Press Publish when the details are right.');
  await tid('invite-closed').filter({ hasText: 'Invites open once the event is published.' }).waitFor();
  assert.equal(await tid('host-invites').count(), 0);
  // Members events go live as soon as the host publishes.
  await tid('host-publish').click();
  await tid('host-msg').filter({ hasText: 'Published. Members can now see it. Next, bring in co-hosts and invite members. People who want to come contact you.' }).waitFor();
  await tid('event-status').filter({ hasText: 'Live. Members can see it. Next, bring in co-hosts and invite members. People who want to come contact you.' }).waitFor();
  assert.equal((await call('GET', `/v1/events/${mine.id}`, { token })).json.event.status, 'published');
  await tid('aud-network').click();
  await tid('invite-note').fill('Coffee is on us.');
  await tid('invite-send').click();
  const sentMsg = await tid('host-msg').filter({ hasText: 'Invites sent:' }).innerText();
  const sum = (await call('GET', `/v1/events/${mine.id}/invites/summary`, { token })).json;
  assert.ok(sum.invited >= 2, 'Alpha and Gamma are invited');
  assert.match(sentMsg.trim(), new RegExp(`^Invites sent: ${sum.invited}\\. Already invited or opted out: \\d+\\.$`));
  await tid('sum-invited').filter({ hasText: `Invited ${sum.invited}` }).waitFor();
  // Alpha answers I'm in: the answer is recorded, nobody is registered, and the host sees the count, not an RSVP list.
  const aInv = (await call('GET', '/v1/events/invites/mine', { token: a.user.token })).json.invites.find(i => i.eventId === mine.id);
  assert.ok(aInv, 'Alpha got the invite');
  assert.equal(aInv.networkEvent, false);
  const ans = (await call('POST', `/v1/events/invites/${aInv.id}/respond`, { token: a.user.token, body: { response: 'going' } })).json;
  assert.deepEqual([ans.registration, ans.attend], [null, 'contact_host']);
  await tid('invite-remind').click();
  await tid('host-msg').filter({ hasText: 'Reminder sent.' }).waitFor();
  const ev = (await call('GET', `/v1/events/${mine.id}`, { token })).json.event;
  assert.equal(ev.confirmed, 0);
  await go(`/business/host/${mine.id}`);
  await tid('sum-going').filter({ hasText: "Said I'm in 1" }).waitFor();
  for (const x of ['host-rsvps', 'door-list', 'follow-up', 'host-steps']) assert.equal(await tid(x).count(), 0, x);
  await tid('member-steps').waitFor();
  await tid('mstep-invite-detail').filter({ hasText: "said I'm in" }).waitFor();
  await tid('website-partners').getByText('Co-hosts', { exact: true }).waitFor();
  await shot('32-host-manage');
  // The invite side: Alpha invites Beta to a members event; Beta answers from the Events screen.
  const start = new Date(Date.now() + 12 * 864e5);
  const aEv = (await call('POST', '/v1/events', { token: a.user.token, body: { organizerBusinessId: a.business.id, kind: 'seminar', title: `Roof Care Talk ${fx.tag}`, startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Alpha Yard', address: '1 Oak St, Dallas, TX' } })).json;
  await call('POST', `/v1/events/${aEv.id}/publish`, { token: a.user.token });
  const sent = (await call('POST', `/v1/events/${aEv.id}/invites`, { token: a.user.token, body: { audience: 'selected', userIds: [b.user.id] } })).json;
  assert.equal(sent.sent, 1);
  await go('/events');
  await tid('events-tab-invites').click();
  const row = tid('invite-row').filter({ hasText: `Roof Care Talk ${fx.tag}` });
  await row.waitFor();
  assert.match(await row.getByTestId('invite-answer').innerText(), /Waiting for your answer/);
  await row.getByTestId('invite-contact-host').filter({ hasText: 'To attend, contact the host.' }).waitFor();
  assert.equal(await row.getByTestId('invite-followup').count(), 0);
  await row.getByTestId('invite-going').click();
  await tid('invite-msg').filter({ hasText: 'Answer saved. To attend, contact the host.' }).waitFor();
  await row.getByTestId('invite-answer').filter({ hasText: 'Going' }).waitFor();
  const bInv = (await call('GET', '/v1/events/invites/mine', { token })).json.invites.find(i => i.eventId === aEv.id);
  assert.equal(bInv.response, 'going');
  assert.equal((await call('GET', `/v1/events/${aEv.id}`, { token })).json.myRegistration, null);
  await shot('33-my-invites');
  // Cancel the breakfast with a reason; the event shows Canceled.
  await go(`/business/host/${mine.id}`);
  await tid('host-cancel').getByText('Reason, shown on the event page').waitFor();
  await tid('host-cancel-reason').fill('The kitchen is being repaired that week.');
  await tid('host-cancel-go').click();
  await tid('host-msg').filter({ hasText: 'Event canceled.' }).waitFor();
  const after = (await call('GET', `/v1/events/${mine.id}`, { token })).json.event;
  assert.equal(after.status, 'canceled');
  assert.equal(after.canceledReason, 'The kitchen is being repaired that week.');
  assert.equal((await call('GET', `/v1/events/${mine.id}`, { token: a.user.token })).json.myRegistration, null);
  assert.equal(await tid('host-cancel').count(), 0);
});

test('Bring Three: invitations are added, marked invited, paused and resumed, a reply and an opt-out are recorded, timing is saved, and the opted-out contact cannot be added again', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const bid = fx.b.business.id;
  await go('/business');
  await tid('menu-bring-three').click();
  await tid('bring-three').waitFor();
  await tid('b3-credited').filter({ hasText: '0 / 3 credited' }).waitFor();
  const add = async (name, extra) => {
    await tid('b3-business').fill(name);
    for (const [k, v] of Object.entries(extra)) await tid(k).fill(v);
    await tid('b3-add').click();
    await tid('b3-msg').filter({ hasText: 'Added to your list.' }).waitFor();
  };
  await add(`Cedar Florist ${fx.tag}`, { 'b3-contact': 'Dana Cedar', 'b3-email': `dana-${fx.tag}@example.org`, 'b3-next': 'Coffee next Tuesday' });
  await tid('b3-ch-email').click();
  const list = async () => (await call('GET', `/v1/referrals/bring-three/${bid}`, { token })).json.invites;
  let cedar = (await list()).find(i => i.businessName === `Cedar Florist ${fx.tag}`);
  assert.equal(cedar.status, 'draft');
  assert.equal(cedar.contactEmail, `dana-${fx.tag}@example.org`);
  assert.equal(cedar.nextStep, 'Coffee next Tuesday');
  const row = tid('b3-row').filter({ hasText: `Cedar Florist ${fx.tag}` });
  await row.getByTestId('b3-invited').click();
  await row.getByTestId('b3-note').filter({ hasText: 'Follow-up tasks are on.' }).waitFor();
  cedar = (await list()).find(i => i.id === cedar.id);
  assert.equal(cedar.status, 'invited');
  assert.ok(cedar.sentAt);
  await row.getByTestId('b3-pause').click();
  await row.getByTestId('b3-note').filter({ hasText: 'Follow-ups paused.' }).waitFor();
  assert.ok((await list()).find(i => i.id === cedar.id).pausedAt);
  await row.getByTestId('b3-pause').filter({ hasText: 'Resume follow-ups' }).click();
  await row.getByTestId('b3-note').filter({ hasText: 'Follow-up tasks are on.' }).waitFor();
  assert.equal((await list()).find(i => i.id === cedar.id).pausedAt, null);
  await row.getByTestId('b3-replied').click();
  await row.getByTestId('b3-note').filter({ hasText: 'Replied. Follow-ups stopped.' }).waitFor();
  assert.ok((await list()).find(i => i.id === cedar.id).repliedAt);
  const st = (await call('GET', `/v1/referrals/bring-three/${bid}/settings`, { token })).json;
  const replyTask = st.tasks.find(k => k.title === `Answer the reply from Cedar Florist ${fx.tag} to your Bring Three invitation`);
  assert.ok(replyTask, 'a task to answer the reply is in the CRM');
  await tid('b3-task').filter({ hasText: replyTask.title }).waitFor();
  await tid('b3-first').fill('2');
  await tid('b3-final').fill('5');
  await tid('b3-save-timing').click();
  await tid('b3-msg').filter({ hasText: 'Saved.' }).waitFor();
  const st2 = (await call('GET', `/v1/referrals/bring-three/${bid}/settings`, { token })).json;
  assert.deepEqual([st2.firstDays, st2.finalDays], [2, 5]);
  await shot('34-bring-three');
  // An opt-out keeps the contact off every member's list.
  await add(`Dogwood Cafe ${fx.tag}`, { 'b3-phone': '214-555-0163' });
  const dog = tid('b3-row').filter({ hasText: `Dogwood Cafe ${fx.tag}` });
  await dog.getByTestId('b3-invited').click();
  await dog.getByTestId('b3-optout').click();
  await dog.getByTestId('b3-note').filter({ hasText: 'Asked not to be contacted. Follow-ups stopped.' }).waitFor();
  assert.ok((await list()).find(i => i.businessName === `Dogwood Cafe ${fx.tag}`).optedOutAt);
  await tid('b3-business').fill(`Dogwood Cafe again ${fx.tag}`);
  await tid('b3-phone').fill('(214) 555-0163');
  await tid('b3-add').click();
  await tid('b3-msg').filter({ hasText: 'This contact asked not to receive invitations from THE NET.' }).waitFor();
  assert.equal((await list()).filter(i => i.businessName.startsWith('Dogwood Cafe')).length, 1);
});

test('content filter: a blocked word is refused with a readable message, and a post and a comment with a review word wait for a moderator', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const block = `zzblock${fx.tag}`, review = `zzreview${fx.tag}`;
  for (const [term, action] of [[block, 'block'], [review, 'review']])
    assert.equal((await call('POST', '/v1/listings/moderation/prohibited-terms', { token: fx.admin.token, body: { term, category: 'test', action } })).status < 300, true, `term ${action} added`);
  await go('/compose');
  await tid('compose-body').fill(`Weekend special ${block} for members`);
  await tid('compose-publish').click();
  await tid('compose-result').filter({ hasText: 'This text contains words that are not allowed on THE NET. Edit it and try again.' }).waitFor();
  await tid('compose-body').fill(`Weekend special ${review} for members`);
  await tid('compose-publish').click();
  await tid('compose-result').filter({ hasText: 'Your post is waiting for review by a moderator.' }).waitFor();
  const feed = (await call('GET', '/v1/social/feed?limit=40', { token: fx.a.user.token })).json.posts;
  assert.ok(!feed.some(p => p.body.includes(review)), 'the held post is not in the feed');
  assert.ok(!feed.some(p => p.body.includes(block)), 'the blocked post was never stored');
  // Comments on Alpha's post.
  const post = (await call('POST', '/v1/social/posts', { token: fx.a.user.token, body: { kind: 'text', body: `Filter check post ${fx.tag}`, businessId: fx.a.business.id, action: 'publish' } })).json;
  await go(`/social/p/${post.id}`);
  await tid('comment-body').fill(`Count me in ${block}`);
  await tid('comment-send').click();
  await tid('comment-error').filter({ hasText: 'not allowed on THE NET' }).waitFor();
  await tid('comment-body').fill(`Count me in ${review}`);
  await tid('comment-send').click();
  await tid('comment-held').waitFor();
  const comments = (await call('GET', `/v1/social/posts/${post.id}/comments`, { token: fx.a.user.token })).json.comments;
  assert.ok(!comments.some(c => (c.body ?? '').includes(review)), 'the held comment is not shown to others');
  await call('DELETE', '/v1/listings/moderation/prohibited-terms', { token: fx.admin.token, body: { term: block } });
  await call('DELETE', '/v1/listings/moderation/prohibited-terms', { token: fx.admin.token, body: { term: review } });
});

test('booking requests: a member requests a time for a service from a member page, and the seller confirms a booking from Storefront inquiries', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a, b = fx.b;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 14 * 864e5));
  const lst = (await call('POST', '/v1/listings', { token: a.user.token, body: { businessId: a.business.id, kind: 'consultation', name: `Roof estimate visit ${fx.tag}`, pricingMode: 'request', primaryAction: 'request_information' } })).json;
  await call('POST', `/v1/listings/${lst.id}/publish`, { token: a.user.token, body: { publish: true } });
  await go(`/m/${a.business.slug}`);
  const card = tid('listing-card').filter({ hasText: `Roof estimate visit ${fx.tag}` });
  await card.getByTestId('inquiry-open').click();
  await card.getByTestId('inquiry-kind-booking').click();
  await card.getByTestId('booking-date').fill('2020-01-06');
  await card.getByTestId('booking-time').fill('10:30');
  await card.getByTestId('inquiry-qty').fill('2');
  await card.getByTestId('inquiry-message').fill('Estimate for both bakery buildings please.');
  await card.getByTestId('inquiry-consent').click();
  await card.getByTestId('inquiry-send').click();
  await card.getByTestId('inquiry-result').filter({ hasText: 'Choose a booking date and time in the future.' }).waitFor();
  await card.getByTestId('booking-date').fill(day);
  await card.getByTestId('inquiry-send').click();
  await card.getByTestId('inquiry-result').filter({ hasText: 'Inquiry sent' }).waitFor();
  const recv = (await call('GET', `/v1/ecosystem/inquiries?businessId=${a.business.id}`, { token: a.user.token })).json.received.find(q => q.listing.id === lst.id);
  assert.equal(recv.kind, 'booking');
  assert.equal(recv.quantity, 2);
  const off = new Date(`${day}T12:00:00Z`).toLocaleString('en-US', { timeZone: 'America/Chicago', timeZoneName: 'short' }).endsWith('CDT') ? '-05:00' : '-06:00';
  assert.equal(new Date(recv.preferredAt).toISOString(), new Date(`${day}T10:30:00${off}`).toISOString(), 'the preferred time is 10:30 Central');
  // A physical product offers no booking choice.
  const prod = (await call('POST', '/v1/listings', { token: a.user.token, body: { businessId: a.business.id, kind: 'physical', name: `Gutter guards ${fx.tag}`, pricingMode: 'request', primaryAction: 'request_information' } })).json;
  await call('POST', `/v1/listings/${prod.id}/publish`, { token: a.user.token, body: { publish: true } });
  await go(`/m/${a.business.slug}`);
  const pcard = tid('listing-card').filter({ hasText: `Gutter guards ${fx.tag}` });
  await pcard.getByTestId('inquiry-open').click();
  assert.equal(await pcard.getByTestId('inquiry-kind-booking').count(), 0);
  // Beta's own service receives a booking request and Beta confirms it.
  const own = (await call('POST', '/v1/listings', { token, body: { businessId: b.business.id, kind: 'service', name: `Catering tasting ${fx.tag}`, pricingMode: 'request', primaryAction: 'request_information' } })).json;
  await call('POST', `/v1/listings/${own.id}/publish`, { token, body: { publish: true } });
  const when = new Date(Date.now() + 9 * 864e5).toISOString();
  const bk = (await call('POST', `/v1/ecosystem/listings/${own.id}/inquiries`, { token: a.user.token, body: { kind: 'booking', message: 'Tasting for our crew of six.', preferredAt: when, quantity: 6, consent: true } })).json;
  await go('/business/inquiries');
  const row = tid('inquiry-row').filter({ hasText: 'Tasting for our crew of six.' });
  assert.match(await row.getByTestId('inquiry-booking').innerText(), /Booking request · Preferred time/);
  await row.getByTestId('inquiry-book').click();
  await row.filter({ hasText: 'Booked' }).waitFor();
  assert.equal((await call('GET', `/v1/ecosystem/inquiries?businessId=${b.business.id}`, { token })).json.received.find(q => q.id === bk.id).status, 'booked');
  assert.equal(await row.getByTestId('inquiry-book').count(), 0);
});

test('a member cancels their own event registration from the event page after confirming', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a;
  const start = new Date(Date.now() + 8 * 864e5);
  const ev = (await call('POST', '/v1/events', { token: a.user.token, body: { organizerBusinessId: a.business.id, kind: 'networking', title: `Lunch and learn ${fx.tag}`, startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Alpha Yard', address: '1 Oak St, Dallas, TX', capacity: 1 } })).json;
  // Website RR-184: sign-up, tickets and check-in are for THE NET's own events, so the events office makes this one THE NET's.
  await asNet(ev.id, 1);
  await call('POST', `/v1/events/${ev.id}/publish`, { token: a.user.token });
  await go(`/events/${ev.id}`);
  await tid('rsvp').waitFor(); if (await tid('policy-accept').count()) await tid('policy-accept').click();
  await tid('rsvp').click();
  await tid('rsvp-status').waitFor();
  assert.equal((await call('GET', `/v1/events/${ev.id}`, { token })).json.myRegistration.status, 'confirmed');
  await tid('reg-cancel').click();
  await tid('reg-cancel-keep').click();
  assert.equal((await call('GET', `/v1/events/${ev.id}`, { token })).json.myRegistration.status, 'confirmed', 'Keep it leaves the registration');
  await tid('reg-cancel').click();
  await tid('reg-cancel-confirm').click();
  await tid('rsvp-result').filter({ hasText: 'Your registration is canceled.' }).waitFor();
  const after = (await call('GET', `/v1/events/${ev.id}`, { token })).json;
  assert.equal(after.myRegistration, null);
  assert.equal(after.event.spotsLeft, 1, 'the seat is free again');
  await tid('rsvp').waitFor();
});

test('follow: a member follows and unfollows a member business from its page, and the follower count matches the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a;
  const state = async () => (await call('GET', `/v1/social/following?targetType=business&targetId=${a.business.id}`, { token })).json;
  const s0 = await state();
  assert.equal(s0.following, false);
  await go(`/m/${a.business.slug}`);
  await tid('member-followers').filter({ hasText: `${s0.followers} ` }).waitFor();
  await tid('member-follow').filter({ hasText: 'Follow' }).click();
  await tid('member-follow').filter({ hasText: 'Following' }).waitFor();
  const s1 = await state();
  assert.equal(s1.following, true);
  assert.equal(s1.followers, s0.followers + 1);
  // The followed business's owner gets a notice that links to the follower's business page (website RR-60).
  const notes = (await call('GET', '/v1/notifications?limit=100', { token: a.user.token })).json.notifications.filter(n => n.event === 'follower.new');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].link, `/m/${fx.b.business.slug}`);
  assert.match(notes[0].title, /started following your business$/);
  await tid('member-followers').filter({ hasText: `${s1.followers} ${s1.followers === 1 ? 'follower' : 'followers'}` }).waitFor();
  await tid('member-follow').click();
  await tid('member-follow').filter({ hasText: /^Follow$/ }).waitFor();
  const s2 = await state();
  assert.deepEqual([s2.following, s2.followers], [false, s0.followers]);
  // A member does not get a Follow button on their own business page.
  await go(`/m/${fx.b.business.slug}`);
  await tid('member-followers').waitFor();
  assert.equal(await tid('member-follow').count(), 0);
});

test('shares of members: a member records a post that features another member with its reach, sees the month figures from the API and updates the reach', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a, b = fx.b;
  await go('/business');
  await tid('menu-shares').click();
  await tid('shares').waitFor();
  await tid('share-search').fill(a.name);
  await tid('share-search-go').click();
  await tid('share-pick').filter({ hasText: a.name }).first().click();
  await tid('share-pl-facebook').click();
  await tid('share-url').fill(`https://www.facebook.com/beta.bakery/posts/${fx.tag}`);
  await tid('share-reach').fill('1200');
  await tid('share-record').click();
  await tid('shares-msg').filter({ hasText: 'Share recorded.' }).waitFor();
  const sh = (await call('GET', `/v1/spotlight/shares?businessId=${b.business.id}`, { token })).json.shares.find(x => x.url.endsWith(fx.tag));
  assert.deepEqual([sh.featured.businessId, sh.platform, sh.reach], [a.business.id, 'facebook', 1200]);
  const mine = (await call('GET', `/v1/spotlight/scoreboard?businessId=${b.business.id}`, { token })).json.mine;
  assert.equal(mine.reachGiven, 1200);
  await tid('shares-given').filter({ hasText: `Shares you gave this month: ${mine.given}` }).waitFor();
  await tid('shares-featured').filter({ hasText: `Members you featured: ${mine.membersFeatured}` }).waitFor();
  await tid('shares-reach-given').filter({ hasText: '1,200' }).waitFor();
  const row = tid('share-row').filter({ hasText: `You shared ${a.name}` });
  assert.match(await row.innerText(), /Facebook · .* · Reach 1,200/);
  await row.getByTestId('share-reach-edit').fill('1500');
  await row.getByTestId('share-reach-save').click();
  await row.filter({ hasText: 'Reach 1,500' }).waitFor();
  assert.equal((await call('GET', `/v1/spotlight/shares?businessId=${b.business.id}`, { token })).json.shares.find(x => x.id === sh.id).reach, 1500);
  const theirs = (await call('GET', `/v1/spotlight/scoreboard?businessId=${a.business.id}`, { token: a.user.token })).json.mine;
  assert.ok(theirs.received >= 1 && theirs.reachReceived >= 1500, 'Alpha sees the share received');
  assert.equal(await tid('share-pick').count(), 0);
});

test('sponsor profile: the home sponsor strip opens the sponsor page with the same tier, offers, sponsored event and contact as the API, and a question asked there (also from a sponsor campaign) reaches the sponsor as a CRM lead', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const c = fx.c; const admin = fx.admin.token;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  // A real sponsorship through the same steps an administrator and the business take: tier, application, agreement, signature, approval.
  const tier = await ok('POST', '/v1/spotlight/sponsors/tiers', { token: admin, body: { key: 'mob' + fx.tag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20), name: 'Gold', priceCents: 10000, interval: 'year', benefits: ['Recognition'] } });
  const ap = await ok('POST', '/v1/spotlight/sponsors/applications', { token: c.user.token, body: { businessId: c.business.id, tierId: tier.id } });
  const pdf = Buffer.from('%PDF-1.4\n% ' + ap.id + '\n%%EOF').toString('base64');
  const ag = await ok('POST', `/v1/sponsorship/applications/${ap.id}/agreement`, { token: admin, body: { title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf } });
  await ok('POST', `/v1/sponsorship/applications/${ap.id}/sign`, { token: c.user.token, body: { fullName: 'Owner Name', title: 'Owner', agreementSha256: ag.sha256, agree: true } });
  await ok('POST', `/v1/sponsorship/applications/${ap.id}/decision`, { token: admin, body: { decision: 'approved', note: 'Approved' } });
  await ok('POST', '/v1/offers', { token: c.user.token, body: { businessId: c.business.id, title: `Sponsor offer ${fx.tag}`, details: 'Ten percent off for members of THE NET.' } });
  await ok('PATCH', `/v1/events/${fx.eventId}`, { token: fx.a.user.token, body: { sponsorBusinessIds: [c.business.id] } });
  const slug = c.business.slug;
  const api = (await call('GET', `/v1/spotlight/sponsors/profile/${slug}`, { token })).json;
  assert.equal(api.sponsor.tier, 'Gold');
  assert.deepEqual(api.offers.map(o => o.title), [`Sponsor offer ${fx.tag}`]);
  assert.ok(api.events.some(e => e.id === fx.eventId));

  await go('/');
  await tid('sponsor-link').filter({ hasText: c.name }).click();
  await page.waitForURL(`**/sponsors/${slug}`);
  await tid('sponsor').getByText(`${api.sponsor.name}`, { exact: true }).first().waitFor();
  await tid('sponsor').getByText(/Gold/).first().waitFor();
  await tid('sponsor-offer').filter({ hasText: `Sponsor offer ${fx.tag}` }).waitFor();
  assert.equal(await tid('sponsor-offer').count(), api.offers.length);
  assert.equal(await tid('sponsor-event').count(), api.events.length);
  if (api.contact && (api.contact.personName || api.contact.phone || api.contact.email)) await tid('sponsor-contact').waitFor();
  else assert.equal(await tid('sponsor-contact').count(), 0);
  // Website RR-145: opening a current sponsor's page counts one sponsor page visit for its business today (a member of another business).
  const OWNER = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const sv = () => execFileSync('psql', [OWNER, '-qtAX', '-c', `select count(*) from page_views where business_id = '${c.business.id}' and kind = 'sponsor'`], { encoding: 'utf8' }).trim();
  for (let i = 0; i < 50 && sv() !== '1'; i++) await page.waitForTimeout(100);
  assert.equal(sv(), '1');
  assert.equal((await call('POST', '/v1/pages/views', { body: { kind: 'sponsor', slug: 'not-a-sponsor-' + fx.tag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) } })).status, 404);
  // The sponsored event opens from the sponsor page, and the member page button opens the business page.
  await tid('sponsor-event').filter({ hasText: api.events.find(e => e.id === fx.eventId).title }).click();
  await page.waitForURL(`**/events/${fx.eventId}`);
  await go(`/sponsors/${slug}`);
  if (api.memberPage) { await tid('sponsor-member-page').click(); await page.waitForURL(`**/m/${slug}`); }

  // Guests see the count of member offers, never the offers themselves.
  const guest = (await call('GET', `/v1/spotlight/sponsors/profile/${slug}`)).json;
  assert.equal(guest.offers, null); assert.equal(guest.offerCount, 1);
  // Ask a question (website RR-91): Beta asks from the sponsor page, and again from the page opened through an approved sponsor campaign (?ad=).
  // Both reach Gamma as sponsor leads in its CRM, the campaign one naming the campaign. Gamma's own people see no question form.
  const gq = async () => (await ok('GET', `/v1/pages/${c.business.id}/inquiries`, { token: c.user.token })).inquiries;
  const askIt = async (who, email, msg) => {
    const ask = tid('ask-business'); await ask.waitFor();
    await ask.getByTestId('ask-name').fill(who); await ask.getByTestId('ask-email').fill(email); await ask.getByTestId('ask-message').fill(msg);
    assert.equal(await ask.getByTestId('ask-send').isDisabled(), true);
    await ask.getByTestId('ask-consent').click(); await ask.getByTestId('ask-send').click();
    await tid('ask-sent').filter({ hasText: 'They may contact you about this question only.' }).waitFor();
  };
  await go(`/sponsors/${slug}`);
  await askIt(`Sponsor asker ${fx.tag}`, `sp-ask-${fx.tag}@example.org`, `Do you sponsor youth events ${fx.tag}`);
  let sq = (await gq()).find(x => x.message === `Do you sponsor youth events ${fx.tag}`);
  assert.deepEqual([sq.page, sq.campaign, sq.adId, sq.signedIn, !!sq.crmContactId], ['sponsor', null, null, true, true]);
  const lead = (await ok('GET', `/v1/crm/${c.business.id}/contacts/${sq.crmContactId}`, { token: c.user.token }));
  assert.equal(JSON.stringify(lead).includes(`sp-ask-${fx.tag}@example.org`), true);
  const today = new Date().toISOString().slice(0, 10), later = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const ad = await ok('POST', '/v1/governance/ads', { token: admin, body: { sponsorName: c.name, businessId: c.business.id, slot: 'feed', headline: `Gamma spring ${fx.tag.slice(0, 20)}`, targetUrl: 'https://example.org/spring', startsOn: today, endsOn: later } });
  await ok('POST', `/v1/governance/ads/${ad.id}/review`, { token: admin, body: { decision: 'approved' } });
  await go(`/sponsors/${slug}?ad=${ad.id}`);
  await askIt(`Campaign asker ${fx.tag}`, `cp-ask-${fx.tag}@example.org`, `I saw your spring campaign ${fx.tag}`);
  sq = (await gq()).find(x => x.message === `I saw your spring campaign ${fx.tag}`);
  assert.deepEqual([sq.page, sq.adId, sq.campaign], ['sponsor', ad.id, `Gamma spring ${fx.tag.slice(0, 20)}`]);
  const owner = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const src = execFileSync('psql', [owner, '-Atc', `select source || '|' || source_detail from crm_contacts where id = '${sq.crmContactId}'`]).toString().trim();
  assert.equal(src, `sponsor|Sponsor campaign: Gamma spring ${fx.tag.slice(0, 20)}`);
  await ok('POST', `/v1/governance/ads/${ad.id}/review`, { token: admin, body: { decision: 'ended' } });
  // Gamma's owner signed in on the phone sees the sponsor page without the form, and reads both questions under From my pages.
  const back = token;
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), c.user.token);
  await go(`/sponsors/${slug}`);
  await tid('sponsor').getByText(/Gold/).first().waitFor();
  assert.equal(await tid('ask-business').count(), 0);
  await go('/business/inquiries?tab=pages');
  await tid('page-inquiry').filter({ hasText: `Do you sponsor youth events ${fx.tag}` }).filter({ hasText: 'Sponsor page' }).waitFor();
  await tid('page-inquiry').filter({ hasText: `I saw your spring campaign ${fx.tag}` }).filter({ hasText: `Sponsor campaign: Gamma spring ${fx.tag.slice(0, 20)}` }).waitFor();
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), back);
  // When the sponsorship ends the strip drops the sponsor and the page is gone.
  await ok('POST', `/v1/sponsorship/applications/${ap.id}/decision`, { token: admin, body: { decision: 'ended', note: 'Term over' } });
  assert.equal((await call('GET', `/v1/spotlight/sponsors/profile/${slug}`)).status, 404);
  await go('/');
  await tid('home').waitFor();
  assert.equal(await tid('sponsor-link').filter({ hasText: c.name }).count(), 0);
});

test('member offers: a member claims a pass and confirms the saving, posts an offer, redeems a pass from its QR link and pauses and ends the offer, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a, b = fx.b;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const title = `Alpha inspection offer ${fx.tag}`;
  const offer = await ok('POST', '/v1/offers', { token: a.user.token, body: { businessId: a.business.id, title, details: 'A free roof inspection for members of THE NET.', terms: 'Dallas County only.', totalLimit: 5 } });

  // Browse and claim from the phone.
  await go('/business/offers');
  const card = tid('offer-card').filter({ hasText: title });
  await card.filter({ hasText: '5 left' }).waitFor();
  await card.getByText('Terms: Dallas County only.').waitFor();
  await card.getByTestId('offer-claim').click();
  await tid('offers-msg').filter({ hasText: 'Pass claimed' }).waitFor();
  const passes = async () => ok('GET', `/v1/offers/claims?businessId=${b.business.id}&side=claimed`, { token });
  const mine = (await passes()).claims.find(c => c.offerId === offer.id);
  assert.equal(mine.status, 'claimed');
  await tid('offers-tab-passes').click();
  const passCard = tid('pass-card').filter({ hasText: title });
  await passCard.getByTestId('pass-code').filter({ hasText: mine.code }).waitFor();
  await passCard.getByTestId('pass-qr').waitFor();
  const png = await fetch(`${API}/v1/offers/claims/${mine.id}/qr.png`, { headers: { authorization: `Bearer ${token}`, 'x-thenet-association': 'the-net' } });
  assert.equal(png.status, 200); assert.equal(png.headers.get('content-type'), 'image/png');
  // Alpha redeems the pass and records a $5.25 saving; Beta confirms it on the phone, and only then it counts.
  await ok('POST', '/v1/offers/redeem', { token: a.user.token, body: { businessId: a.business.id, code: mine.code, savingsCents: 525 } });
  await go('/business/offers?tab=passes');
  await passCard.getByTestId('pass-redeemed').filter({ hasText: '$5.25' }).waitFor();
  assert.equal((await passes()).confirmedSavingsCents, 0);
  await passCard.getByTestId('pass-confirm').click();
  await tid('offers-msg').filter({ hasText: 'Your answer is saved.' }).waitFor();
  assert.equal((await passes()).confirmedSavingsCents, 525);
  await tid('offers-confirmed').filter({ hasText: '$5.25' }).waitFor();
  await passCard.getByTestId('pass-redeemed').filter({ hasText: 'you confirmed it' }).waitFor();

  // Beta posts its own offer from the phone.
  const bTitle = `Beta bakery offer ${fx.tag}`;
  await tid('offers-tab-mine').click();
  await tid('offer-title').fill(bTitle);
  await tid('offer-details').fill('A dozen pastries for your next team meeting.');
  await tid('offer-total').fill('3');
  await tid('offer-post').click();
  await tid('offers-msg').filter({ hasText: 'Offer posted.' }).waitFor();
  const bo = (await ok('GET', `/v1/offers?businessId=${b.business.id}`, { token })).offers.find(o => o.title === bTitle);
  assert.deepEqual([bo.status, bo.totalLimit, bo.perMemberLimit], ['active', 3, 1]);
  await tid('my-offer').filter({ hasText: bTitle }).getByTestId('my-offer-line').filter({ hasText: 'Passes claimed 0 / 3 · Open' }).waitFor();
  // Alpha claims it; the pass QR link opens Beta's redeem form with the code filled in, and Beta records a $12.50 saving.
  const claim = await ok('POST', `/v1/offers/${bo.id}/claim`, { token: a.user.token, body: { businessId: a.business.id } });
  await go(`/business/offers?tab=mine&redeem=${claim.code.toLowerCase()}`);
  assert.equal(await tid('redeem-code').inputValue(), claim.code);
  await tid('redeem-saving').fill('12.50');
  await tid('redeem-go').click();
  await tid('offers-msg').filter({ hasText: `Pass redeemed: ${bTitle}` }).waitFor();
  const given = await ok('GET', `/v1/offers/claims?businessId=${b.business.id}&side=offered`, { token });
  const gc = given.claims.find(c => c.id === claim.claimId);
  assert.deepEqual([gc.status, gc.savingsCents, gc.savingsConfirmedAt], ['redeemed', 1250, null]);
  await tid('given-claim').filter({ hasText: '$12.50, waiting for the member' }).waitFor();
  // The same code cannot be redeemed twice.
  await tid('redeem-code').fill(claim.code);
  await tid('redeem-go').click();
  await tid('offers-msg').filter({ hasText: /already redeemed/ }).waitFor();
  await ok('POST', `/v1/offers/claims/${claim.claimId}/savings`, { token: a.user.token, body: { answer: 'confirm' } });
  await go('/business/offers?tab=mine');
  await tid('given-savings').filter({ hasText: '$12.50' }).waitFor();
  // Pause, open again, then end the offer.
  const row = tid('my-offer').filter({ hasText: bTitle });
  const status = async () => (await ok('GET', `/v1/offers?businessId=${b.business.id}`, { token })).offers.find(o => o.id === bo.id).status;
  await row.getByTestId('my-offer-toggle').click();
  await row.getByTestId('my-offer-line').filter({ hasText: 'Paused' }).waitFor();
  assert.equal(await status(), 'paused');
  await row.getByTestId('my-offer-toggle').click();
  await row.getByTestId('my-offer-line').filter({ hasText: 'Open' }).waitFor();
  await row.getByTestId('my-offer-end').click();
  await row.getByTestId('my-offer-line').filter({ hasText: 'Ended' }).waitFor();
  assert.equal(await status(), 'ended');
  assert.equal(await row.getByTestId('my-offer-toggle').count(), 0);
  // An ended offer leaves the members' list.
  assert.ok(!(await ok('GET', '/v1/offers', { token: a.user.token })).offers.some(o => o.id === bo.id));
});

test('mute and follow settings: a member mutes a business and an author from the feed, sees both in Settings with the follows, and undoes each, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const c = fx.c;
  const prefs = async () => (await call('GET', '/v1/social/preferences', { token })).json;
  assert.deepEqual((await prefs()).mutes, []);
  const latest = `Paging post 30 ${fx.tag}`;
  const feedHasC = async () => (await tid('post-card').filter({ hasText: c.name }).count()) > 0;
  await go('/feed');
  const card = tid('post-card').filter({ hasText: latest });
  await card.waitFor();
  // No mute buttons on the member's own posts.
  assert.equal(await tid('post-card').filter({ hasText: fx.b.name }).getByTestId('post-mute-author').count(), 0);
  await card.getByTestId('post-mute-business').click();
  await tid('feed-muted').waitFor();
  assert.equal(await feedHasC(), false);
  assert.deepEqual((await prefs()).mutes.map(m => [m.targetType, m.targetKey, m.name]), [['business', c.business.id, c.name]]);
  // The feed from the API leaves the business out too, so a reload keeps it hidden.
  await go('/feed');
  await tid('post-card').first().waitFor();
  assert.equal(await feedHasC(), false);
  // Follow Alpha through the API so the Following list has a row to undo.
  assert.equal((await call('POST', '/v1/social/follow', { token, body: { targetType: 'business', targetId: fx.a.business.id, follow: true } })).status, 200);
  await go('/business/settings');
  await tid('muted-row').filter({ hasText: c.name }).waitFor();
  await tid('following-row').filter({ hasText: fx.a.name }).waitFor();
  assert.equal(await tid('following-row').count(), (await prefs()).follows.length);
  await tid('muted-row').filter({ hasText: c.name }).getByTestId('unmute').click();
  await tid('muted-empty').waitFor();
  assert.deepEqual((await prefs()).mutes, []);
  await tid('following-row').filter({ hasText: fx.a.name }).getByTestId('unfollow').click();
  await tid('following-row').filter({ hasText: fx.a.name }).waitFor({ state: 'detached' });
  assert.ok(!(await prefs()).follows.some(f => f.targetId === fx.a.business.id));
  // Mute the author from the feed, then undo it from Settings.
  await go('/feed');
  await card.waitFor();
  const authorId = (await call('GET', '/v1/social/feed?filter=all&limit=50&offset=0', { token })).json.posts.find(x => x.body === latest).author.id;
  await card.getByTestId('post-mute-author').click();
  await tid('feed-muted').waitFor();
  assert.equal(await tid('post-card').filter({ hasText: latest }).count(), 0);
  assert.deepEqual((await prefs()).mutes.map(m => [m.targetType, m.targetKey]), [['user', authorId]]);
  await go('/business/settings');
  await tid('muted-row').getByTestId('unmute').click();
  await tid('muted-empty').waitFor();
  assert.deepEqual((await prefs()).mutes, []);
  await go('/feed');
  await tid('post-card').filter({ hasText: latest }).waitFor();
});

test('saved: a member saves a business, an event and a post, finds them in Saved with the same records as the API, opens each and removes them', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const saved = async () => (await call('GET', '/v1/ecosystem/saved', { token })).json;
  // Earlier tests may have saved a business from Find me someone like this; this test counts from what is already there.
  const s0 = await saved();
  assert.ok(!s0.items.some(i => i.refId === fx.a.business.id || i.refId === fx.eventId));
  await go(`/m/${fx.a.business.slug}`);
  const posted = page.waitForResponse(r => r.url().endsWith('/v1/ecosystem/saved') && r.request().method() === 'POST');
  await tid('member-save').filter({ hasText: /^Save$/ }).click();
  assert.equal((await posted).status(), 200, await tid('member').innerText().catch(() => ''));
  await tid('member-save').filter({ hasText: 'Saved' }).waitFor();
  await go(`/events/${fx.eventId}`);
  await tid('event-save').filter({ hasText: /^Save$/ }).click();
  await tid('event-save').filter({ hasText: 'Saved' }).waitFor();
  // The state is read back from the API on a fresh load.
  await go(`/events/${fx.eventId}`);
  await tid('event-save').filter({ hasText: 'Saved' }).waitFor();
  const latest = `Paging post 29 ${fx.tag}`;
  await go('/feed');
  const card = tid('post-card').filter({ hasText: latest });
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await card.getByRole('button', { name: 'Saved', exact: true }).waitFor();
  const s1 = await saved();
  const added = s1.items.filter(i => !s0.items.some(o => o.kind === i.kind && o.refId === i.refId));
  assert.deepEqual(added.map(i => [i.kind, i.refId]).sort(), [['business', fx.a.business.id], ['event', fx.eventId]].sort());
  assert.equal(s1.posts.length, s0.posts.length + 1);
  const post = s1.posts.find(p => p.body === latest);

  await go('/business/saved');
  await tid('saved-item').first().waitFor();
  assert.equal(await tid('saved-item').count(), s1.items.length);
  assert.equal(await tid('saved-post').count(), s1.posts.length);
  assert.equal(await tid('saved-listing').count(), s1.listings.length);
  await tid('saved-item').filter({ hasText: fx.a.name }).getByText('Business', { exact: true }).waitFor();
  await tid('saved-item').filter({ hasText: s1.items.find(i => i.kind === 'event').title }).getByText('Event', { exact: true }).waitFor();
  await tid('saved-item').filter({ hasText: fx.a.name }).click();
  await page.waitForURL(`**/m/${fx.a.business.slug}`);
  await go('/business/saved');
  await tid('saved-post').filter({ hasText: latest }).click();
  await page.waitForURL(`**/social/p/${post.id}`);
  await go('/business/saved');
  await tid('saved-item').filter({ hasText: s1.items.find(i => i.kind === 'event').title }).click();
  await page.waitForURL(`**/events/${fx.eventId}`);
  // Remove all three from the Saved screen.
  await go('/business/saved');
  await tid('saved-item').filter({ hasText: fx.a.name }).getByTestId('saved-item-remove').click();
  await tid('saved-item').filter({ hasText: fx.a.name }).waitFor({ state: 'detached' });
  const evTitle = s1.items.find(i => i.kind === 'event').title;
  await tid('saved-item').filter({ hasText: evTitle }).getByTestId('saved-item-remove').click();
  await tid('saved-item').filter({ hasText: evTitle }).waitFor({ state: 'detached' });
  await tid('saved-post').filter({ hasText: latest }).getByTestId('saved-post-remove').click();
  await tid('saved-post').filter({ hasText: latest }).waitFor({ state: 'detached' });
  const s2 = await saved();
  assert.deepEqual([s2.items.length, s2.posts.length], [s0.items.length, s0.posts.length]);
  await go(`/m/${fx.a.business.slug}`);
  await tid('member-save').filter({ hasText: /^Save$/ }).waitFor();
});

test('privacy requests: a member files a copy request, confirms it with the password, downloads the copy once member support completes it, files a correction and turns matchmaking suggestions off and on', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b; const admin = fx.admin.token;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const reqs = async () => (await ok('GET', '/v1/privacy/requests', { token })).requests;
  assert.deepEqual(await reqs(), []);
  await go('/business/settings');
  await tid('settings-privacy-requests').click();
  await page.waitForURL('**/business/privacy');
  await tid('privacy-none').waitFor();
  // A copy of my account data.
  await tid('privacy-kind-export').click();
  await tid('privacy-file').click();
  await tid('privacy-msg').filter({ hasText: 'Request filed' }).waitFor();
  const [ex] = await reqs();
  assert.deepEqual([ex.kind, ex.verifiedAt], ['export', null]);
  const row = tid('privacy-row').filter({ hasText: 'Copy of my account data' });
  await row.getByTestId('privacy-password').fill('not the password');
  await row.getByTestId('privacy-confirm').click();
  // A wrong password is refused with a readable message, and the member stays signed in.
  await tid('privacy-msg').filter({ hasText: 'That password is not right. Try again.' }).waitFor();
  assert.equal((await reqs())[0].verifiedAt, null);
  assert.equal((await call('GET', '/v1/auth/me', { token })).status, 200);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('thenet.session')), token);
  await row.getByTestId('privacy-password').fill(PASSWORD);
  await row.getByTestId('privacy-confirm').click();
  await tid('privacy-msg').filter({ hasText: 'Request confirmed.' }).waitFor();
  assert.ok((await reqs())[0].verifiedAt);
  await row.getByTestId('privacy-status').filter({ hasText: 'confirmed' }).waitFor();
  // Member support prepares the copy; the member downloads it from the phone.
  await ok('PATCH', `/v1/privacy/review/${ex.id}`, { token: admin, body: { status: 'in_progress', resolution: 'Preparing the copy of account data.' } });
  await ok('PATCH', `/v1/privacy/review/${ex.id}`, { token: admin, body: { status: 'completed', resolution: 'Your copy of account data is ready to download.' } });
  await go('/business/privacy');
  await row.getByTestId('privacy-resolution').filter({ hasText: 'ready to download' }).waitFor();
  const dl = page.waitForEvent('download');
  await row.getByTestId('privacy-download').click();
  const file = await dl;
  assert.equal(file.suggestedFilename(), `thenet-account-data-${ex.id.slice(0, 8)}.json`);
  const copy = JSON.parse(readFileSync(await file.path(), 'utf8'));
  const fromApi = (await call('GET', `/v1/privacy/requests/${ex.id}/export`, { token })).json;
  assert.deepEqual(copy, fromApi);
  assert.ok(JSON.stringify(copy).includes(b.user.email));
  // A correction needs the name or headline; a second open request of the same kind is refused.
  await tid('privacy-kind-correct').click();
  await tid('privacy-corr-headline').fill(`Owner, Beta Bakery ${fx.tag}`);
  await tid('privacy-file').click();
  await tid('privacy-msg').filter({ hasText: 'Request filed' }).waitFor();
  const corr = (await reqs()).find(q => q.kind === 'correct');
  assert.equal(corr.status, 'received');
  await tid('privacy-kind-correct').click();
  await tid('privacy-corr-headline').fill('Another headline');
  await tid('privacy-file').click();
  await tid('privacy-msg').filter({ hasText: 'You already have an open request of this kind.' }).waitFor();
  assert.equal((await reqs()).filter(q => q.kind === 'correct').length, 1);
  // Matchmaking suggestions for the member's business.
  const disc = async () => (await ok('GET', `/v1/privacy/match-discovery?businessId=${b.business.id}`, { token })).enabled;
  assert.equal(await disc(), true);
  const md = tid('match-discovery-row').filter({ hasText: b.business.name ?? b.name });
  await md.getByTestId('match-discovery-state').filter({ hasText: 'Suggested to other members' }).waitFor();
  await md.getByTestId('match-discovery-toggle').click();
  await md.getByTestId('match-discovery-state').filter({ hasText: 'Not suggested to other members' }).waitFor();
  assert.equal(await disc(), false);
  await md.getByTestId('match-discovery-toggle').click();
  await md.getByTestId('match-discovery-state').filter({ hasText: /^Suggested to other members$/ }).waitFor();
  assert.equal(await disc(), true);
});

test('visitor questions: a visitor who is not signed in asks about a public service from the member page, and the business sees it under From visitors with its CRM contact', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const name = `Office catering ${fx.tag}`;
  const lst = await ok('POST', '/v1/listings', { token, body: { businessId: b.business.id, kind: 'service', name, pricingMode: 'request', primaryAction: 'request_information', visibility: 'public' } });
  await ok('POST', `/v1/listings/${lst.id}/publish`, { token, body: { publish: true } });
  const email = `visitor-${fx.tag.toLowerCase()}@example.org`;
  // A separate browser with no session: the visitor.
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  try {
    await g.goto(`${APP}/m/${b.business.slug}`); await g.waitForLoadState('networkidle');
    const card = g.getByTestId('listing-card').filter({ hasText: name });
    assert.equal(await card.getByTestId('inquiry-open').count(), 0);
    await card.getByTestId('guest-open').click();
    await card.getByTestId('guest-name').fill('Pat Visitor');
    await card.getByTestId('guest-email').fill('not an email');
    await card.getByTestId('guest-message').fill('Do you cater lunch for twenty people on Fridays');
    await card.getByTestId('guest-consent').click();
    assert.equal(await card.getByTestId('guest-send').isDisabled(), true);
    await card.getByTestId('guest-email').fill(email);
    await card.getByTestId('guest-send').click();
    await card.getByTestId('inquiry-result').filter({ hasText: 'Your request was sent.' }).waitFor();
  } finally { await gctx.close(); }
  const list = (await ok('GET', `/v1/ecosystem/guest-inquiries?businessId=${b.business.id}`, { token })).inquiries;
  const q = list.find(x => x.email === email);
  assert.deepEqual([q.name, q.listing.name, q.message], ['Pat Visitor', name, 'Do you cater lunch for twenty people on Fridays']);
  assert.ok(q.crmContactId);
  // The business sees it under From visitors, marked not verified, and opens the CRM contact.
  await go('/business/inquiries');
  await tid('inq-guests').click();
  const row = tid('guest-inquiry').filter({ hasText: email });
  await row.getByText('Not verified').waitFor();
  await row.getByText(name).waitFor();
  assert.equal(await tid('guest-inquiry').count(), list.length);
  await row.getByTestId('guest-open-crm').click();
  await page.waitForURL(`**/business/contact/${q.crmContactId}`);
  // A members-only listing is not open to visitors.
  const priv = await ok('POST', '/v1/listings', { token, body: { businessId: b.business.id, kind: 'service', name: `Members tasting ${fx.tag}`, pricingMode: 'request', primaryAction: 'request_information', visibility: 'members' } });
  await ok('POST', `/v1/listings/${priv.id}/publish`, { token, body: { publish: true } });
  assert.equal((await call('POST', `/v1/ecosystem/listings/${priv.id}/guest-inquiries`, { body: { name: 'Pat', email, message: 'Hello there', consent: true } })).status, 404);
  await ok('POST', `/v1/listings/${lst.id}/publish`, { token, body: { publish: false } });
  await ok('POST', `/v1/listings/${priv.id}/publish`, { token, body: { publish: false } });
});

test('introductions: suggestions match the API, a member asks for an introduction from a member page through a connector, it is made and accepted, and the member makes one for others', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const { a, b, c } = fx;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const lists = async (biz, tk) => ok('GET', `/v1/ecosystem/intros?businessId=${biz}`, { token: tk });
  // Suggested members are the API's matches.
  const matches = (await ok('GET', `/v1/ecosystem/matches?businessId=${b.business.id}`, { token })).matches;
  await go('/business/introductions');
  if (matches.length) { await tid('intro-match').first().waitFor(); assert.equal(await tid('intro-match').count(), matches.length); }
  else await tid('intro-no-matches').waitFor();
  // From Alpha's member page, ask for an introduction through Gamma.
  await go(`/m/${a.business.slug}`);
  await tid('member-ask-intro').click();
  await page.waitForURL('**/business/introductions**');
  await tid('intro-target-picked').filter({ hasText: a.name }).waitFor();
  await tid('intro-connector-search').fill(c.name);
  await tid('intro-connector-search-go').click();
  await tid('intro-connector-pick').filter({ hasText: c.name }).click();
  await tid('intro-connector-picked').filter({ hasText: c.name }).waitFor();
  await tid('intro-reason').fill('We bake for job sites and Alpha runs crews across Dallas every day.');
  await tid('intro-send').click();
  await tid('intros-msg').filter({ hasText: 'Request sent.' }).waitFor();
  const sent = (await lists(b.business.id, token)).sent.find(i => i.target.businessId === a.business.id);
  assert.deepEqual([sent.status, sent.connector.businessId], ['requested', c.business.id]);
  await tid('intro-row').filter({ hasText: `${b.name} to ${a.name}` }).getByText('Requested').waitFor();
  // A second open request for the same business is refused.
  assert.equal((await call('POST', '/v1/ecosystem/intros', { token, body: { businessId: b.business.id, targetBusinessId: a.business.id, reason: 'Asking a second time for the same business.' } })).status, 400);
  // Gamma makes the introduction, Alpha accepts; the member then messages Alpha from the request.
  await ok('POST', `/v1/ecosystem/intros/${sent.id}`, { token: c.user.token, body: { action: 'introduce', note: 'You two should talk.' } });
  await ok('POST', `/v1/ecosystem/intros/${sent.id}`, { token: a.user.token, body: { action: 'accept', note: 'Happy to meet.' } });
  await go('/business/introductions?tab=mine');
  const row = tid('intro-row').filter({ hasText: `${b.name} to ${a.name}` });
  await row.getByText('Accepted').waitFor();
  await row.getByText('Note from the introducer: You two should talk.').waitFor();
  await row.getByText('Reply: Happy to meet.').waitFor();
  await row.getByTestId('intro-message').click();
  await page.waitForURL('**/conversation/**');
  // Alpha asks to meet Gamma through Beta; Beta makes the introduction from the phone with a note.
  const req2 = await ok('POST', '/v1/ecosystem/intros', { token: a.user.token, body: { businessId: a.business.id, targetBusinessId: c.business.id, connectorBusinessId: b.business.id, reason: 'Roofing clients keep asking us about insurance partners.' } });
  await go('/business/introductions?tab=make');
  const mk = tid('intro-row').filter({ hasText: `${a.name} to ${c.name}` });
  await mk.getByTestId('intro-note').fill('Gamma insures half the roofers I know.');
  await mk.getByTestId('intro-make').click();
  await tid('intros-msg').filter({ hasText: 'Saved.' }).waitFor();
  const made = (await lists(a.business.id, a.user.token)).sent.find(i => i.id === req2.id);
  assert.deepEqual([made.status, made.connectorNote], ['introduced', 'Gamma insures half the roofers I know.']);
  await tid('intro-row').filter({ hasText: `${a.name} to ${c.name}` }).getByText('Introduced').waitFor();
  assert.equal(await tid('intro-row').filter({ hasText: `${a.name} to ${c.name}` }).getByTestId('intro-make').count(), 0);
});

test('member network: one-to-ones requested from a member page and accepted on a proposed time, quotes asked, answered and awarded, and a job posted and marked filled, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const { a, b, c } = fx;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const ct = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const tomorrow = ct(new Date(Date.now() + 2 * 864e5)), later = ct(new Date(Date.now() + 3 * 864e5));
  const o2os = async (biz, tk) => (await ok('GET', `/v1/network/one-to-ones?businessId=${biz}`, { token: tk })).oneToOnes;
  // Beta asks Alpha for a one-to-one from Alpha's member page with two proposed times.
  await go(`/m/${a.business.slug}`);
  await tid('member-request-o2o').click();
  await page.waitForURL('**/business/network**');
  await tid('o2o-partner-picked').filter({ hasText: a.name }).waitFor();
  await tid('o2o-date-0').fill(tomorrow); await tid('o2o-time-0').fill('10:00');
  await tid('o2o-date-1').fill(later); await tid('o2o-time-1').fill('15:30');
  await tid('o2o-where').fill('Deep Ellum coffee');
  await tid('o2o-agenda').fill('Breakfast trays for crews');
  await tid('o2o-send').click();
  await tid('network-msg').filter({ hasText: 'Saved.' }).waitFor();
  const mine = (await o2os(b.business.id, token)).find(o => o.partner.businessId === a.business.id && o.agenda === 'Breakfast trays for crews');
  assert.deepEqual([mine.status, mine.proposedTimes.length, mine.location], ['requested', 2, 'Deep Ellum coffee']);
  assert.equal(new Date(mine.proposedTimes[0]).toISOString(), `${tomorrow}T16:00:00.000Z`, "10:00 Central in December is 16:00 UTC");
  // Beta cancels it from the phone.
  await tid('o2o-row').filter({ hasText: 'Breakfast trays for crews' }).getByTestId('o2o-cancel').click();
  await tid('o2o-row').filter({ hasText: 'Breakfast trays for crews' }).getByText('Canceled').waitFor();
  assert.equal((await o2os(b.business.id, token)).find(o => o.id === mine.id).status, 'canceled');
  // Gamma asks Beta; Beta accepts the second proposed time on the phone.
  const t1 = new Date(Date.now() + 4 * 864e5).toISOString(), t2 = new Date(Date.now() + 5 * 864e5).toISOString();
  const req = await ok('POST', '/v1/network/one-to-ones', { token: c.user.token, body: { businessId: c.business.id, partnerBusinessId: b.business.id, proposedTimes: [t1, t2], agenda: 'Insurance for the bakery vans' } });
  await go('/business/network');
  const row = tid('o2o-row').filter({ hasText: 'Insurance for the bakery vans' });
  assert.equal(await row.getByTestId('o2o-accept').count(), 2);
  await row.getByTestId('o2o-accept').nth(1).click();
  await row.getByText('Accepted').waitFor();
  const acc = (await o2os(c.business.id, c.user.token)).find(o => o.id === req.id);
  assert.deepEqual([acc.status, new Date(acc.scheduledAt).getTime()], ['accepted', new Date(t2).getTime()]);

  // Quotes: Alpha asks its industry; Beta answers from the phone and Alpha awards it.
  const qa = await ok('POST', '/v1/network/quotes', { token: a.user.token, body: { businessId: a.business.id, title: `Lunch for 40 roofers ${fx.tag}`, details: 'Boxed lunches on a job site in Plano.', budgetCents: 80000 } });
  await tid('network-tab-quotes').click();
  await tid('quote-row').filter({ hasText: `Lunch for 40 roofers ${fx.tag}` }).click();
  await page.waitForURL(`**/business/quote/${qa.id}`);
  await tid('quote-price').fill('725.50');
  await tid('quote-scope').fill('Forty boxed lunches with delivery by 11 AM.');
  await tid('quote-respond-send').click();
  await tid('quote-msg').filter({ hasText: 'Saved.' }).waitFor();
  const qd = await ok('GET', `/v1/network/quotes/${qa.id}`, { token: a.user.token });
  const resp = qd.responses.find(r => r.from.businessId === b.business.id);
  assert.deepEqual([resp.amountCents, resp.status], [72550, 'submitted']);
  await ok('POST', `/v1/network/quotes/${qa.id}/award`, { token: a.user.token, body: { responseId: resp.id } });
  await go(`/business/quote/${qa.id}`);
  await tid('quote').getByText('Awarded').first().waitFor();
  await tid('quote-response').getByText('Accepted').waitFor();
  assert.equal(await tid('quote-respond').count(), 0);
  // Beta asks Gamma directly from the phone; Gamma answers; Beta awards it on the phone.
  await go('/business/network?tab=quotes');
  await tid('quote-provider-search').fill(c.name);
  await tid('quote-provider-search-go').click();
  await tid('quote-provider-pick').filter({ hasText: c.name }).click();
  await tid('quote-title').fill(`Van insurance ${fx.tag}`);
  await tid('quote-details').fill('Two delivery vans, Dallas County.');
  await tid('quote-budget').fill('1,200');
  await tid('quote-send').click();
  await tid('network-msg').filter({ hasText: 'Saved.' }).waitFor();
  const qb = (await ok('GET', `/v1/network/quotes?businessId=${b.business.id}&box=mine`, { token })).quotes.find(q => q.title === `Van insurance ${fx.tag}`);
  assert.deepEqual([qb.budgetCents, qb.direct, qb.status], [120000, true, 'open']);
  await ok('POST', `/v1/network/quotes/${qb.id}/responses`, { token: c.user.token, body: { businessId: c.business.id, amountCents: 98000, details: 'Commercial auto for two vans.' } });
  await tid('quote-row').filter({ hasText: `Van insurance ${fx.tag}` }).click();
  await tid('quote-response').filter({ hasText: '$980' }).getByTestId('quote-award').click();
  await tid('quote-msg').filter({ hasText: 'Saved.' }).waitFor();
  assert.equal((await ok('GET', `/v1/network/quotes/${qb.id}`, { token })).quote.status, 'awarded');

  // Jobs: Beta posts a job from the phone, it lists for members, and Beta marks it filled.
  await go('/business/network?tab=jobs');
  await tid('job-title').fill(`Morning baker ${fx.tag}`);
  await tid('job-kind-part_time').click();
  await tid('job-location').fill('Dallas, TX');
  await tid('job-pay').fill('$19 an hour');
  await tid('job-description').fill('Early shift shaping and baking bread for local job sites.');
  await tid('job-apply-email').fill('jobs@example.org');
  await tid('job-post').click();
  await tid('network-msg').filter({ hasText: 'Saved.' }).waitFor();
  const jobs = async () => (await ok('GET', '/v1/network/jobs', { token: a.user.token })).jobs;
  const job = (await jobs()).find(j => j.title === `Morning baker ${fx.tag}`);
  assert.deepEqual([job.kind, job.payText, job.applyEmail, job.business.id], ['part_time', '$19 an hour', 'jobs@example.org', b.business.id]);
  const jr = tid('job-row').filter({ hasText: `Morning baker ${fx.tag}` });
  await jr.getByText('Part time').waitFor();
  await jr.getByTestId('job-filled').click();
  await tid('network-msg').filter({ hasText: 'Saved.' }).waitFor();
  assert.ok(!(await jobs()).some(j => j.id === job.id));
  await tid('job-row').filter({ hasText: `Morning baker ${fx.tag}` }).waitFor({ state: 'detached' });
});

test('member network: discussions started, replied to and saved, a resource shared with its review date, Business Wanted answered and bartering accepted, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const { a, b, c } = fx;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const ct = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

  // Discussions: Beta starts one on the phone and lands on it.
  await go('/business/network?tab=discussions');
  await tid('disc-cat-marketing').click();
  await tid('disc-title').fill(`Holiday catering ideas ${fx.tag}`);
  await tid('disc-body').fill('What worked for your crews this season?');
  await tid('disc-post').click();
  await page.waitForURL('**/business/discussion/**');
  const dlist = (await ok('GET', '/v1/network/discussions', { token: c.user.token })).discussions;
  const disc = dlist.find(d => d.title === `Holiday catering ideas ${fx.tag}`);
  assert.deepEqual([disc.category, disc.body, disc.replies], ['marketing', 'What worked for your crews this season?', 0]);
  assert.ok(page.url().endsWith(`/business/discussion/${disc.id}`));
  await tid('disc-no-replies').waitFor();
  // Gamma replies through the API; Beta sees it and answers on the phone.
  await ok('POST', `/v1/network/discussions/${disc.id}/replies`, { token: c.user.token, body: { body: 'Box lunches with a sign-up sheet.' } });
  await go(`/business/discussion/${disc.id}`);
  await tid('disc-reply').filter({ hasText: 'Box lunches with a sign-up sheet.' }).waitFor();
  await tid('disc-reply-body').fill('Thanks, trying that Friday.');
  await tid('disc-reply-send').click();
  await tid('disc-msg').filter({ hasText: 'Saved.' }).waitFor();
  await tid('disc-reply').filter({ hasText: 'Thanks, trying that Friday.' }).waitFor();
  const dd = await ok('GET', `/v1/network/discussions/${disc.id}`, { token: a.user.token });
  assert.deepEqual(dd.replies.map(r => r.body), ['Box lunches with a sign-up sheet.', 'Thanks, trying that Friday.']);
  // Beta saves it; the Saved list holds it and opens it again on the phone.
  await tid('disc-save').click();
  await tid('disc-save').filter({ hasText: 'Saved' }).waitFor();
  assert.ok((await ok('GET', '/v1/ecosystem/saved', { token })).items.some(i => i.kind === 'discussion' && i.refId === disc.id));
  await go('/business/saved');
  await tid('saved-item').filter({ hasText: `Holiday catering ideas ${fx.tag}` }).click();
  await page.waitForURL(`**/business/discussion/${disc.id}`);

  // Resources: Beta shares a checklist with its source, rights and review date, then moves the review date up so it is due.
  await go('/business/network?tab=resources');
  const reviewOn = ct(new Date(Date.now() + 90 * 864e5)), dueOn = ct(new Date(Date.now() - 864e5));
  await tid('res-title').fill(`Food safety checklist ${fx.tag}`);
  await tid('res-kind-checklist').click();
  await tid('res-category').fill('Operations');
  await tid('res-url').fill('https://www.dshs.texas.gov/retail-food-establishments');
  await tid('res-description').fill('State rules for retail food.');
  await tid('res-source').fill('Texas Department of State Health Services');
  await tid('res-rights-public_domain').click();
  await tid('res-version').fill('2026');
  await tid('res-review-on').fill(reviewOn);
  await tid('res-share').click();
  await tid('network-msg').filter({ hasText: 'Saved.' }).waitFor();
  const resList = async (tk) => (await ok('GET', '/v1/network/resources', { token: tk })).resources;
  const res = (await resList(token)).find(r => r.title === `Food safety checklist ${fx.tag}`);
  assert.deepEqual([res.kind, res.category, res.source, res.usageRights, res.version, res.reviewOn, res.reviewDue, res.mine], ['checklist', 'Operations', 'Texas Department of State Health Services', 'public_domain', '2026', reviewOn, false, true]);
  assert.equal((await resList(a.user.token)).find(r => r.id === res.id).mine, false);
  const rr = tid('res-row').filter({ hasText: `Food safety checklist ${fx.tag}` });
  await rr.getByText('Public domain').waitFor();
  await rr.getByTestId('res-review').fill(dueOn);
  await rr.getByTestId('res-review-save').click();
  await tid('network-msg').filter({ hasText: 'Saved.' }).waitFor();
  const res2 = (await resList(token)).find(r => r.id === res.id);
  assert.deepEqual([res2.reviewOn, res2.reviewDue], [dueOn, true]);
  await tid('res-row').filter({ hasText: `Food safety checklist ${fx.tag}` }).getByText('Checklist · Review due').waitFor();

  // Business Wanted: Alpha posts through the API; Beta answers on the phone; Alpha accepts and the phone shows it matched.
  const wanted = await ok('POST', '/v1/network/exchange', { token: a.user.token, body: { businessId: a.business.id, kind: 'wanted', title: `Lunch for 40 roofers ${fx.tag}`, details: 'Friday crew lunch in Plano.', estimatedValueCents: 60000 } });
  await go('/business/network?tab=wanted');
  await tid('ex-row').filter({ hasText: `Lunch for 40 roofers ${fx.tag}` }).click();
  await page.waitForURL(`**/business/exchange/${wanted.id}`);
  await page.getByText('estimated value $600').waitFor();
  await tid('ex-response-text').fill('We can do sandwiches and cookies for 40.');
  await tid('ex-respond-send').click();
  await tid('ex-msg').filter({ hasText: 'Saved.' }).waitFor();
  await tid('ex-respond').waitFor({ state: 'detached' });
  const wd = await ok('GET', `/v1/network/exchange/${wanted.id}`, { token: a.user.token });
  assert.deepEqual(wd.responses.map(r => [r.business.id, r.message, r.status]), [[b.business.id, 'We can do sandwiches and cookies for 40.', 'sent']]);
  await ok('POST', `/v1/network/exchange/${wanted.id}/responses/${wd.responses[0].id}`, { token: a.user.token, body: { decision: 'accepted' } });
  await go(`/business/exchange/${wanted.id}`);
  await page.getByText('Business Wanted · Matched').waitFor();
  await tid('ex-response').getByText('Accepted').waitFor();

  // Bartering: Beta offers a trade on the phone; Gamma responds through the API; Beta accepts on the phone.
  await go('/business/network?tab=barter');
  await tid('ex-title').fill(`Bread for insurance review ${fx.tag}`);
  await tid('ex-details').fill('A month of bread for a policy review.');
  await tid('ex-offering').fill('Four loaves a week');
  await tid('ex-seeking').fill('Commercial policy review');
  await tid('ex-value').fill('150.25');
  await tid('ex-post').click();
  await tid('network-msg').filter({ hasText: 'Saved.' }).waitFor();
  const mine = (await ok('GET', `/v1/network/exchange?kind=barter&businessId=${b.business.id}`, { token })).posts.find(p => p.title === `Bread for insurance review ${fx.tag}`);
  const bd0 = await ok('GET', `/v1/network/exchange/${mine.id}`, { token });
  assert.deepEqual([bd0.post.kind, bd0.post.offering, bd0.post.seeking, bd0.post.estimatedValueCents, bd0.post.status, bd0.post.owner], ['barter', 'Four loaves a week', 'Commercial policy review', 15025, 'open', true]);
  await ok('POST', `/v1/network/exchange/${mine.id}/responses`, { token: c.user.token, body: { businessId: c.business.id, message: 'Happy to review your policy for bread.' } });
  await tid('ex-row').filter({ hasText: `Bread for insurance review ${fx.tag}` }).click();
  await page.waitForURL(`**/business/exchange/${mine.id}`);
  await tid('ex-offering-text').filter({ hasText: 'Offering: Four loaves a week' }).waitFor();
  await tid('ex-respond').waitFor({ state: 'detached' });
  await tid('ex-response').filter({ hasText: 'Happy to review your policy for bread.' }).getByTestId('ex-accept').click();
  await tid('ex-msg').filter({ hasText: 'Saved.' }).waitFor();
  const bd = await ok('GET', `/v1/network/exchange/${mine.id}`, { token });
  assert.deepEqual([bd.post.status, bd.responses[0].status, bd.responses[0].business.id], ['matched', 'accepted', c.business.id]);
  await tid('ex-accept').waitFor({ state: 'detached' });
  // A matched post leaves the open list.
  await go('/business/network?tab=barter');
  await tid('ex-row').filter({ hasText: `Bread for insurance review ${fx.tag}` }).waitFor({ state: 'detached' });
});

test('notice links: a message notice opens the conversation and a moderation notice opens the appeal, which files once, matching the API and database', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const { a, b } = fx;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const notes = async () => (await ok('GET', '/v1/notifications?limit=100', { token })).notifications;
  // Alpha writes to Beta; the notice links /portal/messages?id=<conversation> and opens that conversation on the phone.
  const conv = await ok('POST', '/v1/network/message-business', { token: a.user.token, body: { businessId: b.business.id } });
  await ok('POST', `/v1/messages/conversations/${conv.id}/messages`, { token: a.user.token, body: { body: `Notice link check ${fx.tag}` } });
  const mn = (await notes()).find(n => n.event === 'message.new' && n.link === `/portal/messages?id=${conv.id}`);
  assert.ok(mn, 'message notice links the conversation');
  await go('/business/notifications');
  await tid('notification-row').filter({ hasText: mn.title }).first().click();
  await page.waitForURL(`**/conversation/${conv.id}`);
  await page.getByText(`Notice link check ${fx.tag}`).waitFor();

  // A moderator warns Beta about a post; the notice links /portal/appeal/<action id>.
  const post = await ok('POST', '/v1/social/posts', { token, body: { kind: 'text', body: `Appeal check post ${fx.tag}`, businessId: b.business.id, visibility: 'public' } });
  const act = await ok('POST', '/v1/moderation/actions', { token: fx.admin.token, body: { targetType: 'post', targetId: post.id, action: 'warn', reason: 'Please keep posts about your business.' } });
  const an = (await notes()).find(n => n.event === 'moderation.decision' && n.link === `/portal/appeal/${act.actionId}`);
  assert.ok(an, 'moderation notice links the appeal page');
  await go('/business/notifications');
  await tid('notification-row').filter({ hasText: 'A moderator took action on your content' }).first().click();
  await page.waitForURL(`**/business/appeal/${act.actionId}`);
  assert.equal(await tid('appeal-send').isDisabled(), true, 'a statement under 10 characters cannot be sent');
  await tid('appeal-statement').fill('The post is about our bakery catering for job sites.');
  await tid('appeal-send').click();
  await tid('appeal-done').filter({ hasText: 'Your appeal is filed.' }).waitFor();
  const OWNER_DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const row = execFileSync('psql', [OWNER_DB, '-qtAX', '-c', `select user_id || '|' || status || '|' || statement from moderation_appeals where action_id = '${act.actionId}'`]).toString().trim();
  assert.equal(row, `${b.user.id}|open|The post is about our bakery catering for job sites.`);
  // A second appeal on the same decision is refused and the phone says it is already filed.
  await go(`/business/appeal/${act.actionId}`);
  await tid('appeal-statement').fill('Filing a second time to check the answer.');
  await tid('appeal-send').click();
  await tid('appeal-done').filter({ hasText: 'You already filed an appeal on this decision.' }).waitFor();
  assert.equal(execFileSync('psql', [OWNER_DB, '-qtAX', '-c', `select count(*) from moderation_appeals where action_id = '${act.actionId}'`]).toString().trim(), '1');
  await tid('appeal-back').click();
  await page.waitForURL('**/business/notifications');
});

test('classroom: a course created on the phone, built, approved and completed with a scored quiz and certificate, levels shown, and mentorship asked, accepted and given a milestone, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const { a, c } = fx;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const pts0 = await ok('GET', '/v1/classroom/points/me', { token });
  await go('/business/classroom');
  await tid('classroom-level').filter({ hasText: `Your points: ${pts0.points} · Level ${pts0.level} · ${pts0.levelName}` }).waitFor();

  // Website RR-179: Courses I teach asks Beta to apply first; Beta applies to teach on the phone with a credential, the office approves the
  // Grant writing category (on the website, here through the API), and the phone shows the result.
  await tid('classroom-tab-mine').click();
  await tid('teach-first').waitFor();
  assert.equal(await tid('course-form').count(), 0);
  await tid('teach-first-apply').click();
  await tid('teach-how').getByTestId('teach-step').nth(3).waitFor();
  await tid('teach-name').fill(`Beta Teacher ${fx.tag}`);
  await tid('teach-bio').fill('Owner of a member business who has written grant applications for ten years.');
  await tid('teach-exp').fill('Wrote and won city and foundation grants for small businesses in Dallas.');
  await tid('teach-cat-grants').click();
  await tid('teach-cat-wellbeing').click();
  await tid('teach-disclosure').fill('My business sells grant writing services.');
  await tid('teach-cred-label').first().fill('Grant Professional Certified');
  await tid('teach-cred-issuer').first().fill('Grant Professionals Certification Institute');
  await tid('teach-send').click();
  await tid('teach-msg').filter({ hasText: 'Application sent to the education office.' }).waitFor();
  await tid('teach-status').filter({ hasText: 'With the education office' }).waitFor();
  const ins = await ok('GET', '/v1/classroom/instructor/me', { token });
  assert.deepEqual([ins.profile.displayName, ins.profile.teachingAs, [...ins.profile.categories].sort(), ins.profile.status, ins.profile.disclosure, ins.profile.credentials.map(x => [x.label, x.issuer, x.status])],
    [`Beta Teacher ${fx.tag}`, 'self', ['grants', 'wellbeing'], 'submitted', 'My business sells grant writing services.', [['Grant Professional Certified', 'Grant Professionals Certification Institute', 'listed']]]);
  await ok('POST', `/v1/classroom/instructors/${ins.profile.id}/review`, { token: fx.admin.token, body: { decision: 'approve', categories: ['grants'], credentialChecks: { [ins.profile.credentials[0].id]: 'checked' } } });
  await go('/business/classroom?tab=teach');
  await tid('teach-status').filter({ hasText: 'Approved to teach' }).getByText('Approved to teach: Grant writing').waitFor();
  await tid('teach-cred').filter({ hasText: 'Grant Professional Certified · Checked' }).waitFor();
  await tid('teach-create').click();

  // Beta creates a course on the phone and builds it, only in the category the office approved.
  await tid('course-form').waitFor();
  assert.deepEqual(await tid('course-form').locator('[data-testid^="course-cat-"]').evaluateAll(els => els.map(e => e.getAttribute('data-testid'))), ['course-cat-grants']);
  await tid('course-title').fill(`Grant basics ${fx.tag}`);
  await tid('course-summary').fill('How to find and prepare grant applications.');
  await tid('course-cat-grants').click();
  await tid('course-create').click();
  await page.waitForURL('**/business/course/**');
  const courseId = page.url().split('/business/course/')[1].split(/[?#]/)[0];
  let cd = await ok('GET', `/v1/classroom/courses/${courseId}`, { token });
  assert.deepEqual([cd.course.title, cd.course.category, cd.course.status, cd.course.editor, cd.course.minLevel], [`Grant basics ${fx.tag}`, 'grants', 'draft', true, 1]);
  await page.getByText('Grant writing · Draft').waitFor();
  await tid('course-teacher-line').filter({ hasText: `Taught by Beta Teacher ${fx.tag}` }).waitFor();
  await tid('course-teacher-panel').getByTestId('teacher-credential').filter({ hasText: 'Grant Professional Certified, Grant Professionals Certification Institute · checked by THE NET' }).waitFor();
  await tid('teacher-disclosure').filter({ hasText: 'Disclosure. My business sells grant writing services.' }).waitFor();
  await tid('module-title').fill('Getting started');
  await tid('module-add').click();
  await tid('course-msg').filter({ hasText: 'Saved.' }).waitFor();
  const mod = tid('module').filter({ hasText: 'Getting started' });
  await mod.getByTestId('lesson-title').fill('Welcome');
  await mod.getByTestId('lesson-body').fill('Grants are funds you do not repay.');
  await mod.getByTestId('lesson-add').click();
  await mod.getByTestId('lesson').filter({ hasText: 'Welcome' }).waitFor();
  await mod.getByTestId('lesson-title').fill('Where to look');
  await mod.getByTestId('lesson-kind-video').click();
  assert.equal(await mod.getByTestId('lesson-add').isDisabled(), true, 'a video needs its https link');
  await mod.getByTestId('lesson-media-url').fill('https://www.grants.gov/learn-grants');
  await mod.getByTestId('lesson-add').click();
  await mod.getByTestId('lesson').filter({ hasText: 'Where to look' }).waitFor();
  cd = await ok('GET', `/v1/classroom/courses/${courseId}`, { token });
  assert.deepEqual(cd.modules[0].lessons.map(l => [l.title, l.kind, l.body, l.mediaUrl]).sort(), [['Welcome', 'text', 'Grants are funds you do not repay.', null], ['Where to look', 'video', null, 'https://www.grants.gov/learn-grants']].sort());
  // The quiz is typed on screen (website RR-179 quiz builder): the question, its answers under it, a * in front of the right one.
  await mod.getByTestId('lesson-title').fill('Check yourself');
  await mod.getByTestId('lesson-kind-quiz').click();
  await mod.getByTestId('quiz-help').filter({ hasText: 'Put a * in front of the right answer.' }).waitFor();
  assert.equal(await mod.getByTestId('lesson-add').isDisabled(), true, 'a quiz needs its questions');
  await mod.getByTestId('lesson-quiz-text').fill('Do grants need to be repaid?\nYes\n*No');
  await mod.getByTestId('lesson-add').click();
  await mod.getByTestId('lesson').filter({ hasText: 'Check yourself' }).waitFor();
  // A live class links a coming event from Events; learners see it on the course.
  await tid('course-live-event').first().click();
  await tid('course-live-save').click();
  await tid('course-live-msg').filter({ hasText: 'Live class linked.' }).waitFor();
  const live = (await ok('GET', `/v1/classroom/courses/${courseId}`, { token })).course.liveClass;
  assert.ok(live && live.eventId, 'live class saved');
  await tid('course-live').filter({ hasText: `Live class. ${live.title}` }).waitFor();
  // Beta confirms the four statements and sends the course for approval; the office publishes it.
  assert.equal(await tid('course-send-approval').isDisabled(), true, 'four statements first');
  for (const k of ['ownMaterial', 'educationOnly', 'noPromises', 'disclosureCurrent']) await tid(`course-confirm-${k}`).click();
  await tid('course-send-approval').click();
  await tid('course-msg').filter({ hasText: 'Course sent to the education office for review.' }).waitFor();
  await tid('course-attested').waitFor();
  await page.getByText('Grant writing · Waiting for approval').waitFor();
  const pend = await ok('GET', `/v1/classroom/courses/${courseId}`, { token });
  assert.equal(pend.course.status, 'pending'); assert.ok(pend.course.attestedAt);
  const qz = pend.modules[0].lessons.find(l => l.title === 'Check yourself');
  assert.deepEqual([qz.kind, qz.questions.map(q => [q.prompt, q.options])], ['quiz', [['Do grants need to be repaid?', ['Yes', 'No']]]]);
  await ok('POST', `/v1/classroom/courses/${courseId}/status`, { token: fx.admin.token, body: { status: 'published' } });

  // The published notice opens the course on the phone.
  const note = (await ok('GET', '/v1/notifications?limit=100', { token })).notifications.find(n => n.link === `/portal/classroom?id=${courseId}`);
  assert.ok(note, 'course published notice links the course');
  await go('/business/notifications');
  await tid('notification-row').filter({ hasText: note.title }).first().click();
  await page.waitForURL(`**/business/course/${courseId}`);
  await page.getByText('Grant writing · Published').waitFor();

  // Beta completes the lessons; a wrong quiz answer is scored and refused, the right one completes the course with a certificate.
  for (const title of ['Welcome', 'Where to look']) {
    await tid('lesson').filter({ hasText: title }).getByTestId('lesson-complete').click();
    await tid('course-msg').filter({ hasText: 'Lesson completed.' }).waitFor();
    await tid('lesson').filter({ hasText: title }).getByTestId('lesson-complete').waitFor({ state: 'detached' });
  }
  const quiz = tid('lesson').filter({ hasText: 'Check yourself' });
  assert.equal(await quiz.getByTestId('lesson-complete').isDisabled(), true, 'every question needs an answer');
  await quiz.getByTestId('quiz-option').filter({ hasText: 'Yes' }).click();
  await quiz.getByTestId('lesson-complete').click();
  await tid('course-msg').filter({ hasText: 'Score 0%. You need 70% to pass. Try again.' }).waitFor();
  await quiz.getByTestId('quiz-option').filter({ hasText: 'No' }).click();
  await quiz.getByTestId('lesson-complete').click();
  await tid('course-msg').filter({ hasText: 'Course completed. Certificate NET-C-' }).waitFor();
  cd = await ok('GET', `/v1/classroom/courses/${courseId}`, { token });
  assert.ok(/^NET-C-\d{4}-\d{6}$/.test(cd.certificate.number));
  assert.equal(cd.modules[0].lessons.find(l => l.title === 'Check yourself').quizScore, 100);
  await tid('course-cert').filter({ hasText: `Certificate ${cd.certificate.number}` }).waitFor();
  const check = await ok('GET', `/v1/classroom/certificates/${cd.certificate.number}`, {});
  assert.equal(check.certificate.course, `Grant basics ${fx.tag}`);
  const pts1 = await ok('GET', '/v1/classroom/points/me', { token });
  await go('/business/classroom');
  await tid('classroom-level').filter({ hasText: `Your points: ${pts1.points} · Level ${pts1.level} · ${pts1.levelName}` }).waitFor();
  await tid('course-row').filter({ hasText: `Grant basics ${fx.tag}` }).getByText('3 done of 3').waitFor();

  // Levels list the office's levels and point rules.
  const lv = await ok('GET', '/v1/classroom/levels', { token });
  await tid('classroom-tab-levels').click();
  await tid('level-row').nth(lv.levels.length - 1).waitFor();
  assert.equal(await tid('level-row').count(), lv.levels.length);
  assert.equal(await tid('rule-row').count(), lv.rules.length);
  await tid('rule-row').filter({ hasText: 'Lesson completed: 2 points, up to 40 a day' }).waitFor();

  // Mentorship: Gamma offers to mentor; Beta asks from the phone. Beta offers to mentor; Alpha asks; Beta accepts and adds a milestone.
  await ok('PUT', '/v1/classroom/mentor-profile', { token: c.user.token, body: { topics: 'Insurance for small contractors', capacity: 2, accepting: true } });
  await tid('classroom-tab-mentors').click();
  const gm = tid('mentor-row').filter({ hasText: 'Insurance for small contractors' });
  await gm.getByTestId('mentor-goals').fill('Choosing liability coverage');
  await gm.getByTestId('mentor-ask').click();
  await tid('classroom-msg').filter({ hasText: 'Saved.' }).waitFor();
  const gms = (await ok('GET', '/v1/classroom/mentorships', { token: c.user.token })).mentorships;
  assert.ok(gms.some(m => m.role === 'mentor' && m.goals === 'Choosing liability coverage' && m.status === 'requested'));
  await tid('mentor-topics').fill('Running a bakery for catering');
  await tid('mentor-capacity').fill('3');
  await tid('mentor-save').click();
  await tid('classroom-msg').filter({ hasText: 'Saved.' }).waitFor();
  const bm = (await ok('GET', '/v1/classroom/mentors', { token: a.user.token })).mentors.find(m => m.topics === 'Running a bakery for catering');
  assert.equal(bm.openSlots, 3);
  await ok('POST', '/v1/classroom/mentorships', { token: a.user.token, body: { mentorUserId: bm.userId, goals: 'Feeding crews on job sites' } });
  await go('/business/classroom?tab=mentors');
  const row = tid('mentorship-row').filter({ hasText: 'Feeding crews on job sites' });
  await row.getByText('Requested · your role: mentor').waitFor();
  await row.getByTestId('mentorship-accept').click();
  await tid('classroom-msg').filter({ hasText: 'Saved.' }).waitFor();
  await row.getByTestId('milestone-title').fill('Price a crew lunch');
  await row.getByTestId('milestone-add').click();
  await row.getByTestId('milestone').filter({ hasText: 'Open · Price a crew lunch' }).waitFor();
  const am = (await ok('GET', '/v1/classroom/mentorships', { token: a.user.token })).mentorships.find(m => m.goals === 'Feeding crews on job sites');
  assert.deepEqual([am.status, am.role, am.milestones], ['active', 'mentee', [{ title: 'Price a crew lunch', done: false }]]);
});

test('government bids: an opportunity added on the phone with Central times, checklist and status updated, an award needs its amount, totals and sources shown, and other businesses cannot read it, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const { a, b } = fx;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const ct = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const dueD = ct(new Date(Date.now() + 5 * 864e5)), qD = ct(new Date(Date.now() + 3 * 864e5));
  const list = async () => (await ok('GET', `/v1/ecosystem/bids?businessId=${b.business.id}`, { token })).bids;
  const before = await list();
  await go('/business/bids?tab=add');
  await tid('bid-title').fill(`Concessions at the convention center ${fx.tag}`);
  await tid('bid-agency').fill('City of Dallas');
  await tid('bid-level-city').click();
  await tid('bid-sol').fill('BV26-00123');
  await tid('bid-naics').fill('7');
  assert.equal(await tid('bid-save').isDisabled(), true, 'NAICS needs 2 to 6 digits');
  await tid('bid-naics').fill('722320');
  await tid('bid-set-hub_texas').click();
  await tid('bid-due-date').fill(dueD); await tid('bid-due-time').fill('14:00');
  await tid('bid-q-date').fill(qD);
  await tid('bid-url').fill('https://dallascityhall.com/departments/procurement');
  await tid('bid-est').fill('250000.50');
  await tid('bid-notes').fill('Pre-bid meeting on site.');
  await tid('bid-save').click();
  await tid('bids-msg').filter({ hasText: 'Saved.' }).waitFor();
  const bid = (await list()).find(x => x.title === `Concessions at the convention center ${fx.tag}`);
  assert.deepEqual([bid.agency, bid.level, bid.solicitationNo, bid.naics, bid.setAside, bid.sourceUrl, bid.estValueCents, bid.notes, bid.status],
    ['City of Dallas', 'city', 'BV26-00123', '722320', 'hub_texas', 'https://dallascityhall.com/departments/procurement', 25000050, 'Pre-bid meeting on site.', 'watching']);
  // 14:00 Central in December is 20:00 UTC; a questions date with no time is taken as 17:00 Central.
  assert.equal(new Date(bid.dueAt).toISOString(), `${dueD}T20:00:00.000Z`);
  assert.equal(new Date(bid.questionsDueAt).toISOString(), `${qD}T23:00:00.000Z`);
  const openN = before.filter(x => ['watching', 'preparing'].includes(x.status)).length + 1;
  await tid('bids-stat-open').filter({ hasText: `Open pursuits: ${openN}` }).waitFor();
  const row = tid('bid-row').filter({ hasText: `Concessions at the convention center ${fx.tag}` });
  await row.getByTestId('bid-meta').filter({ hasText: 'City of Dallas · City · BV26-00123 · NAICS 722320 · Texas HUB' }).waitFor();
  await row.getByTestId('bid-dates').filter({ hasText: 'estimated $250,000.50' }).waitFor();
  // Two checklist items and Preparing.
  const items = bid.checklist.map(x => x.label);
  await row.getByTestId('bid-check').filter({ hasText: items[1] }).click();
  await row.getByTestId('bid-check').filter({ hasText: items[2] }).click();
  await row.getByTestId('bid-status-preparing').click();
  await row.getByTestId('bid-update').click();
  await tid('bids-msg').filter({ hasText: 'Saved.' }).waitFor();
  let now = (await list()).find(x => x.id === bid.id);
  assert.deepEqual([now.status, now.checklist.filter(x => x.done).map(x => x.label)], ['preparing', [items[1], items[2]]]);
  // Awarded without an amount is refused with the API's words; with the amount it closes the pursuit.
  await row.getByTestId('bid-status-awarded').click();
  await row.getByTestId('bid-update').click();
  await tid('bids-msg').filter({ hasText: 'Enter the award amount to mark a bid awarded.' }).waitFor();
  await row.getByTestId('bid-award').fill('240000');
  await row.getByTestId('bid-update').click();
  await tid('bids-msg').filter({ hasText: 'Saved.' }).waitFor();
  now = (await list()).find(x => x.id === bid.id);
  assert.deepEqual([now.status, now.awardValueCents, now.checklist.filter(x => x.done).length], ['awarded', 24000000, 2]);
  const won = (await list()).filter(x => x.status === 'awarded');
  await tid('bids-stat-won').filter({ hasText: `Awarded: ${won.length}` }).waitFor();
  const total = won.reduce((s, x) => s + (x.awardValueCents ?? 0), 0);
  await tid('bids-stat-value').filter({ hasText: `$${(total / 100).toLocaleString('en-US')}` }).waitFor();
  await tid('bids-tab-closed').click();
  await tid('bid-row').filter({ hasText: `Concessions at the convention center ${fx.tag}` }).getByText('awarded $240,000').waitFor();
  await tid('bids-tab-sources').click();
  assert.equal(await tid('bid-source-open').count(), 6);
  // Bids are private to the business.
  const other = await call('GET', `/v1/ecosystem/bids?businessId=${b.business.id}`, { token: a.user.token });
  assert.ok(other.status >= 400, `another business reads bids: ${other.status}`);
});

test('my posts: drafts edited and published, a scheduled post moved in Central time, a published post edited and removed, and a moderator removal shown with its reason, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const { b } = fx;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const ct = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const mine = async (st = 'all') => (await ok('GET', `/v1/social/posts/mine?status=${st}&limit=50`, { token })).posts;
  const mk = (body, extra) => ok('POST', '/v1/social/posts', { token, body: { kind: 'text', body, businessId: b.business.id, ...extra } });
  const d1 = ct(new Date(Date.now() + 2 * 864e5)), d2 = ct(new Date(Date.now() + 3 * 864e5));
  const draft = await mk(`Draft for my posts ${fx.tag}`, { action: 'draft', visibility: 'members' });
  const sched = await mk(`Scheduled for my posts ${fx.tag}`, { action: 'schedule', visibility: 'members', scheduledAt: `${d1}T15:00:00.000Z` });
  const pub = await mk(`Published for my posts ${fx.tag}`, { visibility: 'public' });
  const gone = await mk(`Moderated for my posts ${fx.tag}`, { visibility: 'public' });
  await ok('POST', '/v1/moderation/actions', { token: fx.admin.token, body: { targetType: 'post', targetId: gone.id, action: 'remove', reason: 'Off-topic sales pitch.' } });

  // Drafts: edit the text and audience, then publish.
  await go('/business/my-posts?status=draft');
  let card = tid('my-post').filter({ hasText: `Draft for my posts ${fx.tag}` });
  await card.getByText('Draft · Members · Not published').waitFor();
  await card.getByTestId('my-post-edit').click();
  card = tid('my-post').filter({ has: page.getByTestId('my-post-body') });
  await card.getByTestId('my-post-body').fill(`Draft edited on the phone ${fx.tag}`);
  await card.getByTestId('my-post-vis-public').click();
  await card.getByTestId('my-post-save').click();
  await tid('my-posts-msg').filter({ hasText: 'Saved.' }).waitFor();
  let d = (await mine('draft')).find(p => p.id === draft.id);
  assert.deepEqual([d.body, d.visibility, d.status], [`Draft edited on the phone ${fx.tag}`, 'public', 'draft']);
  await tid('my-post').filter({ hasText: `Draft edited on the phone ${fx.tag}` }).getByTestId('my-post-publish').click();
  await tid('my-posts-msg').filter({ hasText: 'Saved.' }).waitFor();
  d = (await mine()).find(p => p.id === draft.id);
  assert.deepEqual([d.status, d.visibility, d.body], ['published', 'public', `Draft edited on the phone ${fx.tag}`]);
  await tid('my-post').filter({ hasText: `Draft edited on the phone ${fx.tag}` }).waitFor({ state: 'detached' });

  // Scheduled: the edit form opens on the saved Central time; moving it to 10:30 Central saves 16:30 UTC.
  await tid('my-posts-scheduled').click();
  card = tid('my-post').filter({ hasText: `Scheduled for my posts ${fx.tag}` });
  await card.getByTestId('my-post-edit').click();
  card = tid('my-post').filter({ has: page.getByTestId('my-post-date') });
  assert.equal(await card.getByTestId('my-post-date').inputValue(), d1);
  assert.equal(await card.getByTestId('my-post-time').inputValue(), '09:00');
  await card.getByTestId('my-post-date').fill(d2);
  await card.getByTestId('my-post-time').fill('10:30');
  await card.getByTestId('my-post-save').click();
  await tid('my-posts-msg').filter({ hasText: 'Saved.' }).waitFor();
  const s = (await mine('scheduled')).find(p => p.id === sched.id);
  assert.deepEqual([s.status, new Date(s.scheduledAt).toISOString()], ['scheduled', `${d2}T16:30:00.000Z`]);

  // Published: edit marks it edited; removing it takes it out of the list for good.
  await tid('my-posts-published').click();
  card = tid('my-post').filter({ hasText: `Published for my posts ${fx.tag}` });
  await card.getByTestId('my-post-counts').filter({ hasText: '0 likes · 0 comments · 0 reposts' }).waitFor();
  await card.getByTestId('my-post-edit').click();
  card = tid('my-post').filter({ has: page.getByTestId('my-post-body') });
  await card.getByTestId('my-post-body').fill(`Published and edited ${fx.tag}`);
  await card.getByTestId('my-post-save').click();
  await tid('my-posts-msg').filter({ hasText: 'Saved.' }).waitFor();
  card = tid('my-post').filter({ hasText: `Published and edited ${fx.tag}` });
  await card.getByText(/ · Edited$/).waitFor();
  const pv = (await mine('published')).find(p => p.id === pub.id);
  assert.ok(pv.editedAt && pv.body === `Published and edited ${fx.tag}` && pv.visibility === 'public');
  await card.getByTestId('my-post-remove').click();
  await card.getByTestId('my-post-remove-yes').click();
  await tid('my-posts-msg').filter({ hasText: 'Saved.' }).waitFor();
  assert.ok(!(await mine()).some(p => p.id === pub.id));
  assert.equal((await call('GET', `/v1/social/posts/${pub.id}`, {})).status, 404);

  // Removed by a moderator: the reason shows and there is no Edit.
  await tid('my-posts-removed').click();
  card = tid('my-post').filter({ hasText: `Moderated for my posts ${fx.tag}` });
  await card.getByTestId('my-post-removed').filter({ hasText: 'Removed: Off-topic sales pitch.' }).waitFor();
  assert.equal(await card.getByTestId('my-post-edit').count(), 0);
  const r = (await mine('removed')).find(p => p.id === gone.id);
  assert.deepEqual([r.removedReason, r.canEdit], ['Off-topic sales pitch.', false]);
});

test('collaboration rooms: a project room opened on the phone, a post kept encrypted and read back, another member joins, a pairing room and an invite-only room stay hidden from other members, and leaving takes the member out, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const { a, c } = fx;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const name = `Phone room ${fx.tag}`;

  // Open a project room from the phone; the creator becomes its host and lands in the room.
  await go('/business');
  await tid('menu-rooms').click();
  await tid('rooms').waitFor();
  await tid('room-name').fill(name);
  await tid('room-kind-project').click();
  await tid('room-purpose').fill('Joint bid on a county building project.');
  // Click test P3-M02: Any member can join starts off, as on the website, so this open room is chosen on purpose.
  await tid('room-open').click();
  await tid('room-create').click();
  await page.waitForURL(/\/business\/room\//);
  const roomId = page.url().split('/business/room/')[1].split(/[?#]/)[0];
  await tid('room-no-posts').waitFor();
  let list = (await ok('GET', '/v1/spotlight/rooms', { token })).rooms;
  let row = list.find(r => r.id === roomId);
  assert.deepEqual([row.name, row.kind, row.description, row.joined, row.openToJoin, row.members], [name, 'project', 'Joint bid on a county building project.', true, true, 1]);

  // A post from the phone is stored encrypted and reads back through the API.
  await tid('room-post-body').fill(`First note in the room ${fx.tag}`);
  await tid('room-post-send').click();
  await tid('room-post').filter({ hasText: `First note in the room ${fx.tag}` }).waitFor();
  let d = await ok('GET', `/v1/spotlight/rooms/${roomId}`, { token });
  assert.equal(d.posts.at(-1).body, `First note in the room ${fx.tag}`);
  const enc = execFileSync('psql', [process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev', '-qtAX', '-c', `select body_enc from collab_room_posts where room_id = '${roomId}'`], { encoding: 'utf8' }).trim();
  assert.ok(enc && !enc.includes('First note'), 'room post body is stored encrypted');

  // Gamma cannot read the room before joining; Alpha joins through the API and shows in the phone's member list.
  assert.equal((await call('GET', `/v1/spotlight/rooms/${roomId}`, { token: c.user.token })).status, 403);
  await ok('POST', `/v1/spotlight/rooms/${roomId}/join`, { token: a.user.token, body: { businessId: a.business.id } });
  await page.reload(); await page.waitForLoadState('networkidle');
  await tid('room-member').filter({ hasText: a.name }).waitFor();
  assert.equal(await tid('room-member').count(), 2);
  await tid('room-member').first().filter({ hasText: 'Host' }).waitFor();

  // Monthly pairings: the administrator pairs listed businesses; each pair gets an invite-only room. Beta sees its pairing and opens the room; a member outside the pair cannot join or read it and does not see it listed.
  // The pairing order is random, so with an odd number of listed businesses Beta can sit a month out; the next month is generated then.
  let pr;
  for (let i = 0; i < 6 && !pr; i++) {
    const d0 = new Date(); d0.setUTCDate(15); d0.setUTCMonth(d0.getUTCMonth() + i);
    const mon = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' }).format(d0).slice(0, 7);
    await ok('POST', '/v1/spotlight/pairings/generate', { token: fx.admin.token, body: { month: mon } });
    pr = (await ok('GET', `/v1/spotlight/pairings?businessId=${fx.b.business.id}`, { token })).pairings.find(p => String(p.month).startsWith(mon));
  }
  assert.ok(pr && pr.roomId, 'Beta has a pairing');
  const outsider = pr.partner.name === a.name ? c : a;
  // A room outside a member's reach answers 404 (hidden), the same for join and read, and is not listed.
  const hidden = async (id, tok) => {
    assert.equal((await call('POST', `/v1/spotlight/rooms/${id}/join`, { token: tok, body: {} })).status, 404);
    assert.equal((await call('GET', `/v1/spotlight/rooms/${id}`, { token: tok })).status, 404);
    assert.ok(!(await ok('GET', '/v1/spotlight/rooms', { token: tok })).rooms.some(r => r.id === id));
  };
  await hidden(pr.roomId, outsider.user.token);

  // A member opens an invite-only room from the phone (website RR-78 fix): Beta is its host and other members cannot see or join it.
  await go('/business/rooms');
  await tid('room-name').fill(`Invite only ${fx.tag}`);
  await tid('room-create').click();
  await page.waitForURL(/\/business\/room\//);
  const closedId = page.url().split('/business/room/')[1].split(/[?#]/)[0];
  await tid('room-member').filter({ hasText: 'Host' }).waitFor();
  row = (await ok('GET', '/v1/spotlight/rooms', { token })).rooms.find(r => r.id === closedId);
  assert.deepEqual([row.name, row.openToJoin, row.joined, row.members], [`Invite only ${fx.tag}`, false, true, 1]);
  await hidden(closedId, c.user.token);
  await hidden(closedId, a.user.token);
  await go('/business/rooms');
  const pcard = tid('pairing-row').filter({ hasText: pr.partner.name });
  await pcard.waitFor();
  await pcard.getByTestId('pairing-open').click();
  await page.waitForURL(new RegExp(`/business/room/${pr.roomId}`));
  await tid('room-member').filter({ hasText: pr.partner.name }).first().waitFor();
  await go('/business/rooms');

  // Beta leaves from the phone and the room offers Join again.
  await tid('room-row').filter({ hasText: name }).click();
  await page.waitForURL(new RegExp(`/business/room/${roomId}`));
  await tid('room-leave').click();
  await page.waitForURL(/\/business\/rooms$/);
  list = (await ok('GET', '/v1/spotlight/rooms', { token })).rooms;
  row = list.find(r => r.id === roomId);
  // Alpha is still in the room: the count is 1 for Beta outside the room (website RR-82, 0077) and for Alpha inside it.
  assert.deepEqual([row.joined, row.members], [false, 1]);
  assert.deepEqual((await ok('GET', '/v1/spotlight/rooms', { token: a.user.token })).rooms.filter(r => r.id === roomId).map(r => [r.joined, r.members]), [[true, 1]]);
  assert.equal((await call('GET', `/v1/spotlight/rooms/${roomId}`, { token })).status, 403);
  await tid('room-row').filter({ hasText: name }).getByTestId('room-join').waitFor();
});

test('CRM segments and deals: a tag and source search saved as a segment and reopened from a link, a duplicate name refused, a deal added with its contact and moved to lost with a reason and to won, and the notice links of the website open the same screens, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const biz = fx.b.business.id; const base = `/v1/crm/${biz}`;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const tg = 'seg' + fx.tag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(-10);
  const mk = (firstName, source) => ok('POST', `${base}/contacts`, { token, body: { firstName, lastName: 'Segment', email: `${firstName.toLowerCase()}.${tg}@example.com`, source, tags: [tg] } }).then(r => r.contact);
  const ev = await mk('Evelyn', 'event');
  const man = await mk('Manny', 'manual');

  // Contacts: filter by tag and source on the phone, then save the search as a segment.
  await go('/business/crm');
  await tid('crm-filters').click();
  await tid('crm-tag').fill(tg);
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="crm-contact"]').length === 2);
  await tid('crm-contact').filter({ hasText: 'Manny Segment' }).waitFor();
  await tid('crm-contact').filter({ hasText: 'Evelyn Segment' }).waitFor();
  await tid('crm-source-event').click();
  await tid('crm-contact').filter({ hasText: 'Manny Segment' }).waitFor({ state: 'detached' });
  assert.equal(await tid('crm-contact').count(), 1);
  await tid('segment-name').fill(`Event guests ${fx.tag}`);
  await tid('segment-save').click();
  await tid('crm-result').filter({ hasText: 'Segment saved.' }).waitFor();
  let segs = (await ok('GET', `${base}/segments`, { token })).segments;
  const seg = segs.find(x => x.name === `Event guests ${fx.tag}`);
  assert.deepEqual([seg.filter, seg.contactCount], [{ tag: tg, source: 'event' }, 1]);
  await tid('segment-active').filter({ hasText: `Showing segment Event guests ${fx.tag}: tag ${tg}, source Event` }).waitFor();
  await tid('segment-chip').filter({ hasText: `Event guests ${fx.tag} (1)` }).waitFor();
  assert.deepEqual(await tid('crm-contact').allInnerTexts().then(x => x.map(s => s.split('\n')[0])), ['Evelyn Segment']);

  // The same name again is refused with the member's wording.
  await tid('segment-all').click();
  if (!(await tid('crm-tag').count())) await tid('crm-filters').click();
  await tid('crm-tag').fill(tg);
  await tid('segment-name').fill(`event guests ${fx.tag}`);
  await tid('segment-save').click();
  await tid('crm-result').filter({ hasText: 'A segment with that name already exists.' }).waitFor();

  // A website link to the segment opens it on the phone; deleting it removes it from the API.
  await go(`/business/crm?segment=${seg.id}`);
  await tid('segment-active').waitFor();
  assert.equal(await tid('crm-contact').count(), 1);
  await tid('segment-delete').click();
  await tid('crm-result').filter({ hasText: 'Segment deleted.' }).waitFor();
  segs = (await ok('GET', `${base}/segments`, { token })).segments;
  assert.ok(!segs.some(x => x.id === seg.id));

  // An older notice link with a search opens the CRM with the search filled in.
  await go(`/business/crm?q=${encodeURIComponent(man.email)}`);
  assert.equal(await tid('crm-search').inputValue(), man.email);
  await tid('crm-contact').filter({ hasText: 'Manny Segment' }).waitFor();
  assert.equal(await tid('crm-contact').count(), 1);

  // Deals: add a deal in Qualified with a contact, a value and a close date.
  const pipe = (await ok('GET', `${base}/pipelines`, { token })).pipelines.find(p => p.kind === 'sales');
  await go(`/business/crm?tab=deals&pipelineId=${pipe.id}`);
  await tid('deal-form').waitFor();
  await tid('deal-name').fill(`Phone deal ${fx.tag}`);
  await tid('deal-new-stage-qualified').click();
  await tid('deal-contact-find').fill('Evelyn Seg');
  await tid('deal-contact-pick').filter({ hasText: 'Evelyn Segment' }).click();
  await tid('deal-contact-chosen').waitFor();
  await tid('deal-value').fill('1,500');
  await tid('deal-new-close').fill('2027-03-15');
  await tid('deal-add').click();
  await tid('deals-msg').filter({ hasText: 'Saved.' }).waitFor();
  const opps = async () => (await ok('GET', `${base}/opportunities?pipelineId=${pipe.id}`, { token })).opportunities;
  let d = (await opps()).find(o => o.name === `Phone deal ${fx.tag}`);
  assert.deepEqual([d.stage, d.status, d.valueCents, d.contactId, String(d.expectedClose).slice(0, 10), d.probability], ['qualified', 'open', 150000, ev.id, '2027-03-15', 40]);
  let card = tid('deal').filter({ hasText: `Phone deal ${fx.tag}` });
  await card.getByTestId('deal-meta').filter({ hasText: '$1,500 · Evelyn Segment · close March 15, 2027' }).waitFor();
  // Website RR-148: the totals are the API's openSummary for this pipeline, the same figures the website shows.
  const sum = (await ok('GET', `${base}/opportunities?pipelineId=${pipe.id}`, { token })).openSummary;
  const open = (await opps()).filter(o => o.status === 'open');
  assert.equal(sum.deals, open.length);
  const usd = (c) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: c % 100 === 0 ? 0 : 2 }).format(c / 100);
  await tid('deals-open').filter({ hasText: `Open deals: ${sum.deals}` }).waitFor();
  await tid('deals-value').filter({ hasText: usd(sum.valueCents) }).waitFor();
  await tid('deals-weighted').filter({ hasText: usd(sum.weightedCents) }).waitFor();

  // Lost needs a reason: without one the phone asks for it; with one the API records it.
  await card.getByTestId('deal-stage-lost').click();
  await card.getByTestId('deal-save').click();
  await card.getByTestId('deal-error').filter({ hasText: 'Say why the deal was lost.' }).waitFor();
  assert.equal((await opps()).find(o => o.id === d.id).status, 'open');
  await card.getByTestId('deal-reason').fill('Chose a larger supplier');
  await card.getByTestId('deal-save').click();
  card = tid('deal').filter({ hasText: `Phone deal ${fx.tag}` });
  await card.getByTestId('deal-lost').filter({ hasText: 'Lost: Chose a larger supplier' }).waitFor();
  d = (await opps()).find(o => o.id === d.id);
  assert.deepEqual([d.stage, d.status, d.lossReason], ['lost', 'lost', 'Chose a larger supplier']);
  // The API refuses lost without a reason too.
  const d2 = (await ok('POST', `${base}/opportunities`, { token, body: { pipelineId: pipe.id, name: `Second deal ${fx.tag}`, valueCents: 50000 } })).opportunity;
  const nr = await call('PATCH', `${base}/opportunities/${d2.id}`, { token, body: { stage: 'lost' } });
  assert.deepEqual([nr.status, nr.json.error], [400, 'loss_reason_required']);

  // Won from the phone.
  await page.reload(); await page.waitForLoadState('networkidle');
  card = tid('deal').filter({ hasText: `Second deal ${fx.tag}` });
  await card.getByTestId('deal-stage-won').click();
  await card.getByTestId('deal-save').click();
  await tid('deal').filter({ hasText: `Second deal ${fx.tag} · Won` }).waitFor();
  assert.equal((await opps()).find(o => o.id === d2.id).status, 'won');

  // Another business cannot read these deals or segments.
  assert.equal((await call('GET', `${base}/opportunities`, { token: fx.c.user.token })).status, 403);
  assert.equal((await call('GET', `${base}/segments`, { token: fx.c.user.token })).status, 403);

  // The deal's contact opens the contact page, the same screen /portal/crm?contact= opens.
  await tid('deal').filter({ hasText: `Phone deal ${fx.tag}` }).getByTestId('deal-contact').click();
  await page.waitForURL(new RegExp(`/business/contact/${ev.id}`));
});

test('CRM documents and matchmaking leads: a match from Find me someone like this goes into the CRM once, and a document is added to that contact from the phone, opened with the same bytes, refused when the type is not allowed, kept private and removed, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const biz = fx.b.business.id; const base = `/v1/crm/${biz}`;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };

  // Find me someone like this: add one match to Beta's CRM, then again (the same contact is reused).
  const res = await ok('GET', `/v1/matchmaker/like-this?kind=business&id=${fx.a.business.id}`, { token });
  const m = res.matches.find(x => x.businessId !== biz && x.actions?.addToCrm);
  assert.ok(m, 'a match that can go into the CRM');
  await go(`/like-this?kind=business&id=${fx.a.business.id}`);
  const card = tid('like-match').filter({ hasText: m.name }).first();
  await card.getByTestId('like-add-crm').click();
  await tid('like-note').filter({ hasText: `Added to your CRM as a lead. ${m.name}` }).waitFor();
  const leads = async () => (await ok('GET', `${base}/contacts?source=matchmaker&limit=200`, { token })).contacts.filter(c => c.firstName === m.name.slice(0, 80));
  let l = await leads();
  assert.equal(l.length, 1);
  const contactId = l[0].id;
  assert.deepEqual([l[0].source, l[0].email, l[0].phone], ['matchmaker', null, null]);
  await card.getByTestId('like-add-crm').click();
  await tid('like-note').filter({ hasText: `Already in your CRM. ${m.name}` }).waitFor();
  assert.equal((await leads()).length, 1);
  await tid('like-open-contact').click();
  await page.waitForURL(new RegExp(`/business/contact/${contactId}`));
  await tid('doc-none').waitFor();

  // A PDF added from the phone is stored with its hash and logged on the timeline.
  const pdf = Buffer.from(`%PDF-1.4\n% THE NET quote ${fx.tag}\n%%EOF\n`);
  const sha = createHash('sha256').update(pdf).digest('hex');
  await tid('doc-title').fill(`Signed quote ${fx.tag}`);
  let chooser = page.waitForEvent('filechooser');
  await tid('doc-add').click();
  await (await chooser).setFiles({ name: 'quote.pdf', mimeType: 'application/pdf', buffer: pdf });
  await tid('doc-msg').filter({ hasText: 'Document added.' }).waitFor();
  await tid('contact-document').filter({ hasText: `Signed quote ${fx.tag}` }).waitFor();
  let docs = (await ok('GET', `${base}/documents?contactId=${contactId}`, { token })).documents;
  assert.equal(docs.length, 1);
  assert.deepEqual([docs[0].title, docs[0].filename, docs[0].contentType, docs[0].sizeBytes, docs[0].sha256], [`Signed quote ${fx.tag}`, 'quote.pdf', 'application/pdf', pdf.length, sha]);
  await tid('contact-activity').filter({ hasText: `Document added: Signed quote ${fx.tag}` }).waitFor();

  // Open downloads the same bytes.
  const dl = page.waitForEvent('download');
  await tid('contact-document').filter({ hasText: `Signed quote ${fx.tag}` }).getByTestId('doc-open').click();
  const file = await (await dl).path();
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), sha);

  // A program file is refused with the API's words and nothing is stored.
  chooser = page.waitForEvent('filechooser');
  await tid('doc-add').click();
  await (await chooser).setFiles({ name: 'setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ fake program') });
  await tid('doc-msg').filter({ hasText: 'Use an allowed document, image, spreadsheet or archive file type.' }).waitFor();
  assert.equal((await ok('GET', `${base}/documents?contactId=${contactId}`, { token })).documents.length, 1);

  // Another business cannot list or open it; removing it from the phone deletes it.
  assert.equal((await call('GET', `${base}/documents?contactId=${contactId}`, { token: fx.c.user.token })).status, 403);
  assert.equal((await call('GET', `${base}/documents/${docs[0].id}/file`, { token: fx.c.user.token })).status, 403);
  await tid('contact-document').filter({ hasText: `Signed quote ${fx.tag}` }).getByTestId('doc-remove').click();
  await tid('doc-msg').filter({ hasText: 'Document removed.' }).waitFor();
  await tid('doc-none').waitFor();
  assert.equal((await ok('GET', `${base}/documents?contactId=${contactId}`, { token })).documents.length, 0);
});

test('content library: a clip posted from the phone goes into the Event Gallery and can be removed and shown again, a story from the network team waits for approval and is hidden from other businesses, a link must be https, and a taken-down clip shows the reason, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const biz = fx.b.business.id;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const items = async () => (await ok('GET', `/v1/spotlight/library?businessId=${biz}`, { token })).items;
  const gallery = async () => (await ok('GET', '/v1/spotlight/clips?limit=12', {})).clips;

  await go('/business');
  await tid('menu-library').click();
  await tid('library').waitFor();
  // A link that is not https is stopped on the phone.
  await tid('library-title').fill(`Ribbon photo ${fx.tag}`);
  await tid('library-kind-photo').click();
  await tid('library-url').fill('http://example.com/ribbon.jpg');
  await tid('library-add').click();
  await tid('library-msg').filter({ hasText: 'Use a link that starts with https://' }).waitFor();
  assert.ok(!(await items()).some(i => i.title === `Ribbon photo ${fx.tag}`));

  // A clip goes straight into the Event Gallery.
  await tid('library-title').fill(`Grand opening clip ${fx.tag}`);
  await tid('library-kind-clip').click();
  await tid('library-url').fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await tid('library-caption').fill('Ribbon cutting at our new shop.');
  await tid('library-add').click();
  let card = tid('library-item').filter({ hasText: `Grand opening clip ${fx.tag}` });
  await card.filter({ hasText: 'Clip · In the Event Gallery' }).waitFor();
  let clip = (await items()).find(i => i.title === `Grand opening clip ${fx.tag}`);
  assert.deepEqual([clip.kind, clip.url, clip.caption, clip.approved, clip.public], ['clip', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Ribbon cutting at our new shop.', true, true]);
  assert.ok((await gallery()).some(c => c.id === clip.id));

  // Remove from the Event Gallery, then show it again.
  await card.getByTestId('library-gallery').filter({ hasText: 'Remove from the Event Gallery' }).click();
  await card.getByTestId('library-gallery').filter({ hasText: 'Show in the Event Gallery' }).waitFor();
  assert.equal((await items()).find(i => i.id === clip.id).public, false);
  assert.ok(!(await gallery()).some(c => c.id === clip.id));
  await card.getByTestId('library-gallery').click();
  await card.filter({ hasText: 'Clip · In the Event Gallery' }).waitFor();
  assert.equal((await items()).find(i => i.id === clip.id).public, true);

  // The network team adds a story about Beta; it waits for Beta's approval. Another business cannot approve it.
  const story = await ok('POST', '/v1/spotlight/library', { token: fx.admin.token, body: { businessId: biz, kind: 'story', title: `Member story ${fx.tag}`, url: 'https://thenetdfw.com/stories/sample' } });
  // Waiting items are hidden from other businesses, so Gamma's approve finds nothing.
  assert.equal((await call('POST', `/v1/spotlight/library/${story.id}/approve`, { token: fx.c.user.token, body: { approve: true } })).status, 404);
  assert.equal((await items()).find(i => i.id === story.id).approved, false);
  await page.reload(); await page.waitForLoadState('networkidle');
  card = tid('library-item').filter({ hasText: `Member story ${fx.tag}` });
  await card.filter({ hasText: 'Story · Waiting for your approval' }).waitFor();
  await card.getByTestId('library-approve').click();
  await card.getByTestId('library-approve').waitFor({ state: 'detached' });
  assert.equal((await items()).find(i => i.id === story.id).approved, true);

  // An administrator takes the clip down: the reason shows and the gallery button is gone.
  await ok('POST', `/v1/spotlight/gallery/clips/${clip.id}/take-down`, { token: fx.admin.token, body: { reason: 'Music in the clip is not licensed.' } });
  await page.reload(); await page.waitForLoadState('networkidle');
  card = tid('library-item').filter({ hasText: `Grand opening clip ${fx.tag}` });
  await card.getByTestId('library-taken-down').filter({ hasText: 'Taken down by an administrator: Music in the clip is not licensed.' }).waitFor();
  await card.filter({ hasText: 'Clip · Taken down' }).waitFor();
  assert.equal(await card.getByTestId('library-gallery').count(), 0);
  assert.ok(!(await gallery()).some(c => c.id === clip.id));
});

test('my profile: business basics, story page settings, story sections in English and Spanish with who can read them, and publishing, saved from the phone and shown on the public page as the API allows', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const edit = () => ok('GET', `/v1/pages/${b.id}/edit`, { token });

  await go('/business');
  await tid('menu-profile').click();
  await tid('pf-basics').waitFor();
  // Basics.
  await tid('pf-city').fill('Fort Worth');
  await tid('pf-summary').fill(`We build storefront signs for Dallas businesses ${fx.tag}.`);
  await tid('pf-services').fill('Storefront signs, vehicle wraps, window graphics');
  await tid('pf-save').click();
  await tid('pf-msg').filter({ hasText: 'Saved.' }).waitFor();
  const biz = (await ok('GET', `/v1/businesses/by-slug/${b.slug}`, { token })).business;
  assert.deepEqual([biz.city, biz.summary, biz.services], ['Fort Worth', `We build storefront signs for Dallas businesses ${fx.tag}.`, 'Storefront signs, vehicle wraps, window graphics']);

  // Page settings: tagline, buttons and default language save. No booking link (website RR-181: visitors stay on THE NET).
  await tid('pf-tagline').fill(`Signs that bring customers in ${fx.tag}`);
  assert.equal(await tid('pf-booking').count(), 0);
  for (const k of ['contact', 'quote', 'meeting', 'products', 'refer', 'share', 'follow', 'story']) {
    const on = (await tid(`pf-btn-${k}`).getAttribute('aria-selected')) === 'true';
    if (on !== ['quote', 'meeting'].includes(k)) await tid(`pf-btn-${k}`).click();
  }
  await tid('pf-lang-es').click();
  await tid('pf-page-save').click();
  await tid('pf-msg').filter({ hasText: 'Saved.' }).waitFor();
  let e = await edit();
  assert.deepEqual([e.page.tagline, e.page.booking_url, e.page.buttons, e.page.default_locale], [`Signs that bring customers in ${fx.tag}`, null, ['quote', 'meeting'], 'es']);

  // Story sections: English for members only, Spanish for everyone; the Spanish editor shows the English text.
  let sec = tid('pf-section-who_i_am');
  await sec.getByTestId('pf-section-body').fill(`Members only English story ${fx.tag}`);
  await sec.getByTestId('pf-section-vis-members').click();
  await sec.getByTestId('pf-section-save').click();
  await sec.getByTestId('pf-section-msg').filter({ hasText: 'Saved.' }).waitFor();
  await tid('pf-edit-es').click();
  await tid('pf-editing').filter({ hasText: 'Editing the Spanish version' }).waitFor();
  sec = tid('pf-section-who_i_am');
  await sec.getByTestId('pf-section-other').filter({ hasText: `English version: Members only English story ${fx.tag}` }).waitFor();
  await sec.getByTestId('pf-section-body').fill(`Historia pública en español ${fx.tag}`);
  await sec.getByTestId('pf-section-vis-public').click();
  await sec.getByTestId('pf-section-save').click();
  await sec.getByTestId('pf-section-msg').filter({ hasText: 'Saved.' }).waitFor();
  e = await edit();
  const pick = (l) => e.sections.find(x => x.section_key === 'who_i_am' && x.locale === l);
  assert.deepEqual([pick('en').body, pick('en').visibility, pick('es').body, pick('es').visibility], [`Members only English story ${fx.tag}`, 'members', `Historia pública en español ${fx.tag}`, 'public']);
  // Another business cannot write Beta's sections.
  assert.equal((await call('PUT', `/v1/pages/${b.id}/sections/who_i_am`, { token: fx.c.user.token, body: { locale: 'en', body: 'Not mine', visibility: 'public' } })).status, 403);

  // Publish: the status flips, and a visitor sees only the public Spanish text (the members-only English one stays hidden).
  if ((await edit()).page.status === 'published') { await tid('pf-publish-toggle').click(); await tid('pf-status').filter({ hasText: 'Status: Not published' }).waitFor(); }
  await tid('pf-publish-toggle').filter({ hasText: 'Publish my page' }).click();
  await tid('pf-status').filter({ hasText: 'Status: Published' }).waitFor();
  assert.equal((await edit()).page.status, 'published');
  const pub = await ok('GET', `/v1/pages/by-slug/${b.slug}?locale=en`, {});
  assert.equal(pub.sections.find(x => x.key === 'who_i_am').body, `Historia pública en español ${fx.tag}`);
  assert.ok(!JSON.stringify(pub).includes(`Members only English story ${fx.tag}`));
  await tid('pf-publish-toggle').filter({ hasText: 'Unpublish my page' }).click();
  await tid('pf-status').filter({ hasText: 'Status: Not published' }).waitFor();
  assert.equal((await call('GET', `/v1/pages/by-slug/${b.slug}?locale=en`, {})).status, 404);
});

test('my profile testimonials, portfolio projects and team: a testimonial goes to review with its disclosure and shows once approved, projects are added, edited and removed with client consent and who can see them, and the owner adds and removes a team member whose CRM access follows, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const profile = async () => { await go('/business/profile'); await tid('pf-basics').waitFor(); };

  // Testimonials: an employee testimonial needs the material connection, is sent for review, and shows Approved after the admin approves it.
  await go('/business');
  await tid('menu-profile').click();
  await tid('ts-form').waitFor();
  const form = tid('ts-form');
  await form.getByTestId('ts-name').fill(`Dana Ruiz ${fx.tag}`);
  await form.getByTestId('ts-rel-employee').click();
  await form.getByTestId('ts-body').fill(`They delivered our storefront sign on time ${fx.tag}.`);
  await form.getByTestId('ts-consent').fill('Written permission by email on December 10');
  await form.getByTestId('ts-date').fill('2026-12-10');
  await form.getByTestId('ts-submit').click();
  await form.getByTestId('ts-msg').filter({ hasText: 'Describe the connection for an employee or partner' }).waitFor();
  await form.getByTestId('ts-material').fill('Works for the business part time');
  await form.getByTestId('ts-submit').click();
  await form.getByTestId('ts-msg').filter({ hasText: 'Sent for review.' }).waitFor();
  let mine = (await ok('GET', `/v1/pages/${b.id}/edit`, { token })).testimonials.find(x => x.giver_name === `Dana Ruiz ${fx.tag}`);
  assert.deepEqual([mine.status, mine.relationship, mine.material_connection, String(mine.received_at).slice(0, 10)], ['pending', 'employee', 'Works for the business part time', '2026-12-10']);
  await tid('ts-item').filter({ hasText: `Dana Ruiz ${fx.tag}` }).filter({ hasText: 'Waiting for review' }).waitFor();
  // Another business cannot add testimonials to Beta's page.
  assert.equal((await call('POST', `/v1/pages/${b.id}/testimonials`, { token: fx.c.user.token, body: { giverName: 'X', relationship: 'customer', body: 'Not my business at all.', consentEvidence: 'None given at all.', receivedAt: '2026-12-10' } })).status, 403);
  await ok('POST', `/v1/pages/testimonials/${mine.id}/review`, { token: fx.admin.token, body: { decision: 'approved' } });
  await profile();
  await tid('ts-item').filter({ hasText: `Dana Ruiz ${fx.tag}` }).filter({ hasText: 'Approved' }).waitFor();

  // Projects: a client name needs consent and a link must be https; then add, edit and remove.
  const pf = tid('pj-form');
  await pf.getByTestId('pj-title').fill(`Main Street sign ${fx.tag}`);
  await pf.getByTestId('pj-summary').fill('Designed and installed a lighted storefront sign.');
  await pf.getByTestId('pj-completed').fill('2026-11-20');
  await pf.getByTestId('pj-city').fill('Dallas');
  await pf.getByTestId('pj-client').fill('Main Street Bakery');
  await pf.getByTestId('pj-add').click();
  await pf.getByTestId('pj-msg').filter({ hasText: 'Name a client only when the client agreed to be named.' }).waitFor();
  await pf.getByTestId('pj-consent').click();
  await pf.getByTestId('pj-link').fill('http://example.com/sign');
  await pf.getByTestId('pj-add').click();
  await pf.getByTestId('pj-msg').filter({ hasText: 'Use a link that starts with https://' }).waitFor();
  await pf.getByTestId('pj-link').fill('https://example.com/sign');
  await pf.getByTestId('pj-vis-members').click();
  await pf.getByTestId('pj-add').click();
  await pf.getByTestId('pj-msg').filter({ hasText: 'Saved.' }).waitFor();
  let pj = (await ok('GET', `/v1/pages/${b.id}/projects`, { token })).projects.find(x => x.title === `Main Street sign ${fx.tag}`);
  assert.deepEqual([pj.summary, String(pj.completedOn).slice(0, 10), pj.city, pj.clientName, pj.clientConsent, pj.link, pj.visibility, pj.sort],
    ['Designed and installed a lighted storefront sign.', '2026-11-20', 'Dallas', 'Main Street Bakery', true, 'https://example.com/sign', 'members', 0]);
  const card = tid('pj-item').filter({ hasText: `Main Street sign ${fx.tag}` });
  await card.filter({ hasText: 'Members only' }).waitFor();
  await card.getByTestId('pj-edit').click();
  await card.getByTestId('pj-summary').fill('Designed, built and installed a lighted storefront sign.');
  await card.getByTestId('pj-vis-private').click();
  await card.getByTestId('pj-sort').fill('5');
  await card.getByTestId('pj-save').click();
  // The edit form closes once the save is done; the card then shows the new audience.
  await card.getByTestId('pj-edit').waitFor();
  await card.filter({ hasText: 'Only my business' }).waitFor();
  pj = (await ok('GET', `/v1/pages/${b.id}/projects`, { token })).projects.find(x => x.id === pj.id);
  assert.deepEqual([pj.summary, pj.visibility, pj.sort], ['Designed, built and installed a lighted storefront sign.', 'private', 5]);
  // Another business cannot read Beta's project list.
  assert.equal((await call('GET', `/v1/pages/${b.id}/projects`, { token: fx.c.user.token })).status, 403);

  // Team: Beta's owner adds Gamma's account as an assistant; Gamma can then read the project list; removing Gamma takes that away.
  const team = tid('team-panel');
  await team.getByTestId('team-member').filter({ hasText: '(you) · Owner' }).waitFor();
  await team.getByTestId('team-email').fill(fx.c.user.email);
  await team.getByTestId('team-role-assistant').click();
  await team.getByTestId('team-add').click();
  await team.getByTestId('team-msg').filter({ hasText: 'Saved.' }).waitFor();
  await team.getByTestId('team-member').filter({ hasText: `${fx.c.user.name} · Assistant` }).waitFor();
  let tm = await ok('GET', `/v1/businesses/${b.id}/team`, { token });
  assert.equal(tm.team.find(x => x.userId === fx.c.user.id).role, 'assistant');
  assert.equal((await call('GET', `/v1/pages/${b.id}/projects`, { token: fx.c.user.token })).status, 200);
  const gt = await ok('GET', `/v1/businesses/${b.id}/team`, { token: fx.c.user.token });
  assert.equal(gt.myRole, 'assistant');
  // An assistant cannot add people.
  assert.equal((await call('POST', `/v1/businesses/${b.id}/team`, { token: fx.c.user.token, body: { email: fx.a.user.email, role: 'manager' } })).status, 403);
  // An address with no account is refused.
  await team.getByTestId('team-email').fill(`nobody-${fx.tag}@example.org`);
  await team.getByTestId('team-add').click();
  await team.getByTestId('team-msg').filter({ hasNotText: 'Saved.' }).waitFor();
  await team.locator('[data-testid="team-member"]', { hasText: fx.c.user.name }).locator('xpath=..').getByTestId('team-remove').click();
  await team.getByTestId('team-msg').filter({ hasText: 'Removed from the team.' }).waitFor();
  tm = await ok('GET', `/v1/businesses/${b.id}/team`, { token });
  assert.ok(!tm.team.some(x => x.userId === fx.c.user.id));
  assert.equal((await call('GET', `/v1/pages/${b.id}/projects`, { token: fx.c.user.token })).status, 403);

  // Remove the project.
  await profile();
  const c2 = tid('pj-item').filter({ hasText: `Main Street sign ${fx.tag}` });
  await c2.getByTestId('pj-edit').click();
  await c2.getByTestId('pj-remove').click();
  await c2.waitFor({ state: 'detached' });
  assert.ok(!(await ok('GET', `/v1/pages/${b.id}/projects`, { token })).projects.some(x => x.id === pj.id));
});

test('questions from member pages: a question asked on a member page after a QR scan and on a Spotlight page reaches that business as a CRM lead, the own page has no question form, and the business reads questions from its pages on the phone, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a.business; const b = fx.b.business;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const alphaQs = async () => (await ok('GET', `/v1/pages/${a.id}/inquiries`, { token: fx.a.user.token })).inquiries;

  // Beta opens Alpha's page from the page QR code and asks a question; the button stays off until the consent box is ticked.
  await go(`/m/${a.slug}?src=qr`);
  const ask = tid('ask-business');
  await ask.waitFor();
  await ask.getByTestId('ask-name').fill(`Beta asker ${fx.tag}`);
  await ask.getByTestId('ask-email').fill(`qr-${fx.tag}@example.org`);
  await ask.getByTestId('ask-message').fill(`Do you repair flat roofs on warehouses ${fx.tag}`);
  assert.equal(await ask.getByTestId('ask-send').isDisabled(), true);
  await ask.getByTestId('ask-consent').click();
  await ask.getByTestId('ask-send').click();
  await tid('ask-sent').filter({ hasText: 'They may contact you about this question only.' }).waitFor();
  let q = (await alphaQs()).find(x => x.message === `Do you repair flat roofs on warehouses ${fx.tag}`);
  assert.deepEqual([q.page, q.via, q.name, q.email, q.signedIn, !!q.crmContactId], ['profile', 'qr', `Beta asker ${fx.tag}`, `qr-${fx.tag}@example.org`, true, true]);
  const lead = (await ok('GET', `/v1/crm/${a.id}/contacts/${q.crmContactId}`, { token: fx.a.user.token }));
  assert.equal(JSON.stringify(lead).includes(`qr-${fx.tag}@example.org`), true);

  // The Spotlight page has Ask a question; that question is marked as from the Spotlight page.
  await go('/spotlight');
  await tid('spotlight-feature').filter({ hasText: `Alpha Roofing ${fx.tag} keeps Dallas dry` }).getByTestId('spotlight-ask').click();
  // The Spotlight list can stay mounted behind the new screen for a moment, so wait for the ask screen's address and form.
  await page.waitForURL('**/spotlight/ask/**');
  await tid('ask-business').waitFor();
  const sa = tid('ask-business');
  await sa.getByTestId('ask-name').fill(`Spotlight reader ${fx.tag}`);
  await sa.getByTestId('ask-email').fill(`spot-${fx.tag}@example.org`);
  await sa.getByTestId('ask-message').fill(`I read your story. Can you quote a church roof ${fx.tag}`);
  await sa.getByTestId('ask-consent').click();
  await sa.getByTestId('ask-send').click();
  await tid('ask-sent').waitFor();
  q = (await alphaQs()).find(x => x.message === `I read your story. Can you quote a church roof ${fx.tag}`);
  assert.deepEqual([q.page, q.via, q.featureId], ['spotlight', 'page', fx.spotApp]);

  // Beta's own page has no question form.
  await go(`/m/${b.slug}`);
  await tid('member-like-this').waitFor();
  assert.equal(await tid('ask-business').count(), 0);

  // Gamma (signed in) and a visitor (not signed in) ask Beta; Beta reads both under From my pages and opens the lead in the CRM.
  await ok('POST', '/v1/pages/inquiries', { token: fx.c.user.token, body: { slug: b.slug, name: `Gamma asker ${fx.tag}`, email: `gamma-ask-${fx.tag}@example.org`, message: `Do you make vehicle wraps ${fx.tag}`, consent: true } });
  await ok('POST', '/v1/pages/inquiries', { body: { slug: b.slug, name: `Walk in ${fx.tag}`, email: `walkin-${fx.tag}@example.org`, message: `Window graphics price ${fx.tag}`, consent: true } });
  // Another business cannot read Beta's page questions.
  assert.equal((await call('GET', `/v1/pages/${b.id}/inquiries`, { token: fx.c.user.token })).status, 403);
  await go('/business/inquiries?tab=pages');
  await tid('inq-pages').waitFor();
  const g = tid('page-inquiry').filter({ hasText: `Do you make vehicle wraps ${fx.tag}` });
  await g.filter({ hasText: 'Signed in' }).filter({ hasText: 'Storytelling page' }).filter({ hasText: `gamma-ask-${fx.tag}@example.org` }).waitFor();
  await tid('page-inquiry').filter({ hasText: `Window graphics price ${fx.tag}` }).filter({ hasText: 'Not verified' }).waitFor();
  const mineQs = (await ok('GET', `/v1/pages/${b.id}/inquiries`, { token })).inquiries;
  assert.equal(await tid('page-inquiry').count(), mineQs.length);
  await g.getByTestId('page-open-crm').click();
  await page.waitForURL(new RegExp(`/business/contact/${mineQs.find(x => x.name === `Gamma asker ${fx.tag}`).crmContactId}`));
});

test('CRM reports and linked deals: the reports tab shows lead conversion, follow-up, deal value and customer retention with renewals as the API counts them, a lapsed customer opens its contact, and a deal that follows a government bid offers no stage change and opens Bids', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business; const base = `/v1/crm/${b.id}`;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const sql = (q) => execFileSync('psql', [process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev', '-qtAX', '-c', q], { encoding: 'utf8' }).trim();
  const rep = () => ok('GET', `${base}/reports`, { token });
  const before = (await rep()).retention;

  // Two customers: Rita bought more than a year ago and again this month (repeat and retained); Lars bought only more than a year ago (lapsed).
  const sales = (await ok('GET', `${base}/pipelines`, { token })).pipelines.find(p => p.kind === 'sales');
  const contact = async (first) => (await ok('POST', `${base}/contacts`, { token, body: { firstName: first, lastName: fx.tag, email: `${first.toLowerCase()}-${fx.tag}@example.org`, allowDuplicate: true } })).contact.id;
  const rita = await contact('Rita'); const lars = await contact('Lars');
  const won = async (contactId, name, daysAgo) => {
    const d = (await ok('POST', `${base}/opportunities`, { token, body: { pipelineId: sales.id, name: `${name} ${fx.tag}`, contactId, valueCents: 100000 } })).opportunity;
    await ok('PATCH', `${base}/opportunities/${d.id}`, { token, body: { stage: 'won' } });
    if (daysAgo) sql(`update crm_opportunities set won_at = now() - interval '${daysAgo} days' where id = '${d.id}'`);
  };
  await won(rita, 'Rita first order', 400); await won(rita, 'Rita second order', 0); await won(lars, 'Lars order', 420);
  // Renewals: one renewed, one not renewed.
  const renew = (await ok('GET', `${base}/pipelines`, { token })).pipelines.find(p => p.kind === 'renewals') ?? (await ok('POST', `${base}/pipelines`, { token, body: { kind: 'renewals' } }));
  const r1 = (await ok('POST', `${base}/opportunities`, { token, body: { pipelineId: renew.id, name: `Annual plan A ${fx.tag}` } })).opportunity;
  await ok('PATCH', `${base}/opportunities/${r1.id}`, { token, body: { stage: 'renewed' } });
  const r2 = (await ok('POST', `${base}/opportunities`, { token, body: { pipelineId: renew.id, name: `Annual plan B ${fx.tag}` } })).opportunity;
  await ok('PATCH', `${base}/opportunities/${r2.id}`, { token, body: { stage: 'not_renewed', lossReason: 'Moved out of state' } });

  const d = await rep(); const rt = d.retention;
  assert.deepEqual([rt.customers - before.customers, rt.repeatCustomers - before.repeatCustomers, rt.earlierCustomers - before.earlierCustomers, rt.retained - before.retained, rt.lapsed - before.lapsed,
    rt.renewals.renewed - before.renewals.renewed, rt.renewals.notRenewed - before.renewals.notRenewed], [2, 1, 2, 1, 1, 1, 1]);
  assert.ok(rt.lapsedCustomers.some(x => x.contactId === lars));

  // The phone shows the same figures.
  const pct = (v) => v == null ? 'None yet' : `${v}%`;
  await go('/business/crm?tab=reports');
  await tid('crm-reports').waitFor();
  assert.match(await tid('rp-winrate').innerText(), new RegExp(`^${pct(d.winRate).replace('.', '\\.')}`));
  assert.match(await tid('rp-customers').innerText(), new RegExp(`^${rt.customers}\\b`));
  assert.ok((await tid('rp-repeat').innerText()).includes(`${pct(rt.repeatRate)}`) && (await tid('rp-repeat').innerText()).includes(`(${rt.repeatCustomers})`));
  assert.ok((await tid('rp-retained').innerText()).includes(`(${rt.retained} of ${rt.earlierCustomers})`));
  assert.match(await tid('rp-lapsed').innerText(), new RegExp(`^${rt.lapsed}\\b`));
  assert.equal(await tid('rp-renewal-rate').innerText(), `Renewal rate: ${pct(rt.renewals.renewalRate)}`);
  assert.equal(await tid('rp-source').count(), d.leadSources.length);
  await tid('rp-definitions').filter({ hasText: 'Contacts with at least one won deal.' }).waitFor();
  await tid('lapsed-customer').filter({ hasText: `Lars ${fx.tag}` }).click();
  await page.waitForURL(new RegExp(`/business/contact/${lars}`));

  // A member of another business cannot read Beta's reports.
  assert.equal((await call('GET', `${base}/reports`, { token: fx.c.user.token })).status, 403);

  // A government bid makes a deal in the Bids pipeline that follows the bid: no stage change on the phone, and a button to Bids.
  const bid = (await ok('POST', '/v1/ecosystem/bids', { token, body: { businessId: b.id, title: `Parks signage ${fx.tag}`, agency: 'City of Dallas', level: 'city', estValueCents: 2500000 } })).id;
  const bp = (await ok('GET', `${base}/pipelines`, { token })).pipelines.find(p => p.kind === 'bids');
  const deal = (await ok('GET', `${base}/opportunities?pipelineId=${bp.id}`, { token })).opportunities.find(x => x.govBidId === bid);
  assert.ok(deal);
  await go(`/business/crm?tab=deals&pipelineId=${bp.id}`);
  const card = tid('deal').filter({ hasText: `Parks signage ${fx.tag}` });
  await card.getByTestId('deal-linked').filter({ hasText: 'Follows its bid; update it on Bids.' }).waitFor();
  assert.equal(await card.getByTestId('deal-save').count(), 0);
  assert.equal(await card.getByTestId('deal-stage-found').count(), 0);
  await card.getByTestId('deal-linked-open').click();
  await page.waitForURL(/\/business\/bids/);
});

test('matchmaker filters and invitations to collaborate: My Profile saves business size, availability and referrals wanted without resetting other fields, Find me someone like this filters by them as the API does, and invitations to a collaboration room are sent, accepted and declined from the phone', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business; const c = fx.c.business;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const bizB = async () => (await ok('GET', `/v1/businesses/by-slug/${b.slug}`, { token })).business;

  // My Profile: how other members find me.
  const was = await bizB();
  await go('/business/profile');
  const mp = tid('pf-match');
  await mp.waitFor();
  await mp.getByTestId('mp-size-2_10').click();
  await mp.getByTestId('mp-avail-open').click();
  await mp.getByTestId('mp-wants').fill(`Restaurants opening new locations ${fx.tag}`);
  await mp.getByTestId('mp-save').click();
  await mp.getByTestId('mp-msg').filter({ hasText: 'Saved.' }).waitFor();
  const now = await bizB();
  assert.deepEqual([now.businessSize, now.availabilityStatus, now.referralPreferences], ['2_10', 'open', `Restaurants opening new locations ${fx.tag}`]);
  assert.deepEqual([now.country, now.serviceScope, now.city], [was.country, was.serviceScope, was.city]);

  // Gamma sets its own match profile through the API.
  await ok('PATCH', `/v1/businesses/${c.id}`, { token: fx.c.user.token, body: { businessSize: '11_50', availabilityStatus: 'limited', referralPreferences: `Commercial fleets ${fx.tag}` } });

  // Find me someone like this, from Alpha: each filter gives the same matches as the API, and each card shows the match profile.
  const api = async (q) => (await ok('GET', `/v1/matchmaker/like-this?kind=business&id=${fx.a.business.id}${q}`, { token })).matches;
  const names = async () => (await tid('like-match').allInnerTexts()).map(x => x.split('\n')[0]);
  await go(`/like-this?kind=business&id=${fx.a.business.id}`);
  await tid('match-filters').waitFor();
  const all = await api('');
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="like-match"]').length === n, all.length);
  await tid('mf-size-11_50').click();
  const sized = await api('&size=11_50');
  // Gamma is in Alpha's industry, so it is a match; with the size filter it stays and Alpha-like businesses of other sizes drop out.
  assert.ok(sized.length >= 1 && sized.some(m => m.businessId === c.id) && sized.length < all.length + 1);
  assert.ok(sized.every(m => m.businessSize === '11_50'));
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="like-match"]').length === n || (n === 0 && document.querySelector('[data-testid="like-empty"]')), sized.length);
  assert.deepEqual(await names(), sized.map(m => m.name));
  await tid('mf-size-any').click();
  await tid('mf-avail-open_or_limited').click();
  await tid('mf-wants').fill(`fleets ${fx.tag}`);
  await tid('mf-apply').click();
  const wanted = await api(`&availability=open_or_limited&wants=${encodeURIComponent(`fleets ${fx.tag}`)}`);
  assert.ok(wanted.some(m => m.businessId === c.id));
  assert.ok(wanted.every(m => ['open', 'limited'].includes(m.availability) && m.referralsWanted.toLowerCase().includes('fleets')));
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="like-match"]').length === n || (n === 0 && document.querySelector('[data-testid="like-empty"]')), wanted.length);
  assert.deepEqual(await names(), wanted.map(m => m.name));
  assert.ok((await tid('like-match').filter({ hasText: fx.c.name }).getByTestId('match-profile').innerText()).includes(`Business size: 11 to 50 people · Availability: Limited availability\nReferrals wanted: Commercial fleets ${fx.tag}`));
  {
    await tid('mf-avail-any').click(); await tid('mf-wants').fill(''); await tid('mf-apply').click();
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="like-match"]').length === n, all.length);
    await tid('like-match').first().getByTestId('invite-collab').click();
    await page.waitForURL(new RegExp(`/business/rooms\\?invite=${all[0].businessId}`));
    await tid('room-invite-panel').filter({ hasText: `Invite ${all[0].name} to collaborate` }).waitFor();
  }

  // Beta invites Gamma: open a new project room and invite in one step; Gamma receives the invitation.
  await go(`/business/rooms?invite=${c.id}`);
  const panel = tid('room-invite-panel');
  await panel.filter({ hasText: `Invite ${fx.c.name} to collaborate` }).waitFor();
  await panel.getByTestId('ri-name').fill(`Fleet wraps project ${fx.tag}`);
  await panel.getByTestId('ri-purpose').fill('Wrap the Gamma fleet together.');
  await panel.getByTestId('ri-open').click();
  await page.waitForURL(/\/business\/room\//);
  let gInv = (await ok('GET', '/v1/spotlight/room-invites', { token: fx.c.user.token })).received.find(x => x.roomName === `Fleet wraps project ${fx.tag}`);
  assert.deepEqual([gInv.status, gInv.business.id], ['pending', c.id]);
  // A second invitation to the same room from the room list: Beta picks the room it opened.
  await go(`/business/rooms?invite=${fx.a.business.id}`);
  await tid('ri-room').filter({ hasText: `Fleet wraps project ${fx.tag}` }).click();
  await tid('ri-note').fill('Alpha does the roof rack signs.');
  await tid('ri-send').click();
  await tid('rooms-msg').filter({ hasText: 'Invitation sent.' }).waitFor();
  const aInv = (await ok('GET', '/v1/spotlight/room-invites', { token: fx.a.user.token })).received.find(x => x.roomName === `Fleet wraps project ${fx.tag}`);
  assert.deepEqual([aInv.status, aInv.note], ['pending', 'Alpha does the roof rack signs.']);
  await tid('room-invite-sent').filter({ hasText: `${fx.a.name} · Fleet wraps project ${fx.tag} · Pending` }).waitFor();

  // Gamma invites Beta to two rooms; Beta accepts one and declines the other on the phone.
  const r1 = (await ok('POST', '/v1/spotlight/rooms', { token: fx.c.user.token, body: { name: `Insurance fair ${fx.tag}`, kind: 'project', openToJoin: false, businessId: c.id, inviteBusinessId: b.id } })).id;
  const r2 = (await ok('POST', '/v1/spotlight/rooms', { token: fx.c.user.token, body: { name: `Claims desk ${fx.tag}`, kind: 'project', openToJoin: false, businessId: c.id } })).id;
  await ok('POST', `/v1/spotlight/rooms/${r2}/invites`, { token: fx.c.user.token, body: { businessId: b.id, fromBusinessId: c.id } });
  await go('/business/rooms');
  await tid('room-invite').filter({ hasText: `Claims desk ${fx.tag}` }).getByTestId('ri-decline').click();
  await tid('rooms-msg').filter({ hasText: 'Invitation declined.' }).waitFor();
  await tid('room-invite').filter({ hasText: `Insurance fair ${fx.tag}` }).filter({ hasText: `From ${fx.c.name} to ${fx.b.name}` }).getByTestId('ri-accept').click();
  await page.waitForURL(new RegExp(`/business/room/${r1}`));
  const sent = (await ok('GET', '/v1/spotlight/room-invites', { token: fx.c.user.token })).sent;
  assert.deepEqual([sent.find(x => x.roomId === r1).status, sent.find(x => x.roomId === r2).status], ['accepted', 'declined']);
  const rooms = (await ok('GET', '/v1/spotlight/rooms', { token })).rooms;
  assert.equal(rooms.find(x => x.id === r1).joined, true);
  // Beta never joined the declined room, so it stays hidden (404).
  assert.equal((await call('GET', `/v1/spotlight/rooms/${r2}`, { token })).status, 404);
});

test('governance on the phone: a board member votes on an open motion by secret ballot and sees the tally once it closes, a committee chair adds a meeting record, and a member nominates another member for a recognition award, declares a conflict and chooses whether their own award is announced, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const adm = fx.admin.token;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const msg = (text) => tid('gov-msg').filter({ hasText: text }).waitFor();

  // Before Beta holds a seat, the board portal is closed to Beta, on the phone and in the API.
  await go('/business/governance?tab=board');
  await tid('board-only').waitFor();
  // Click test P3-M03: the subtitle names every governance tab, as on the website.
  await page.getByText('How the association is run: the board, committees, recognition, verified credentials, government affairs, group purchasing and advertising.').waitFor();
  assert.equal((await call('GET', '/v1/governance/board', { token })).status, 403);

  // The administrator seats Beta and opens a secret-ballot motion with Beta as the voter.
  await ok('PUT', `/v1/governance/board/seats/${fx.b.user.id}`, { token: adm, body: { title: 'Treasurer' } });
  const text = `Approve the spring expo budget ${fx.tag}`;
  const mo = (await ok('POST', '/v1/governance/board/motions', { token: adm, body: { text, method: 'secret', quorum: 1, voters: [fx.b.user.id] } })).id;
  await ok('POST', `/v1/governance/board/motions/${mo}/open`, { token: adm });
  await go('/business/governance?tab=committees');
  await tid('gov-tab-board').click();
  await tid('board-seat').filter({ hasText: `${fx.b.user.name} · Treasurer` }).waitFor();
  const card = tid('motion').filter({ hasText: text });
  await card.waitFor();
  // Beta is a board member, not an administrator, so there are no open, close or certify buttons.
  assert.equal(await card.getByTestId('motion-close').count(), 0);
  await card.getByTestId('motion-vote-yes').click();
  await msg('Saved.');
  await card.getByTestId('motion-mine').filter({ hasText: 'You voted' }).waitFor();
  assert.equal(await card.getByTestId('motion-vote-no').count(), 0);
  let m = (await ok('GET', '/v1/governance/board', { token })).motions.find(x => x.id === mo);
  assert.deepEqual([m.myStatus, m.status], ['voted', 'open']);
  // A second vote is refused by the API.
  assert.equal((await call('POST', `/v1/governance/board/motions/${mo}/vote`, { token, body: { choice: 'no' } })).json.error, 'already_voted');
  const closed = await ok('POST', `/v1/governance/board/motions/${mo}/close`, { token: adm });
  assert.equal(closed.result, 'passed');
  await go('/business/governance?tab=board');
  await tid('motion').filter({ hasText: text }).getByTestId('motion-tally').filter({ hasText: 'Yes 1 · No 0 · Abstain 0' }).waitFor();

  // Committees: the administrator forms a committee with Beta as chair; Beta adds minutes on the phone.
  const cname = `Events committee ${fx.tag}`;
  const cid = (await ok('POST', '/v1/governance/committees', { token: adm, body: { name: cname, charter: 'Plans the network events calendar for the year.', chairUserId: fx.b.user.id } })).id;
  await tid('gov-tab-committees').click();
  const cc = tid('committee').filter({ hasText: cname });
  await cc.getByTestId('committee-open').click();
  await tid('committee-no-records').waitFor();
  await tid('record-kind-minutes').click();
  await tid('record-date').fill('2026-12-10');
  await tid('record-title').fill(`December planning minutes ${fx.tag}`);
  await tid('record-body').fill('Agreed the January mixer date and the venue shortlist.');
  await tid('record-save').click();
  await msg('Saved.');
  await tid('committee-record').filter({ hasText: `December planning minutes ${fx.tag}` }).waitFor();
  const recs = (await ok('GET', `/v1/governance/committees/${cid}/records`, { token })).records;
  assert.deepEqual(recs.map(r => [r.kind, r.title, r.meetsOn?.slice(0, 10), r.body]), [['minutes', `December planning minutes ${fx.tag}`, '2026-12-10', 'Agreed the January mixer date and the venue shortlist.']]);

  // Recognition: Beta nominates Alpha's owner with a reason, then declares a conflict.
  const t1 = `Top connector ${fx.tag}`;
  const a1 = (await ok('POST', '/v1/governance/awards', { token: adm, body: { category: 'Top Business Connector', title: t1, criteria: 'Made the most useful introductions this year.', period: '2026' } })).id;
  await tid('gov-tab-recognition').click();
  const aw = tid('award').filter({ hasText: t1 });
  await aw.waitFor();
  await aw.getByTestId('nominee-find').fill(fx.a.user.name);
  await aw.getByTestId('nominee-pick').filter({ hasText: fx.a.user.name }).first().click();
  await aw.getByTestId('nominee-chosen').waitFor();
  await aw.getByTestId('nominee-reason').fill('Introduced three members to new customers this quarter.');
  await aw.getByTestId('nominee-send').click();
  await msg('Saved.');
  const noms = (await ok('GET', `/v1/governance/awards/${a1}/nominations`, { token: adm })).nominees;
  assert.deepEqual(noms.map(n => [n.userId, n.count, n.reasons[0].reason, n.reasons[0].by]), [[fx.a.user.id, 1, 'Introduced three members to new customers this quarter.', fx.b.user.name]]);
  await aw.getByTestId('award-conflict-note').fill('Alpha is a client of mine.');
  await aw.getByTestId('award-conflict').click();
  await aw.getByTestId('award-conflicted').waitFor();
  assert.equal((await ok('GET', '/v1/governance/awards', { token })).awards.find(x => x.id === a1).conflicted, true);

  // Gamma nominates Beta for a second award; the administrator selects Beta; Beta chooses to have it announced.
  const t2 = `Community contributor ${fx.tag}`;
  const a2 = (await ok('POST', '/v1/governance/awards', { token: adm, body: { category: 'Community Contributor', title: t2, criteria: 'Gave the most time to member events.', period: '2026' } })).id;
  await ok('POST', `/v1/governance/awards/${a2}/nominate`, { token: fx.c.user.token, body: { nomineeUserId: fx.b.user.id, reason: 'Hosted four member workshops this fall.' } });
  await ok('POST', `/v1/governance/awards/${a2}/decide`, { token: adm, body: { honoreeUserId: fx.b.user.id, reason: 'Most workshop hours.' } });
  await go('/business/governance?tab=recognition');
  const aw2 = tid('award').filter({ hasText: t2 });
  await aw2.getByTestId('award-public').click();
  await msg('Saved.');
  await aw2.getByTestId('award-honoree').filter({ hasText: fx.b.user.name }).waitFor();
  assert.equal(await aw2.getByTestId('award-public').count(), 0);
  const mine = (await ok('GET', '/v1/governance/awards', { token })).awards.find(x => x.id === a2);
  assert.deepEqual([mine.status, mine.honoreePublic, mine.honoree], ['decided', true, fx.b.user.name]);
  // Alpha now sees the announced honoree too.
  assert.equal((await ok('GET', '/v1/governance/awards', { token: fx.a.user.token })).awards.find(x => x.id === a2).honoree, fx.b.user.name);
});

test('governance member tabs on the phone: a credential is submitted with only its last four digits shown, verified by an administrator and withdrawn; followed policy topics are saved and an association position shows only once approved; a group purchase takes a private quantity and the final price is accepted; and a sponsored placement is requested and its review shows, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const adm = fx.admin.token; const b = fx.b.business;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const msg = (text) => tid('gov-msg').filter({ hasText: text }).waitFor();

  // Credentials (website RR-211 verification center).
  await go('/business/governance?tab=credentials');
  await tid('vc-intro').getByText('A credential you add is your own statement until someone outside your business checks it. Your public page shows only checked credentials you chose to show, and only while the check is current. Do not send ID numbers or pictures of an ID.').waitFor();
  await tid('cred-none').waitFor();
  assert.equal(await tid('cred-kind-8').count(), 0, 'the identity check has its own form');
  await tid('cred-kind-1').click();
  await tid('cred-issuer').fill(`Texas Department of Licensing ${fx.tag}`);
  await tid('cred-jurisdiction').fill('Texas');
  await tid('cred-scope').fill('Air conditioning and refrigeration');
  await tid('cred-number').fill('TX-ACR-998877');
  await tid('cred-expires').fill('2027-06-30');
  await tid('cred-url').fill('https://www.tdlr.texas.gov/');
  await tid('cred-show').getByText('Show it on my public page once it is checked').click();
  await tid('cred-send').getByText('Send for review').click();
  await msg('Saved.');
  const card = tid('credential').filter({ hasText: `Texas Department of Licensing ${fx.tag}` });
  await card.filter({ hasText: 'Waiting for review' }).filter({ hasText: 'Contractor license' }).waitFor();
  await card.getByTestId('credential-issuer').getByText(`${fx.b.name}. Texas Department of Licensing ${fx.tag}, Texas`).waitFor();
  await card.getByTestId('credential-scope').getByText('Air conditioning and refrigeration').waitFor();
  await card.getByTestId('credential-last4').getByText('Number ending 8877').waitFor();
  await card.getByTestId('credential-expiry').getByText('Issuer expiry 2027-06-30').waitFor();
  assert.ok(!(await card.innerText()).includes('998877'));
  let cr = (await ok('GET', `/v1/governance/credentials?businessId=${b.id}`, { token })).credentials;
  assert.deepEqual(cr.map(c => [c.kind, c.status, c.jurisdiction, c.scope, c.numberLast4, c.expiresOn, c.verifyUrl, c.showOnProfile]), [['Contractor license', 'submitted', 'Texas', 'Air conditioning and refrigeration', '8877', '2027-06-30', 'https://www.tdlr.texas.gov/', true]]);
  await card.getByTestId('credential-number').getByText('Show full number').click();
  await card.getByTestId('credential-full').getByText('TX-ACR-998877').waitFor();
  await card.getByTestId('credential-number').getByText('Hide number').click();
  assert.equal(await card.getByTestId('credential-full').count(), 0);
  await ok('POST', `/v1/governance/credentials/${cr[0].id}/review`, { token: adm, body: { decision: 'verified', method: 'issuer_lookup', note: 'Checked on the state lookup.' } });
  await go('/business/governance?tab=credentials');
  await card.filter({ hasText: 'Checked' }).getByTestId('credential-note').filter({ hasText: 'Checked on the state lookup.' }).waitFor();
  await card.getByTestId('credential-method').getByText('How it was checked: Issuer lookup').waitFor();
  await card.getByTestId('credential-valid').waitFor();
  // The checked credential shows on the public member page while the check is current.
  await go(`/m/${b.slug}`);
  await tid('verified-credentials').getByText('THE NET checked each of these with the issuer or the document. A check is good through the date shown.').waitFor();
  await tid('verified-credential').filter({ hasText: 'Contractor license' }).filter({ hasText: `Texas Department of Licensing ${fx.tag}, Texas. Air conditioning and refrigeration. Checked through ` }).waitFor();
  await go('/business/governance?tab=credentials');
  await card.getByTestId('credential-withdraw').getByText('Withdraw this credential').click();
  await msg('Saved.');
  await card.filter({ hasText: 'Withdrawn' }).waitFor();
  assert.equal(await card.getByTestId('credential-withdraw').count(), 0);
  assert.equal((await ok('GET', `/v1/governance/credentials?businessId=${b.id}`, { token })).credentials[0].status, 'withdrawn');
  await go(`/m/${b.slug}`);
  await tid('member-name').or(page.getByText(fx.b.name).first()).first().waitFor();
  assert.equal(await tid('verified-credentials').count(), 0);
  await go('/business/governance?tab=credentials');

  // Government affairs: Beta follows two topics; the association's draft position stays hidden until approved.
  await tid('gov-tab-policy').click();
  await tid('policy-topics').fill('Permits, zoning');
  await tid('policy-follow-save').click();
  await msg('Saved.');
  assert.deepEqual((await ok('GET', '/v1/governance/policy', { token })).following, ['permits', 'zoning']);
  const ident = `HB ${fx.tag}`;
  const pol = (await ok('POST', '/v1/governance/policy', { token: adm, body: { jurisdiction: 'Texas Legislature', ident, title: 'Permit timelines for small contractors', stage: 'In committee', officialUrl: 'https://capitol.texas.gov/', summary: 'Sets a 30 day deadline for city permit decisions.', topics: ['permits'], commentClosesOn: '2027-02-15', position: 'The association supports a firm deadline.' } })).id;
  await go('/business/governance?tab=policy');
  const pc = tid('policy-item').filter({ hasText: `${ident} Permit timelines for small contractors` });
  await pc.filter({ hasText: 'Texas Legislature · In committee' }).filter({ hasText: 'comments close 2027-02-15' }).waitFor();
  assert.equal(await pc.getByTestId('policy-position').count(), 0);
  assert.equal((await ok('GET', '/v1/governance/policy', { token })).items.find(x => x.id === pol).position, null);
  // Website RR-201: a position is approved by an administrator other than its writer. The fixture has one administrator, so the
  // position's writer is recorded as another person in the database and the one administrator approves it as the second approver.
  execFileSync('psql', [process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev', '-qtAX', '-c', `update policy_items set position_drafted_by = '${fx.a.user.id}' where id = '${pol}'`]);
  await ok('POST', `/v1/governance/policy/${pol}/approve-position`, { token: adm });
  await go('/business/governance?tab=policy');
  await pc.getByTestId('policy-position').filter({ hasText: 'Association position: The association supports a firm deadline.' }).waitFor();

  // Group buying: Beta's quantity is saved privately; once the final offer is chosen, Beta accepts it.
  const gb = (await ok('POST', '/v1/governance/group-buys', { token: adm, body: { title: `Shop towels ${fx.tag}`, item: 'Blue shop towels', unit: 'case', interestClosesOn: '2027-01-15' } })).id;
  await tid('gov-tab-groupbuy').click();
  const g = tid('group-buy').filter({ hasText: `Shop towels ${fx.tag}` });
  await g.filter({ hasText: 'Taking interest' }).waitFor();
  await g.getByTestId('gb-qty').fill('12');
  await g.getByTestId('gb-note').fill('Deliver to the Plano shop.');
  await g.getByTestId('gb-save').click();
  await msg('Saved.');
  await g.getByTestId('gb-mine').filter({ hasText: 'My interest: 12 case' }).waitFor();
  let mine = (await ok('GET', `/v1/governance/group-buys?businessId=${b.id}`, { token })).groupBuys.find(x => x.id === gb);
  assert.deepEqual([mine.mine.qty, mine.mine.note, mine.currentTotal], [12, 'Deliver to the Plano shop.', undefined]);
  const offer = (await ok('POST', `/v1/governance/group-buys/${gb}/offers`, { token: adm, body: { supplier: 'Lone Star Supply', unitPriceCents: 450, minQty: 10, deliveryTerms: 'Delivered in two weeks' } })).id;
  assert.equal((await ok('POST', `/v1/governance/group-buys/${gb}/final`, { token: adm, body: { offerId: offer } })).status, 'offer_chosen');
  await go('/business/governance?tab=groupbuy');
  await g.getByTestId('gb-final-offer').filter({ hasText: 'Lone Star Supply: $4.50 per case, minimum 10 · Delivered in two weeks · Final' }).waitFor();
  assert.equal(await g.getByTestId('gb-qty').count(), 0);
  await g.getByTestId('gb-accept').click();
  await msg('Saved.');
  await g.getByTestId('gb-mine').filter({ hasText: 'My interest: 12 case · accepted' }).waitFor();
  mine = (await ok('GET', `/v1/governance/group-buys?businessId=${b.id}`, { token })).groupBuys.find(x => x.id === gb);
  assert.equal(mine.mine.accepted_final, true);

  // Sponsored placements: Beta sees only its own business's placements.
  await ok('POST', '/v1/governance/ads', { token: fx.c.user.token, body: { sponsorName: fx.c.name, businessId: fx.c.business.id, slot: 'home', headline: `Gamma insurance ${fx.tag}`, targetUrl: 'https://example.com/', startsOn: '2027-01-01', endsOn: '2027-01-31' } });
  await tid('gov-tab-ads').click();
  await tid('placement-none').waitFor();
  assert.equal(await tid('ad-sponsor').inputValue(), fx.b.name);
  await tid('ad-slot-feed').click();
  await tid('ad-headline').fill(`Beta winter special ${fx.tag}`);
  await tid('ad-body').fill('Ten percent off for members.');
  await tid('ad-url').fill('https://example.com/beta');
  await tid('ad-start').fill('2027-02-01');
  await tid('ad-end').fill('2027-02-28');
  await tid('ad-send').click();
  await msg('Saved.');
  const pl = tid('placement').filter({ hasText: `Beta winter special ${fx.tag}` });
  await pl.filter({ hasText: 'Waiting for review · Feed' }).filter({ hasText: `${fx.b.name} · 2027-02-01 to 2027-02-28 · 0 clicks` }).waitFor();
  assert.equal(await tid('placement').count(), 1);
  const ad = (await ok('GET', '/v1/governance/ads', { token })).ads.find(x => x.headline === `Beta winter special ${fx.tag}`);
  assert.deepEqual([ad.status, ad.slot, ad.businessId, ad.body, ad.targetUrl, ad.exclusive], ['pending', 'feed', b.id, 'Ten percent off for members.', 'https://example.com/beta', false]);
  await ok('POST', `/v1/governance/ads/${ad.id}/review`, { token: adm, body: { decision: 'rejected', note: 'Add the offer end date to the headline.' } });
  await go('/business/governance?tab=ads');
  await pl.filter({ hasText: 'Rejected' }).getByTestId('placement-note').filter({ hasText: 'Add the offer end date to the headline.' }).waitFor();
});

test('My Numbers activity: opening a member page and a product question form on the phone counts one view a day for that business, the business’s own people are not counted, and the Activity figures on the phone match the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const sql = (q) => execFileSync('psql', [DB, '-qtAX', '-c', q], { encoding: 'utf8' }).trim();
  const views = (biz) => sql(`select coalesce(string_agg(kind || ':' || n, ',' order by kind), '') from (select kind, count(*) n from page_views where business_id = '${biz}' group by kind) x`);
  const until = async (fn, want) => { for (let i = 0; i < 50; i++) { if (fn() === want) return; await page.waitForTimeout(100); } assert.equal(fn(), want); };
  const c = fx.c; const b = fx.b.business;
  sql(`delete from page_views where business_id in ('${c.business.id}', '${b.id}')`);
  const lst = (await call('POST', '/v1/listings', { token: c.user.token, body: { businessId: c.business.id, kind: 'service', name: `Fleet policy review ${fx.tag}`, pricingMode: 'request', primaryAction: 'request_information' } })).json;
  assert.equal((await call('POST', `/v1/listings/${lst.id}/publish`, { token: c.user.token, body: { publish: true } })).status, 200);

  // Beta opens Gamma's page and asks about the new service: one page view and one product view for Gamma.
  await go(`/m/${c.business.slug}`);
  await until(() => views(c.business.id), 'profile:1');
  const card = tid('listing-card').filter({ hasText: `Fleet policy review ${fx.tag}` });
  await card.getByTestId('inquiry-open').click();
  await until(() => views(c.business.id), 'listing:1,profile:1');
  // The same visitor on the same day counts once.
  await go(`/m/${c.business.slug}`);
  await card.getByTestId('inquiry-open').click();
  await page.waitForTimeout(800);
  assert.equal(views(c.business.id), 'listing:1,profile:1');
  // Beta's own page is not counted.
  await go(`/m/${b.slug}`);
  await tid('member').waitFor();
  await page.waitForTimeout(800);
  assert.equal(views(b.id), '');
  const gm = (await call('GET', `/v1/revenue-reports/metrics?businessId=${c.business.id}&period=today`, { token: c.user.token })).json.metrics;
  assert.deepEqual(['profile_views', 'product_views', 'unique_visitors'].map(k => gm.find(x => x.key === k).value), [1, 1, 1]);

  // Alpha views Beta's page; Beta's Activity figures on the phone match the API.
  assert.equal((await call('POST', '/v1/pages/views', { token: fx.a.user.token, body: { kind: 'profile', slug: b.slug } })).status, 204);
  assert.equal(views(b.id), 'profile:1');
  await go('/business/numbers');
  await tid('period-today').click();
  const m = (await call('GET', `/v1/revenue-reports/metrics?businessId=${b.id}&period=today`, { token })).json.metrics.filter(x => x.group === 'activity');
  assert.equal(m.length, 14); // website RR-121 added story video views, video completion, post impressions and membership activity
  assert.equal(m.find(x => x.key === 'profile_views').value, 1);
  const act = tid('numbers-activity');
  for (const x of m) await act.getByTestId('metric-' + x.key).filter({ hasText: `${x.label}: ${x.value == null ? 'Not available' : x.format === 'percent' ? x.value + '%' : x.value}` }).waitFor();
});

test('leadership portal on the phone: a member who is not a leader sees the portal is for leadership; a leader writes to another leader with a CC, reads the reply as new, replies to the sender only, archives the thread, opens it from a notice link and sees the leaders with their emails, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const adm = fx.admin.token;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const msg = (text) => tid('lead-msg').filter({ hasText: text }).waitFor();

  // Without a board seat, an administrator role or an office listing, Beta is not a leader.
  await ok('PUT', `/v1/governance/board/seats/${fx.b.user.id}`, { token: adm, body: { title: 'Treasurer', active: false } });
  assert.equal((await ok('GET', '/v1/leadership/me', { token })).leader, false);
  await go('/business/leadership');
  await tid('lead-not-leader').waitFor();
  assert.equal(await tid('lead-view-write').count(), 0);
  assert.equal((await call('GET', '/v1/leadership/leaders', { token })).status, 403);

  // Beta holds a board seat again and the office adds Alpha's owner as a leader.
  await ok('PUT', `/v1/governance/board/seats/${fx.b.user.id}`, { token: adm, body: { title: 'Treasurer', active: true } });
  await ok('POST', '/v1/leadership/leaders', { token: adm, body: { email: fx.a.user.email, title: 'Chapter chair' } });
  await go('/business/leadership');
  await tid('lead-empty').filter({ hasText: 'No leadership mail yet' }).waitFor();

  // Beta writes to Alpha with the administrator in CC.
  const subject = `Spring expo budget ${fx.tag}`;
  await tid('lead-view-write').click();
  await tid('lead-subject').fill(subject);
  await tid(`lead-to-${fx.a.user.id}`).click();
  await tid(`lead-cc-${fx.admin.id}`).click();
  assert.equal(await tid(`lead-to-${fx.b.user.id}`).count(), 0);
  await tid('lead-body').fill('Please review the draft budget before Friday.');
  await tid('lead-send').click();
  await msg('Done.');
  await tid('lead-thread').filter({ hasText: subject }).filter({ hasText: `${fx.b.user.name} · 1 message` }).waitFor();
  const inA = (await ok('GET', '/v1/leadership/mail?box=inbox', { token: fx.a.user.token })).threads.find(x => x.subject === subject);
  assert.deepEqual([inA.unread, inA.messages, inA.lastFrom], [1, 1, fx.b.user.name]);
  let d = await ok('GET', `/v1/leadership/mail/threads/${inA.id}`, { token: fx.a.user.token });
  assert.deepEqual([d.messages[0].to.map(x => x.userId), d.messages[0].cc.map(x => x.userId), d.messages[0].body], [[fx.a.user.id], [fx.admin.id], 'Please review the draft budget before Friday.']);

  // Alpha replies all; Beta sees the thread as new and opens it.
  await ok('POST', `/v1/leadership/mail/threads/${inA.id}/reply`, { token: fx.a.user.token, body: { body: 'Looks right. Approved from my side.' } });
  await tid('lead-view-inbox').click();
  const row = tid('lead-thread').filter({ hasText: subject });
  await row.filter({ hasText: 'New' }).filter({ hasText: `${fx.a.user.name} · 2 messages` }).waitFor();
  await tid('lead-view-inbox').filter({ hasText: 'Inbox (1)' }).waitFor();
  await row.getByTestId('lead-thread-open').click();
  await tid('lead-message').nth(1).getByTestId('lead-message-body').filter({ hasText: 'Looks right. Approved from my side.' }).waitFor();
  assert.equal(await tid('lead-message').nth(1).getByTestId('lead-message-to').innerText(), `To ${fx.b.user.name} · CC ${fx.admin.name}`);
  // Reply to the sender only.
  await tid('lead-reply').filter({ hasText: `Reply goes to ${fx.a.user.name}.` }).waitFor();
  await tid('lead-reply-all').click();
  await tid('lead-reply-body').fill('Thanks. I will file it.');
  await tid('lead-reply-send').click();
  await msg('Done.');
  await tid('lead-message').nth(2).getByTestId('lead-message-to').filter({ hasText: `To ${fx.a.user.name}` }).waitFor();
  d = await ok('GET', `/v1/leadership/mail/threads/${inA.id}`, { token });
  assert.deepEqual([d.messages.length, d.messages[2].to.map(x => x.userId), d.messages[2].cc, d.messages[2].body], [3, [fx.a.user.id], [], 'Thanks. I will file it.']);
  assert.equal((await ok('GET', '/v1/leadership/me', { token })).unread, 0);

  // Archive, then the archived box holds it and the inbox does not.
  await tid('lead-archive').click();
  await msg('Done.');
  assert.ok((await ok('GET', '/v1/leadership/mail?box=archived', { token })).threads.some(x => x.id === inA.id));
  assert.ok(!(await ok('GET', '/v1/leadership/mail?box=inbox', { token })).threads.some(x => x.id === inA.id));
  await tid('lead-back').click();
  await tid('lead-view-archived').click();
  await tid('lead-thread').filter({ hasText: subject }).waitFor();

  // A notice link opens the thread directly.
  await go(`/business/leadership?thread=${inA.id}`);
  await tid('lead-message').nth(2).waitFor();
  assert.equal(await tid('lead-archive').innerText(), 'Move back to inbox');

  // Leaders and email: the directory from the API, with no office controls for Beta.
  await go('/business/leadership?view=leaders');
  const ls = (await ok('GET', '/v1/leadership/leaders', { token })).leaders;
  assert.ok(ls.some(l => l.userId === fx.a.user.id && l.added));
  assert.equal(await tid('lead-leader').count(), ls.length);
  await tid('lead-leader').filter({ hasText: `${fx.a.user.name}` }).filter({ hasText: fx.a.user.email }).waitFor();
  await tid('lead-email-all').waitFor();
  assert.equal(await tid('lead-add').count(), 0);
  assert.equal(await tid('lead-remove').count(), 0);
});

test('payments on the phone: with card payments off the phone says so, paid tickets and checkout are refused by the API, the payment history lists the member’s and the business’s card payments as the API does, and the return page after checkout shows the payment', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const sql = (q) => execFileSync('psql', [DB, '-qtAX', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const b = fx.b.business;

  // A paid ticket that Beta registers for is held until it is paid.
  const start = new Date(Date.now() + 9 * 864e5); const end = new Date(start.getTime() + 2 * 3600e3);
  const ev = await ok('POST', '/v1/events', { token: fx.a.user.token, body: { organizerBusinessId: fx.a.business.id, kind: 'networking', title: `Paid mixer ${fx.tag}`, description: 'A members mixer with dinner.',
    startsAt: start.toISOString(), endsAt: end.toISOString(), timeZone: 'America/Chicago', venueName: 'Main Street Hall', address: '100 Main St, Dallas, TX', visibility: 'members',
    cancellationPolicy: 'Cancel any time before the event.', refundPolicy: 'Refunds until two days before.', tickets: [{ name: 'Dinner', priceCents: 4500 }] } });
  // Website RR-184: sign-up, tickets and check-in are for THE NET's own events, so the events office makes this one THE NET's.
  await asNet(ev.id);
  // Tickets and the refund policy are kept only on THE NET events, so the paid ticket is set up as the events office would.
  { const OWNER = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
    execFileSync('psql', [OWNER, '-qtAX', '-c', `update events set refund_policy = 'Refunds until two days before.' where id = '${ev.id}'; delete from ticket_types where event_id = '${ev.id}'; insert into ticket_types(event_id, name, price_cents, members_only, sort) values ('${ev.id}', 'Dinner', 4500, false, 0)`]); }
  await ok('POST', `/v1/events/${ev.id}/publish`, { token: fx.a.user.token });
  await call('POST', `/v1/events/${ev.id}/review`, { token: fx.admin.token, body: { decision: 'approve', reason: 'Approved for the mobile test run' } });
  // With card payments off, a paid ticket cannot be taken, nothing is owed and no checkout opens.
  const reg = await call('POST', `/v1/events/${ev.id}/register`, { token, body: { quantity: 2, policyAccepted: true } });
  assert.deepEqual([reg.status, reg.json.error], [400, 'payments_not_enabled']);
  const mine = await ok('GET', '/v1/payments', { token });
  assert.equal(mine.mode, 'off');
  assert.equal(mine.eventsOwed.some(x => x.title === `Paid mixer ${fx.tag}`), false);
  const co = await call('POST', '/v1/payments/checkout', { token, body: { purpose: 'dues', businessId: b.id } });
  assert.deepEqual([co.status, co.json.error], [503, 'payments_not_enabled']);

  // Card payments recorded earlier for Beta's business and for Beta (written straight to the development database, as Stripe's webhook would).
  const dues = sql(`insert into payments(association_id, business_id, user_id, purpose, reference_id, description, amount_cents, status, period_start, period_end, created_at, paid_at)
    select association_id, id, '${fx.b.user.id}', 'dues', id, 'Membership dues ${fx.tag}', 5000, 'paid', '2026-12-01', '2027-01-01', now() - interval '2 days', now() - interval '2 days' from businesses where id = '${b.id}' returning id`).split('\n')[0];
  const tk = sql(`insert into payments(association_id, business_id, user_id, purpose, reference_id, description, amount_cents, status, created_at)
    select association_id, null, '${fx.b.user.id}', 'event', '${ev.id}', 'Paid mixer ${fx.tag}: Dinner ticket x 2', 9000, 'expired', now() - interval '1 day' from businesses where id = '${b.id}' returning id`).split('\n')[0];

  await go('/business/payments');
  await tid('pay-mode').filter({ hasText: 'Card payments are not turned on yet.' }).waitFor();
  assert.equal(await tid('pay-owed').count(), 0);
  assert.equal(await tid('pay-ticket').count(), 0);
  const api = [...(await ok('GET', '/v1/payments', { token })).payments, ...(await ok('GET', `/v1/payments?businessId=${b.id}`, { token })).payments];
  const ids = [...new Set(api.map(x => x.id))];
  assert.ok(ids.includes(dues) && ids.includes(tk));
  assert.equal(await tid('payment').count(), ids.length);
  await tid('payment').nth(0).filter({ hasText: `Event ticket: Paid mixer ${fx.tag}: Dinner ticket x 2` }).filter({ hasText: 'Not completed · test' }).filter({ hasText: '$90' }).waitFor();
  await tid('payment').nth(1).filter({ hasText: `Membership dues: Membership dues ${fx.tag}` }).filter({ hasText: 'Paid · test' }).filter({ hasText: '$50 · Dec 1, 2026 to Jan 1, 2027' }).waitFor();

  // Stripe's return page.
  await go(`/business/payments?paid=${dues}`);
  await tid('pay-just').filter({ hasText: 'Payment received' }).filter({ hasText: `Membership dues ${fx.tag}, $50, is paid.` }).waitFor();
  await go(`/business/payments?paid=${tk}`);
  await tid('pay-just').filter({ hasText: 'Thank you' }).filter({ hasText: `Stripe is confirming Paid mixer ${fx.tag}: Dinner ticket x 2.` }).waitFor();
});

test('whiteboard on the phone: a business board is created, notes are added with a column, color and link, moved across the board and kept private to the business; a collaboration room board is shared with the room, the creator removes a room member’s note, and the business board is archived, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const msg = (text) => tid('wb-msg').filter({ hasText: text }).waitFor();
  const b = fx.b.business;

  await go('/business/whiteboard');
  await tid('wb-none').waitFor();
  await tid('wb-title').fill(`Q1 plan ${fx.tag}`);
  await tid('wb-create').click();
  await page.waitForURL(/\/business\/whiteboard\?id=/);
  const id = new URL(page.url()).searchParams.get('id');
  await tid('wb-add').waitFor();
  await tid('wb-body').fill('Host a roofing safety workshop');
  await tid('wb-color-gold').click();
  await tid('wb-link').fill('https://example.com/workshop');
  await tid('wb-add-send').click();
  await msg('Saved.');
  await tid('wb-body').fill('Which venue fits forty people');
  await tid('wb-lane-questions').click();
  await tid('wb-add-send').click();
  await msg('Saved.');
  await tid('wb-col-questions').getByTestId('wb-sticky').filter({ hasText: 'Which venue fits forty people' }).waitFor();
  let d = await ok('GET', `/v1/ecosystem/whiteboards/${id}`, { token });
  assert.deepEqual(d.notes.map(n => [n.lane, n.body, n.color, n.linkUrl, n.author]).sort(), [
    ['ideas', 'Host a roofing safety workshop', 'gold', 'https://example.com/workshop', fx.b.user.name],
    // The form keeps the last color chosen.
    ['questions', 'Which venue fits forty people', 'gold', null, fx.b.user.name]].sort());

  // Move the idea to In progress.
  const idea = tid('wb-col-ideas').getByTestId('wb-sticky').filter({ hasText: 'Host a roofing safety workshop' });
  await idea.getByTestId('wb-sticky-link').waitFor();
  await idea.getByTestId('wb-move').click();
  await idea.getByTestId('wb-move-doing').click();
  await msg('Saved.');
  await tid('wb-col-doing').getByTestId('wb-sticky').filter({ hasText: 'Host a roofing safety workshop' }).waitFor();
  assert.equal(await tid('wb-col-ideas').getByTestId('wb-sticky').count(), 0);
  d = await ok('GET', `/v1/ecosystem/whiteboards/${id}`, { token });
  assert.equal(d.notes.find(n => n.body === 'Host a roofing safety workshop').lane, 'doing');
  // A business board is private to that business.
  assert.equal((await call('GET', `/v1/ecosystem/whiteboards/${id}`, { token: fx.c.user.token })).status, 404);
  assert.ok(!(await ok('GET', '/v1/ecosystem/whiteboards', { token: fx.c.user.token })).boards.some(x => x.id === id));

  // A board for the Insurance fair room that Beta joined from Gamma's invitation.
  await tid('wb-all').click();
  await tid('wb-board').filter({ hasText: `Q1 plan ${fx.tag}` }).filter({ hasText: '2 notes' }).waitFor();
  await tid('wb-room').filter({ hasText: `Insurance fair ${fx.tag}` }).click();
  await tid('wb-room-title').fill(`Fair booth ${fx.tag}`);
  await tid('wb-room-create').click();
  await page.waitForURL(/\/business\/whiteboard\?id=/);
  const rid = new URL(page.url()).searchParams.get('id');
  await tid('wb-add').waitFor();
  const gl = (await ok('GET', '/v1/ecosystem/whiteboards', { token: fx.c.user.token })).boards.find(x => x.id === rid);
  assert.equal(gl.roomName, `Insurance fair ${fx.tag}`);
  assert.ok(!(await ok('GET', '/v1/ecosystem/whiteboards', { token: fx.a.user.token })).boards.some(x => x.id === rid));
  await ok('POST', `/v1/ecosystem/whiteboards/${rid}/notes`, { token: fx.c.user.token, body: { body: 'Bring the banner stand', lane: 'decisions', color: 'emerald' } });
  await go(`/business/whiteboard?id=${rid}`);
  const gn = tid('wb-col-decisions').getByTestId('wb-sticky').filter({ hasText: 'Bring the banner stand' }).filter({ hasText: fx.c.user.name });
  await gn.getByTestId('wb-remove').click();
  await msg('Saved.');
  assert.equal(await tid('wb-col-decisions').getByTestId('wb-sticky').count(), 0);
  assert.equal((await ok('GET', `/v1/ecosystem/whiteboards/${rid}`, { token: fx.c.user.token })).notes.length, 0);

  // Archive the business board: it leaves the list and takes no more notes.
  await go(`/business/whiteboard?id=${id}`);
  await tid('wb-archive').click();
  await tid('wb-archived').waitFor();
  assert.equal(await tid('wb-add').count(), 0);
  assert.ok(!(await ok('GET', `/v1/ecosystem/whiteboards?businessId=${b.id}`, { token })).boards.some(x => x.id === id));
  assert.equal((await call('POST', `/v1/ecosystem/whiteboards/${id}/notes`, { token, body: { body: 'Late note' } })).json.error, 'board_archived');
});

test('Spotlight interviews on the phone: the owner asks for an interview, the Spotlight team schedules and records it, the owner gives consent from the phone, a second request is canceled, and the published Spotlights match the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const msg = (text) => tid('iv-msg').filter({ hasText: text }).waitFor();
  const b = fx.b.business;
  const list = async () => (await ok('GET', `/v1/spotlight/interviews?businessId=${b.id}`, { token })).interviews;

  await go('/business/interviews');
  await tid('iv-none').waitFor();
  await tid('iv-month').fill('2027-03');
  await tid('iv-topics').fill(`How Beta Bakery ${fx.tag} feeds job sites`);
  await tid('iv-send').click();
  await msg('Saved.');
  const card = tid('iv-request').filter({ hasText: `How Beta Bakery ${fx.tag} feeds job sites` });
  await card.filter({ hasText: 'March 2027 · Requested' }).filter({ hasText: 'Not scheduled yet' }).waitFor();
  assert.equal(await card.getByTestId('iv-consent').count(), 0);
  let iv = (await list()).find(x => x.topics === `How Beta Bakery ${fx.tag} feeds job sites`);
  assert.deepEqual([iv.preferredMonth.slice(0, 10), iv.status, iv.consented], ['2027-03-01', 'requested', false]);

  // The Spotlight team schedules and records it; only then can the owner consent.
  await ok('POST', `/v1/spotlight/interviews/${iv.id}`, { token: fx.admin.token, body: { action: 'schedule', scheduledAt: '2027-03-04T16:00:00Z', location: 'THE NET studio' } });
  await ok('POST', `/v1/spotlight/interviews/${iv.id}`, { token: fx.admin.token, body: { action: 'recorded' } });
  await go('/business/interviews');
  await card.filter({ hasText: 'Recorded, waiting for your consent' }).filter({ hasText: 'THE NET studio' }).waitFor();
  assert.equal(await card.getByTestId('iv-cancel').count(), 0);
  await card.getByTestId('iv-consent').click();
  await msg('Saved.');
  await card.filter({ hasText: 'Approved · Consent given' }).waitFor();
  iv = (await list()).find(x => x.id === iv.id);
  assert.deepEqual([iv.status, iv.consented], ['approved', true]);

  // A second request, canceled by the owner.
  await tid('iv-month').fill('2027-09');
  await tid('iv-topics').fill(`Fall catering ${fx.tag}`);
  await tid('iv-send').click();
  await msg('Saved.');
  const c2 = tid('iv-request').filter({ hasText: `Fall catering ${fx.tag}` });
  await c2.getByTestId('iv-cancel').click();
  await msg('Saved.');
  await c2.filter({ hasText: 'September 2027 · Canceled' }).waitFor();
  assert.equal((await list()).find(x => x.topics === `Fall catering ${fx.tag}`).status, 'canceled');

  // Published Spotlights.
  const fs = (await ok('GET', '/v1/spotlight/features?limit=12', { token })).features;
  assert.equal(await tid('iv-feature').count(), fs.length);
  if (fs.length) await tid('iv-feature').first().filter({ hasText: fs[0].headline }).waitFor();
});

test('CRM automations on the phone: the catalog matches the API, an owner creates an automation, adds a trigger and two steps, sees what blocks publishing, edits and reorders a step, publishes and pauses it, sets the message limit (website RR-229), and every change is the definition the API holds; a bad settings entry is refused', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const msg = (text) => tid('wf-msg').filter({ hasText: text }).waitFor();
  const biz = fx.b.business.id;
  const cat = await ok('GET', '/v1/crm/workflow-catalog', { token });

  await go('/business/workflows');
  await tid('wf-cat-triggers-row').first().waitFor();
  assert.equal(await tid('wf-cat-triggers-row').count(), cat.triggers.length);
  assert.equal(await tid('wf-cat-actions-row').count(), cat.actions.length);
  const ext = cat.triggers.find(x => x.status === 'external');
  await tid('wf-cat-triggers-row').filter({ hasText: ext.ghl }).filter({ hasText: 'Needs an outside account' }).first().waitFor();

  const name = `Welcome ${fx.tag}`;
  await tid('wf-new-name').fill(name);
  await tid('wf-create-send').click();
  await page.waitForURL(/\/business\/workflows\?id=/);
  const id = new URL(page.url()).searchParams.get('id');
  await tid('wf-problem').filter({ hasText: 'Add at least one trigger.' }).waitFor();
  await tid('wf-no-trigger').waitFor();
  const get = async () => (await ok('GET', `/v1/crm/${biz}/workflows/${id}`, { token }));

  // Trigger: Contact Tag. Only runnable triggers are offered.
  assert.equal(await tid('wf-trig-call.status').count(), 0);
  await tid('wf-trig-contact.tag').click();
  await tid('wf-trigger-add').click();
  await msg('Saved.');
  await tid('wf-trigger').filter({ hasText: 'Contact Tag' }).waitFor();

  // Step 1 adds a tag; step 2 adds a note and is chained after step 1 automatically.
  await tid('wf-act-add_tag').click();
  await tid('wf-add-name').fill('Tag them');
  await tid('wf-add-config').fill('{"tag": "welcomed"}');
  await tid('wf-step-add').click();
  await msg('Saved.');
  await tid('wf-step-s1').waitFor();
  await tid('wf-act-add_note').click();
  await tid('wf-add-config').fill('not json');
  await tid('wf-step-add').click();
  await msg('Settings must be a JSON object');
  await tid('wf-add-config').fill('{"body": "Welcome to THE NET network"}');
  await tid('wf-step-add').click();
  await msg('Saved.');
  await tid('wf-step-s2').waitFor();
  let d = (await get()).workflow.definition;
  // Website RR-229: the API fills in the message limit (20 by default).
  assert.deepEqual(d, { triggers: [{ type: 'contact.tag', config: {} }], start: 's1', maxSendsPerContact: 20, steps: [
    { id: 's1', type: 'add_tag', name: 'Tag them', config: { tag: 'welcomed' }, next: 's2' },
    { id: 's2', type: 'add_note', config: { body: 'Welcome to THE NET network' }, next: null }] });
  await tid('wf-step-s1').filter({ hasText: 'First step' }).filter({ hasText: 'then s2' }).waitFor();
  await tid('wf-check').filter({ hasText: 'Ready to publish' }).waitFor();

  // Message limit (website RR-229, V30I-0418): shows the saved limit, refuses a number outside 1 to 200, and saves a new one into the definition.
  await tid('wf-send-limit').getByText('This automation sends at most this many emails and texts to one contact in total.', { exact: false }).waitFor();
  assert.equal(await tid('wf-limit').inputValue(), '20');
  await tid('wf-limit').fill('500');
  await tid('wf-limit-save').click();
  await msg('Enter a whole number from 1 to 200.');
  assert.equal((await get()).workflow.definition.maxSendsPerContact, 20);
  await tid('wf-limit').fill('5');
  await tid('wf-limit-save').click();
  await msg('Saved.');
  assert.equal((await get()).workflow.definition.maxSendsPerContact, 5);
  assert.equal(await tid('wf-limit').inputValue(), '5');

  // Edit step 2 and make it the first step, pointing at step 1; step 1 then ends.
  await tid('wf-step-open-s2').click();
  await tid('wf-step-name-s2').fill('Note first');
  await tid('wf-step-next-s2-s1').click();
  await tid('wf-step-save-s2').click();
  await msg('Saved.');
  await tid('wf-step-open-s1').click();
  await tid('wf-step-next-s1-none').click();
  await tid('wf-step-save-s1').click();
  await msg('Saved.');
  await tid('wf-step-open-s2').click();
  await tid('wf-step-first-s2').click();
  await msg('Saved.');
  await tid('wf-step-s2').filter({ hasText: 'Note first' }).filter({ hasText: 'First step · then s1' }).waitFor();
  d = (await get()).workflow.definition;
  assert.equal(d.start, 's2');
  assert.deepEqual(d.steps.map(s => [s.id, s.name ?? null, s.next]), [['s1', 'Tag them', null], ['s2', 'Note first', 's1']]);

  // Publish, then pause; the status matches the API.
  await tid('wf-publish').click();
  await msg('Saved.');
  await tid('wf-status').filter({ hasText: 'Published · live version 1' }).waitFor();
  let w = (await get()).workflow;
  assert.deepEqual([w.status, w.publishedVersion], ['published', 1]);
  await ok('POST', `/v1/crm/${biz}/workflows/${id}/enroll`, { token, body: { contactIds: [fx.contactIds[0]] } });
  await tid('wf-pause').click();
  await msg('Saved.');
  await tid('wf-status').filter({ hasText: 'Paused' }).waitFor();
  assert.equal((await get()).workflow.status, 'paused');

  // A removed trigger shows the publishing problem again, and the list matches the API.
  await tid('wf-trigger-remove-0').click();
  await msg('Saved.');
  await tid('wf-problem').filter({ hasText: 'Add at least one trigger.' }).waitFor();
  await tid('wf-all').click();
  const row = (await ok('GET', `/v1/crm/${biz}/workflows`, { token })).workflows.find(x => x.id === id);
  await tid('wf-row').filter({ hasText: name }).filter({ hasText: `Paused · updated` }).filter({ hasText: `${row.activeEnrollments} running · ${row.completedEnrollments} finished` }).waitFor();
  assert.equal(row.activeEnrollments + row.completedEnrollments, 1);
  await ok('POST', `/v1/crm/${biz}/workflows/${id}/archive`, { token, body: {} });
});

test('Share Kit on the phone: an approved item about another member is shared with a tracked link made once, copying puts the caption and link on the clipboard, the channel buttons log intent only, a recorded post and a tracked click count separately, and the featured business withdraws its own item, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const biz = fx.b.business.id;
  const items = async () => (await ok('GET', `/v1/share-kit/items?businessId=${biz}`, { token })).items;

  // Alpha adds a photo about itself, which is approved by that act; Beta adds one about itself.
  const theirs = await ok('POST', '/v1/spotlight/library', { token: fx.a.user.token, body: { businessId: fx.a.business.id, kind: 'photo', title: `Ribbon cutting ${fx.tag}`, url: 'https://thenetdfw.com/photos/ribbon.jpg', caption: 'Our new shop opened downtown.' } });
  const mine = await ok('POST', '/v1/spotlight/library', { token, body: { businessId: biz, kind: 'graphic', title: `Holiday hours ${fx.tag}`, url: 'https://thenetdfw.com/graphics/hours.png' } });

  await go('/business');
  await tid('menu-share-kit').click();
  await tid('share-kit').waitFor();
  const card = tid('sk-item').filter({ hasText: `Ribbon cutting ${fx.tag}` });
  await card.filter({ hasText: `About ${fx.a.name} · Photo` }).filter({ hasText: 'Our new shop opened downtown.' }).waitFor();
  await card.getByTestId('sk-link').filter({ hasText: 'Made when you first copy or share' }).waitFor();
  assert.equal(await tid('sk-item').count(), (await items()).length);
  assert.equal(await card.getByTestId('sk-withdraw-open').count(), 0);

  // Copy caption makes the tracked link once and puts caption and link on the clipboard.
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  await card.getByTestId('sk-copy-caption').click();
  await card.getByTestId('sk-msg').filter({ hasText: 'Caption copied with your link.' }).waitFor();
  let it = (await items()).find(x => x.id === theirs.id);
  assert.match(it.trackedLink, /\/s\/[A-Za-z0-9_-]{16}$/);
  await card.getByTestId('sk-link').filter({ hasText: it.trackedLink }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `Our new shop opened downtown. ${it.trackedLink}`);
  await card.getByTestId('sk-copy-link').click();
  await card.getByTestId('sk-msg').filter({ hasText: 'Link copied.' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), it.trackedLink);
  assert.equal((await items()).find(x => x.id === theirs.id).trackedLink, it.trackedLink);

  // Share: where the device has no share sheet, the channel buttons show. A channel use is intent only.
  await page.evaluate(() => { try { delete Navigator.prototype.share; } catch {} });
  await card.getByTestId('sk-share').click();
  await card.getByTestId('sk-ch-linkedin').waitFor();
  const pop = ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null);
  await card.getByTestId('sk-ch-linkedin').click();
  const p2 = await pop; if (p2) await p2.close();
  let st = null;
  for (let n = 0; n < 20; n++) { st = await ok('GET', `/v1/share-kit/items/${theirs.id}/stats?businessId=${biz}`, { token }); if (st.intents.some(x => x.action === 'channel')) break; await page.waitForTimeout(250); }
  assert.deepEqual(st.intents.map(x => [x.action, x.channel, x.n]), [['channel', 'linkedin', 1], ['copy_caption', null, 1], ['copy_link', null, 1]]);
  assert.deepEqual([st.scope, st.confirmedPosts, st.trackedClicks], ['your business', 0, 0]);

  // Beta records the post, and someone follows the tracked link once.
  await card.getByTestId('sk-posted').click();
  await card.getByTestId('sk-pl-linkedin').click();
  await card.getByTestId('sk-post-url').fill(`https://www.linkedin.com/posts/beta-${fx.tag}`);
  await card.getByTestId('sk-record').click();
  await card.getByTestId('sk-msg').filter({ hasText: 'Saved.' }).waitFor();
  const shares = (await ok('GET', `/v1/spotlight/shares?businessId=${biz}`, { token })).shares;
  assert.ok(shares.some(x => x.url === `https://www.linkedin.com/posts/beta-${fx.tag}` && x.featured.businessId === fx.a.business.id));
  const tok = it.trackedLink.split('/s/')[1];
  assert.equal((await ok('GET', `/v1/share-kit/go/${tok}`, {})).url, 'https://thenetdfw.com/photos/ribbon.jpg');
  await page.reload(); await page.waitForLoadState('networkidle');
  it = (await items()).find(x => x.id === theirs.id);
  assert.deepEqual(it.counts, { intents: 3, confirmedPosts: 1, trackedClicks: 1 });
  await tid('sk-item').filter({ hasText: `Ribbon cutting ${fx.tag}` }).getByTestId('sk-counts').filter({ hasText: '3 kit uses · 1 confirmed posts · 1 tracked clicks (your business)' }).waitFor();

  // Beta's own item: about your business, counts across all members, and withdrawn with a reason.
  const own = tid('sk-item').filter({ hasText: `Holiday hours ${fx.tag}` });
  await own.filter({ hasText: 'About your business · Graphic' }).waitFor();
  await own.getByTestId('sk-counts').filter({ hasText: '(all members)' }).waitFor();
  assert.equal(await own.getByTestId('sk-posted').count(), 0);
  await own.getByTestId('sk-withdraw-open').click();
  await own.getByTestId('sk-reason').fill('Hours changed');
  await own.getByTestId('sk-withdraw').click();
  await own.waitFor({ state: 'detached' });
  assert.ok(!(await items()).some(x => x.id === mine.id));
  const lib = (await ok('GET', `/v1/spotlight/library?businessId=${biz}`, { token })).items.find(x => x.id === mine.id);
  assert.equal(lib.withdrawn.reason, 'Hours changed');
  assert.ok(lib.withdrawn.at);
});

test('industry communities on the phone: a member joins a community from the list, its page shows the industries, directory, moderators, members, opportunities and events the API returns, introductions and referrals open with the business filled in, the group messages open the room, a moderator removes a member, and the member leaves, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const ind = Number(execFileSync('psql', [DB, '-qtAX', '-c', `select id from industries where slug = 'construction'`]).toString().trim());
  const name = `Builders ${fx.tag}`;
  const cm = await ok('POST', '/v1/communities', { token: fx.admin.token, body: { name, description: 'Contractors and trades in Dallas.', industryIds: [ind] } });
  await ok('POST', `/v1/communities/${cm.id}/moderators`, { token: fx.admin.token, body: { userId: fx.a.user.id } });
  const detail = async () => ok('GET', `/v1/communities/${cm.slug}`, { token });

  await go('/business');
  await tid('menu-communities').click();
  await tid('communities').waitFor();
  const card = tid('cm-card').filter({ hasText: name });
  await card.getByTestId('cm-meta').filter({ hasText: 'Industries: Construction · 1 member' }).waitFor();
  await card.getByTestId('cm-join').filter({ hasText: 'Join' }).click();
  await tid('cm-msg').filter({ hasText: 'You joined the community.' }).waitFor();
  await card.filter({ hasText: 'Joined' }).getByTestId('cm-meta').filter({ hasText: '2 members' }).waitFor();
  let d = await detail();
  assert.deepEqual([d.community.joined, d.community.members, d.community.canModerate], [true, 2, false]);

  // The community page.
  await card.getByTestId('cm-open').click();
  await page.waitForURL(new RegExp(`/business/community/${cm.slug}$`));
  await tid('cm-head').filter({ hasText: 'Industries: Construction · 2 members' }).waitFor();
  assert.equal(await tid('cm-business').count(), d.directory.length);
  assert.ok(d.directory.some(b => b.businessId === fx.a.business.id));
  assert.equal(await tid('cm-post').count(), d.feed.length);
  assert.equal(await tid('cm-opp').count(), d.opportunities.length);
  assert.equal(await tid('cm-event').count(), d.events.length);
  assert.equal(await tid('cm-sponsor').count(), d.sponsors.length);
  assert.deepEqual(await tid('cm-moderator').allTextContents(), [fx.a.user.name]);
  assert.deepEqual((await tid('cm-person').allTextContents()).sort(), d.people.map(p => `${p.name}${p.moderator ? ' (moderator)' : ''}`).sort());
  assert.equal(await tid('cm-remove').count(), 0);

  // Introductions and referrals open with the business filled in.
  const alpha = tid('cm-business').filter({ hasText: fx.a.name });
  await alpha.getByTestId('cm-intro').click();
  await page.waitForURL(/\/business\/introductions\?/);
  await tid('introductions').filter({ hasText: fx.a.name }).waitFor();
  await page.goBack();
  await tid('cm-business').filter({ hasText: fx.a.name }).getByTestId('cm-referral').click();
  await page.waitForURL(/\/business\/referrals\?/);
  await tid('referral-to').filter({ hasText: fx.a.name }).waitFor();
  await page.goBack();

  // Group messages open the community's room.
  await tid('cm-room').click();
  await page.waitForURL(new RegExp(`/business/room/${d.community.room.split('id=')[1]}$`));
  await page.goBack();

  // Gamma joins; the administrator names Beta a moderator, and Beta removes Gamma.
  await ok('POST', `/v1/communities/${cm.id}/join`, { token: fx.c.user.token, body: {} });
  await ok('POST', `/v1/communities/${cm.id}/moderators`, { token: fx.admin.token, body: { userId: fx.b.user.id } });
  await go(`/business/community/${cm.slug}`);
  const gamma = tid('cm-person').filter({ hasText: fx.c.user.name });
  await gamma.getByTestId('cm-remove').click();
  await tid('cm-msg').filter({ hasText: 'Removed from the community.' }).waitFor();
  await gamma.waitFor({ state: 'detached' });
  d = await detail();
  assert.ok(!d.people.some(p => p.userId === fx.c.user.id));
  assert.equal(d.community.canModerate, true);

  // Beta leaves from the community page.
  await tid('cm-join').filter({ hasText: 'Leave community' }).click();
  await tid('cm-msg').filter({ hasText: 'You left the community.' }).waitFor();
  await tid('cm-join').filter({ hasText: 'Join community' }).waitFor();
  assert.equal((await detail()).community.joined, false);
  await ok('PATCH', `/v1/communities/${cm.id}`, { token: fx.admin.token, body: { status: 'archived' } });
});

test('My Numbers lead sources on the phone: leads added this month are grouped by their original source with opportunities, conversions and won value as the API counts them, each lead shows its result, and the CSV download is the API file', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const biz = fx.b.business.id; const base = `/v1/crm/${biz}`;
  // A lead from an event that turns into a won job.
  const sales = (await ok('GET', `${base}/pipelines`, { token })).pipelines.find(p => p.kind === 'sales');
  const c = (await ok('POST', `${base}/contacts`, { token, body: { firstName: 'Mixer', lastName: `Guest ${fx.tag}`, source: 'event', sourceDetail: 'Spring mixer', allowDuplicate: true } })).contact;
  const o = (await ok('POST', `${base}/opportunities`, { token, body: { pipelineId: sales.id, name: `Mixer job ${fx.tag}`, contactId: c.id, valueCents: 120000 } })).opportunity;
  await ok('PATCH', `${base}/opportunities/${o.id}`, { token, body: { stage: 'won' } });
  const api = await ok('GET', `/v1/revenue-reports/lead-sources?businessId=${biz}&period=month`, { token });
  const ev = api.sources.find(x => x.source === 'event');
  assert.ok(ev.leads >= 1 && ev.converted >= 1 && ev.wonValueCents >= 120000);

  await go('/business/numbers');
  await tid('lead-sources').waitFor();
  assert.equal(await tid('lead-source').count(), api.sources.length);
  const money = (c) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: c % 100 === 0 ? 0 : 2 }).format(c / 100);
  const label = { manual: 'Added by hand', event: 'Event' };
  for (const x of api.sources) {
    await tid('lead-source').filter({ hasText: label[x.source] ?? x.label })
      .filter({ hasText: `Leads ${x.leads} · With an opportunity ${x.withOpportunity} · Converted ${x.converted} · Conversion ${x.conversionPercent == null ? 'Not available' : `${x.conversionPercent}%`} · Won value ${money(x.wonValueCents)}` }).waitFor();
  }
  await tid('lead-sources').filter({ hasText: api.definition }).waitFor();

  // Each lead and its result.
  const rec = await ok('GET', `/v1/revenue-reports/metrics/records?businessId=${biz}&period=month&metric=crm_leads`, { token });
  await tid('lead-records-open').click();
  await tid('lead-records').waitFor();
  assert.equal(await tid('lead-record').count(), rec.rows.length);
  await tid('lead-record').filter({ hasText: `Mixer Guest ${fx.tag}` }).filter({ hasText: 'Event · Spring mixer · Won · $1,200' }).waitFor();

  // The CSV is the API's file.
  const want = await fetch(`${API}/v1/revenue-reports/metrics.csv?businessId=${biz}&period=month&report=lead_sources`, { headers: { authorization: `Bearer ${token}`, 'x-thenet-association': 'the-net' } }).then(r => r.text());
  const dl = page.waitForEvent('download');
  await tid('lead-sources-csv').click();
  const d = await dl;
  assert.match(d.suggestedFilename(), /^lead-sources-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.equal(readFileSync(await d.path(), 'utf8'), want);
  assert.ok(want.split('\r\n')[0].startsWith('Period,From,To,Source,Leads'));
});

test('matchmaking by service territory, capability and qualification on the phone: My Profile saves the territory, who the business serves and its qualifications, and each new filter on Find me someone like this gives the API’s matches with the territory and qualifications on every card', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const b = fx.b.business; const c = fx.c.business;
  const bizB = async () => (await ok('GET', `/v1/businesses/by-slug/${b.slug}`, { token })).business;

  await go('/business/profile');
  const mp = tid('pf-match');
  await mp.waitFor();
  await mp.getByTestId('mp-area').fill(`Fort Worth and Tarrant County ${fx.tag}`);
  await mp.getByTestId('mp-scope-regional').click();
  await mp.getByTestId('mp-quals').fill(`Licensed caterer, ServSafe ${fx.tag}`);
  await mp.getByTestId('mp-save').click();
  await mp.getByTestId('mp-msg').filter({ hasText: 'Saved.' }).waitFor();
  const now = await bizB();
  assert.deepEqual([now.serviceArea, now.serviceScope, now.qualifications], [`Fort Worth and Tarrant County ${fx.tag}`, 'regional', `Licensed caterer, ServSafe ${fx.tag}`]);

  // Gamma serves Arlington and lists a qualification. A member's own business is never suggested to them, so Beta looks for Gamma.
  await ok('PATCH', `/v1/businesses/${c.id}`, { token: fx.c.user.token, body: { serviceArea: `Arlington and Tarrant County ${fx.tag}`, serviceScope: 'regional', qualifications: `OSHA 30 ${fx.tag}` } });

  const api = async (q) => (await ok('GET', `/v1/matchmaker/like-this?kind=business&id=${fx.a.business.id}${q}`, { token })).matches;
  const names = async () => (await tid('like-match').allInnerTexts()).map(x => x.split('\n')[0]);
  const count = (n) => page.waitForFunction((n) => document.querySelectorAll('[data-testid="like-match"]').length === n || (n === 0 && document.querySelector('[data-testid="like-empty"]')), n);
  const filter = async (k, v) => {
    for (const f of ['territory', 'capability', 'qualification']) await tid(`mf-${f}`).fill(f === k ? v : '');
    await tid('mf-apply').click();
  };
  await go(`/like-this?kind=business&id=${fx.a.business.id}`);
  await tid('match-filters').waitFor();
  await count((await api('')).length);

  // Territory: every word must appear in the city, region or service area.
  await filter('territory', `Tarrant ${fx.tag}`);
  let m = await api(`&territory=${encodeURIComponent(`Tarrant ${fx.tag}`)}`);
  assert.deepEqual(m.map(x => x.businessId), [c.id]);
  await count(1);
  assert.deepEqual(await names(), [fx.c.name]);
  const gamma = tid('like-match').filter({ hasText: fx.c.name });
  assert.ok((await gamma.getByTestId('match-profile').innerText()).includes(`Service territory: Arlington and Tarrant County ${fx.tag}\nQualifications: OSHA 30 ${fx.tag}`));
  await gamma.getByTestId('like-reason').filter({ hasText: `Serves Tarrant ${fx.tag}` }).waitFor();
  await filter('territory', `Austin ${fx.tag}`);
  assert.equal((await api(`&territory=${encodeURIComponent(`Austin ${fx.tag}`)}`)).length, 0);
  await tid('like-empty').waitFor();

  // A business serving customers nationwide covers any territory.
  await ok('PATCH', `/v1/businesses/${c.id}`, { token: fx.c.user.token, body: { serviceArea: '', serviceScope: 'national' } });
  await filter('territory', `Tarrant ${fx.tag}`);
  await filter('territory', `Austin ${fx.tag}`);
  m = await api(`&territory=${encodeURIComponent(`Austin ${fx.tag}`)}`);
  assert.deepEqual(m.map(x => x.businessId), [c.id]);
  await count(1);
  assert.ok((await gamma.getByTestId('match-profile').innerText()).includes(`Service territory: Nationwide\nQualifications: OSHA 30 ${fx.tag}`));
  await gamma.getByTestId('like-reason').filter({ hasText: m[0].reasons.find(r => r.startsWith('Covers')) }).waitFor();

  // Qualification on its own.
  await filter('qualification', `OSHA ${fx.tag}`);
  m = await api(`&qualification=${encodeURIComponent(`OSHA ${fx.tag}`)}`);
  assert.deepEqual(m.map(x => x.businessId), [c.id]);
  await count(1);
  await gamma.getByTestId('like-reason').filter({ hasText: `Lists the qualification: OSHA ${fx.tag}` }).waitFor();
  await filter('qualification', `Plumbing license ${fx.tag}`);
  await tid('like-empty').waitFor();

  // Capability reads services, summary, offers and listings: a word nobody lists leaves no matches.
  await filter('capability', `zeppelin${fx.tag}`);
  assert.equal((await api(`&capability=${encodeURIComponent(`zeppelin${fx.tag}`)}`)).length, 0);
  await tid('like-empty').waitFor();
  await filter('capability', 'Commercial services');
  m = await api('&capability=Commercial%20services');
  await count(m.length);
  assert.deepEqual(await names(), m.map(x => x.name));
});

test('Share Scoreboard on the phone: the explanation of a share shows on the member’s Shares screen and on the public scoreboard, the leaders for the Central month match the public API in order, a leader opens its member page, and a visitor without a session can read it and is sent to sign in to record a share', async () => {
  const pub = (await call('GET', '/v1/spotlight/scoreboard/public', {})).json;
  assert.ok(pub.leaders.length >= 1, 'the earlier share tests recorded shares this month');
  const month = new Date(`${pub.month.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const one = (n, a, b) => `${n} ${n === 1 ? a : b}`;

  await go('/business/shares');
  await tid('scoreboard-explained').filter({ hasText: 'What a share is and how the ranking works' }).filter({ hasText: 'The ranking starts over on the first of each month.' }).waitFor();
  await tid('shares-leaders').click();
  await page.waitForURL(/\/scoreboard$/);
  await tid('public-scoreboard').filter({ hasText: `Leaders for ${month}` }).waitFor();
  assert.equal(await tid('leader').count(), pub.leaders.length);
  for (const [i, l] of pub.leaders.entries()) {
    await tid('leader').nth(i).filter({ hasText: `${i + 1}. ${l.name}` }).filter({ hasText: `${one(l.membersFeatured, 'member', 'members')} featured · ${one(l.received, 'share', 'shares')} received` }).filter({ hasText: one(l.given, 'share', 'shares') }).waitFor();
  }
  assert.equal(await tid('scoreboard-join').count(), 0);
  await tid('leader').first().getByText(`1. ${pub.leaders[0].name}`).click();
  await page.waitForURL(new RegExp(`/m/${pub.leaders[0].slug}$`));
  await go('/discover');
  await tid('discover-scoreboard').click();
  await page.waitForURL(/\/scoreboard$/);
  await tid('scoreboard-record').click();
  await page.waitForURL(/\/business\/shares$/);

  // A visitor with no session.
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  try {
    await g.goto(`${APP}/scoreboard`); await g.waitForLoadState('networkidle');
    await g.getByTestId('scoreboard-explained').waitFor();
    assert.equal(await g.getByTestId('leader').count(), pub.leaders.length);
    await g.getByTestId('scoreboard-join').filter({ hasText: 'Not a member yet: apply for membership' }).waitFor();
    await g.getByTestId('scoreboard-record').click();
    await g.waitForURL(/\/sign-in$/);
  } finally { await gctx.close(); }
});

test('members and map, chapters and the publishing calendar on the phone: the member list and city groups match the API, search narrows it, a member card opens the business page and a referral with the business filled in, a business joins and leaves a chapter, and a post scheduled on the calendar is saved for the Central time chosen and shows on its day with the hosted events', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const all = await ok('GET', '/v1/classroom/members', { token });
  await go('/business/members');
  await tid('mb-card').first().waitFor();
  assert.equal(await tid('mb-card').count(), all.members.length);
  const gamma = all.members.find(m => m.businessId === fx.c.business.id);
  const found = await ok('GET', `/v1/classroom/members?q=${encodeURIComponent(gamma.business)}`, { token });
  await tid('mb-q').fill(gamma.business); await tid('mb-search').click();
  await page.waitForFunction(n => document.querySelectorAll('[data-testid="mb-card"]').length === n, found.members.length);
  const card = tid('mb-card').filter({ hasText: gamma.business }).first();
  await card.getByTestId('mb-refer').click();
  await page.waitForURL(/\/business\/referrals\?/);
  await tid('referral-to').filter({ hasText: gamma.business }).waitFor();
  await go('/business/members');
  await tid('mb-q').fill(gamma.business); await tid('mb-search').click();
  await page.waitForFunction(n => document.querySelectorAll('[data-testid="mb-card"]').length === n, found.members.length);
  await tid('mb-card').filter({ hasText: gamma.business }).first().getByTestId('mb-profile').click();
  await page.waitForURL(new RegExp(`/m/${gamma.slug}$`));
  await go('/business/members');
  await tid('mb-tab-map').click();
  await tid('mb-map').waitFor();
  assert.equal(await tid('mb-city').count(), all.byCity.length);
  for (const c of all.byCity) await tid('mb-city').filter({ hasText: `${c.place} · ${c.count}` }).first().waitFor();

  // Chapters: the office opens one, Beta's business joins and leaves.
  const name = `North Dallas ${fx.tag}`;
  const ch = await ok('POST', '/v1/ecosystem/chapters', { token: fx.admin.token, body: { name, city: 'Richardson', region: 'TX', meets: 'Second Tuesday, 7:30 AM' } });
  await tid('mb-tab-chapters').click();
  const cc = tid('ch-card').filter({ hasText: name });
  await cc.filter({ hasText: 'Forming' }).filter({ hasText: 'Richardson, TX · Second Tuesday, 7:30 AM' }).filter({ hasText: '0 member businesses' }).waitFor();
  await cc.getByTestId('ch-join').filter({ hasText: 'Join chapter' }).click();
  await tid('ch-msg').filter({ hasText: 'Your business joined the chapter.' }).waitFor();
  await cc.filter({ hasText: '1 member business' }).waitFor();
  let api = (await ok('GET', `/v1/ecosystem/chapters?businessId=${fx.b.business.id}`, { token })).chapters.find(x => x.id === ch.id);
  assert.equal(api.joined, true); assert.equal(api.members, 1);
  await cc.getByTestId('ch-join').filter({ hasText: 'Leave chapter' }).click();
  await tid('ch-msg').filter({ hasText: 'Your business left the chapter.' }).waitFor();
  api = (await ok('GET', `/v1/ecosystem/chapters?businessId=${fx.b.business.id}`, { token })).chapters.find(x => x.id === ch.id);
  assert.equal(api.joined, false); assert.equal(api.members, 0);

  // Publishing calendar: schedule a post for tomorrow at 9:45 AM Central.
  const ct = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const tomorrow = ct(new Date(Date.now() + 36 * 3600e3));
  const body = `Calendar post ${fx.tag}`;
  await go('/business/publishing');
  await tid('pc-form').waitFor();
  await tid('pc-kind-education').click();
  await tid('pc-body').fill(body); await tid('pc-date').fill(tomorrow); await tid('pc-time').fill('09:45');
  await tid('pc-submit').click();
  await tid('pc-msg').filter({ hasText: 'Scheduled. It publishes at the time you chose.' }).waitFor();
  const month = tomorrow.slice(0, 7);
  const cal = await ok('GET', `/v1/ecosystem/publishing?businessId=${fx.b.business.id}&month=${month}`, { token });
  const mine = cal.items.find(i => i.type === 'post' && i.title === body);
  assert.equal(mine.status, 'scheduled'); assert.equal(mine.kind, 'education');
  const atCt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(mine.at));
  const [mm, dd, yy] = atCt.split(', ')[0].split('/');
  assert.equal(`${yy}-${mm}-${dd} ${atCt.split(', ')[1]}`, `${tomorrow} 09:45`);
  const label = new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  await tid('pc-month').filter({ hasText: label }).waitFor();
  assert.equal(await tid('pc-item-post').count() + await tid('pc-item-event').count(), cal.items.length);
  assert.equal(await tid('pc-item-event').count(), cal.items.filter(i => i.type === 'event').length);
  const dayLbl = new Date(`${tomorrow}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const item = tid('pc-day').filter({ hasText: dayLbl }).getByTestId('pc-item-post').filter({ hasText: body });
  const tm = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }).format(new Date(mine.at));
  await item.filter({ hasText: `Scheduled · ${tm} · Tip or lesson` }).waitFor();
  await tid('pc-next').click(); await tid('pc-prev').click();
  await item.click();
  await page.waitForURL(/\/business\/my-posts\?status=scheduled/);
  await tid('my-posts').getByText(body).first().waitFor();
  await ok('DELETE', `/v1/social/posts/${mine.id}`, { token });
});

test('community forum, resources and government opportunities on the phone: a moderator who has not joined sees the join notes, the member starts a topic, replies, and the moderator locks, unlocks and removes; moderators add and remove a resource, post a bid and a grant with the official source and check time, record a new check and close one; members track the bid in their bids and save the grant to their grant leads, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const ind = Number(execFileSync('psql', [DB, '-qtAX', '-c', `select id from industries where slug = 'construction'`]).toString().trim());
  const cm = await ok('POST', '/v1/communities', { token: fx.admin.token, body: { name: `Forum ${fx.tag}`, description: 'Forum test.', industryIds: [ind] } });
  await ok('POST', `/v1/communities/${cm.id}/moderators`, { token: fx.admin.token, body: { userId: fx.b.user.id } });
  const detail = () => ok('GET', `/v1/communities/${cm.slug}`, { token });
  // Naming a moderator also joins them; Beta leaves so the page shows what a moderator who is not a member sees.
  await ok('POST', `/v1/communities/${cm.id}/join`, { token, body: { leave: true } });
  assert.equal((await detail()).community.joined, false);

  await go(`/business/community/${cm.slug}`);
  await tid('cm-forum').waitFor();
  await tid('cm-no-topics').waitFor(); await tid('cm-no-resources').waitFor(); await tid('cm-no-bids').waitFor(); await tid('cm-no-grants').waitFor();
  await tid('cm-topic-join').filter({ hasText: 'Join the community to start a topic or reply.' }).waitFor();
  assert.equal(await tid('cm-topic-form').count(), 0);

  // Resources (moderator).
  await tid('cm-res-title').fill('SBA size standards'); await tid('cm-res-kind-official_source').click();
  await tid('cm-res-url').fill('http://www.sba.gov/size'); await tid('cm-res-source').fill('U.S. Small Business Administration'); await tid('cm-res-review').fill('2027-06-30');
  await tid('cm-res-send').click();
  await tid('cm-msg').filter({ hasText: 'Use a web address that starts with https://.' }).waitFor();
  await tid('cm-res-url').fill('https://www.sba.gov/document/support-table-size-standards'); await tid('cm-res-desc').fill('Size standards by NAICS code.');
  await tid('cm-res-send').click();
  await tid('cm-msg').filter({ hasText: 'Resource added.' }).waitFor();
  const r1 = (await detail()).resources;
  assert.equal(r1.length, 1); assert.equal(r1[0].kind, 'official_source'); assert.equal(r1[0].reviewOn, '2027-06-30');
  await tid('cm-resource').filter({ hasText: 'Official source' }).filter({ hasText: 'SBA size standards' }).filter({ hasText: 'U.S. Small Business Administration · review by 2027-06-30' }).filter({ hasText: 'Size standards by NAICS code.' }).waitFor();
  await tid('cm-resource-remove').click();
  await tid('cm-msg').filter({ hasText: 'Resource removed.' }).waitFor();
  assert.equal((await detail()).resources.length, 0);

  // A bid posted on the phone with its due time in Central and an estimate, and a grant.
  const ct = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const due = ct(new Date(Date.now() + 20 * 864e5));
  await tid('cm-opp-kind-bid').click(); await tid('cm-opp-title').fill(`Roof repairs ${fx.tag}`); await tid('cm-opp-issuer').fill('City of Dallas'); await tid('cm-opp-level-city').click();
  await tid('cm-opp-number').fill('CIZ-2027-01'); await tid('cm-opp-url').fill('https://www.dallascityhall.com/procurement'); await tid('cm-opp-date').fill(due); await tid('cm-opp-time').fill('14:00');
  await tid('cm-opp-est').fill('85,000'); await tid('cm-opp-summary').fill('Roof repairs at two recreation centers.');
  await tid('cm-opp-send').click();
  await tid('cm-msg').filter({ hasText: 'Opportunity posted.' }).waitFor();
  await tid('cm-opp-kind-grant').click(); await tid('cm-opp-title').fill(`Workforce training grant ${fx.tag}`); await tid('cm-opp-issuer').fill('Texas Workforce Commission');
  await tid('cm-opp-url').fill('https://www.twc.texas.gov/programs/skills-development'); await tid('cm-opp-send').click();
  await tid('cm-msg').filter({ hasText: 'Opportunity posted.' }).waitFor();
  let d1 = await detail();
  const bid = d1.bids[0], grant = d1.grants[0];
  assert.equal(bid.level, 'city'); assert.equal(bid.estValueCents, 8500000); assert.equal(bid.number, 'CIZ-2027-01');
  const dueCt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(new Date(bid.dueAt));
  assert.equal(ct(new Date(bid.dueAt)), due); assert.equal(dueCt, '14:00');
  const dt = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' });
  const bidRow = tid('cm-bid').filter({ hasText: bid.title });
  await bidRow.filter({ hasText: `City of Dallas · CIZ-2027-01 · due ${dt(bid.dueAt)} · estimated $85,000` }).filter({ hasText: 'Roof repairs at two recreation centers.' }).waitFor();
  await bidRow.getByTestId('cm-checked').filter({ hasText: `Source checked ${dt(bid.sourceCheckedAt)} by ${bid.sourceCheckedBy}` }).waitFor();
  await tid('cm-grant').filter({ hasText: grant.title }).filter({ hasText: 'Texas Workforce Commission' }).waitFor();
  assert.equal(await tid('cm-track').count(), 0, 'tracking needs community membership');
  // A new source check moves the check time.
  await new Promise(r => setTimeout(r, 1100));
  await tid('cm-grant').getByTestId('cm-checked-today').click();
  await tid('cm-msg').filter({ hasText: 'Saved.' }).waitFor();
  assert.ok(new Date((await detail()).grants[0].sourceCheckedAt) > new Date(grant.sourceCheckedAt));

  // Join, then the forum opens.
  await tid('cm-join').click();
  await tid('cm-topic-form').waitFor();
  await tid('cm-topic-title').fill(`Lien waivers ${fx.tag}`); await tid('cm-topic-body').fill('Which lien waiver forms do you use for subcontractors?');
  await tid('cm-topic-send').click();
  await tid('cm-msg').filter({ hasText: 'Topic started.' }).waitFor();
  const topic = (await detail()).forum[0];
  await tid('cm-topic').filter({ hasText: `${topic.author} · 0 replies` }).getByText(`Lien waivers ${fx.tag}`).click();
  await page.waitForURL(new RegExp(`/business/discussion/${topic.id}$`));
  await tid('disc-community').filter({ hasText: `Back to the forum: Forum ${fx.tag}` }).waitFor();
  await tid('disc-reply-body').fill('We use the Texas statutory forms.'); await tid('disc-reply-send').click();
  await tid('disc-reply').filter({ hasText: 'We use the Texas statutory forms.' }).waitFor();
  await tid('disc-lock').filter({ hasText: 'Lock topic' }).click();
  await tid('disc-locked').waitFor();
  assert.equal((await ok('GET', `/v1/network/discussions/${topic.id}`, { token })).discussion.locked, true);
  await tid('disc-lock').filter({ hasText: 'Unlock topic' }).click();
  await tid('disc-reply-form').waitFor();
  await tid('disc-reply-remove').click();
  await tid('disc-msg').filter({ hasText: 'Reply removed.' }).waitFor();
  assert.equal((await ok('GET', `/v1/network/discussions/${topic.id}`, { token })).replies.length, 0);
  await tid('disc-remove').click();
  await page.waitForURL(new RegExp(`/business/community/${cm.slug}$`));
  await tid('cm-no-topics').waitFor();
  assert.equal((await detail()).forum.length, 0);

  // Track the bid and save the grant.
  await tid('cm-bid').filter({ hasText: bid.title }).getByTestId('cm-track').filter({ hasText: 'Track in my bids' }).click();
  await page.waitForURL(/\/business\/bids$/);
  await tid('bids').getByText(bid.title).first().waitFor();
  await go(`/business/community/${cm.slug}`);
  await tid('cm-grant').filter({ hasText: grant.title }).getByTestId('cm-track').filter({ hasText: 'Save to my grant leads' }).click();
  await page.waitForURL(/\/business\/grant-leads$/);
  await tid('grant-lead').filter({ hasText: grant.title }).waitFor();
  const row = execFileSync('psql', [DB, '-qtAX', '-c', `select count(*) from gov_bids where business_id = '${fx.b.business.id}' and community_opportunity_id = '${bid.id}' and source_checked_at is not null`]).toString().trim();
  assert.equal(row, '1');
  const lead = execFileSync('psql', [DB, '-qtAX', '-c', `select count(*) from grant_leads where business_id = '${fx.b.business.id}' and external_id = 'community-${grant.id}' and source_checked_at is not null`]).toString().trim();
  assert.equal(lead, '1');
  // Close the bid: members no longer see a track button on it, the moderator sees it as Closed.
  await go(`/business/community/${cm.slug}`);
  await tid('cm-bid').filter({ hasText: bid.title }).getByTestId('cm-mark-closed').click();
  await tid('cm-msg').filter({ hasText: 'Saved.' }).waitFor();
  await tid('cm-bid').filter({ hasText: `${bid.title} · Closed` }).waitFor();
  assert.equal(await tid('cm-bid').filter({ hasText: bid.title }).getByTestId('cm-track').count(), 0);
  assert.equal((await detail()).bids[0].status, 'closed');
  await ok('POST', `/v1/communities/${cm.id}/moderators`, { token: fx.admin.token, body: { userId: fx.b.user.id, remove: true } });
});

test('public industry communities, government bids and grant opportunities on the phone: Discover opens each page, each lists exactly what the public API returns with the official source and check time, a member opens a community, and a visitor without a session is sent to sign in or to apply', async () => {
  const cms = (await call('GET', '/v1/communities/public', {})).json.communities;
  const bids = (await call('GET', '/v1/communities/public/opportunities?kind=bid', {})).json.opportunities;
  const grants = (await call('GET', '/v1/communities/public/opportunities?kind=grant', {})).json.opportunities;
  assert.ok(cms.length >= 1 && grants.length >= 1, 'the community tests left public communities and an open grant');
  const dt = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' });
  const LV = { federal: 'Federal', state: 'State', county: 'County', city: 'City', school_district: 'School district', transit: 'Transit authority', other: 'Other' };

  await go('/discover');
  await tid('discover-communities').click();
  await page.waitForURL(/\/communities$/);
  await tid('public-communities').getByText('Members working in the same industries').waitFor();
  await tid('pub-community').first().waitFor();
  assert.equal(await tid('pub-community').count(), cms.length);
  for (const c of cms) await tid('pub-community').filter({ hasText: c.name }).filter({ hasText: c.industries.join(', ') }).filter({ hasText: c.members === 1 ? '1 member' : `${c.members} members` }).first().waitFor();
  assert.equal(await tid('pub-cm-join').count(), 0);
  await tid('pub-community').filter({ hasText: cms[0].name }).first().getByTestId('pub-cm-open').filter({ hasText: 'Open the community' }).click();
  await page.waitForURL(new RegExp(`/business/community/${cms[0].slug}$`));

  for (const [btn, path, list, screen] of [['discover-bids', 'government-bids', bids, 'public-bids'], ['discover-grants', 'grant-opportunities', grants, 'public-grants']]) {
    await go('/discover');
    await tid(btn).click();
    await page.waitForURL(new RegExp(`/${path}$`));
    await tid(screen).getByText('Read the official source before you rely on any detail here.', { exact: false }).waitFor();
    assert.equal(await tid('pub-opp').count(), list.length);
    if (!list.length) await tid('pub-opp-none').waitFor();
    for (const o of list) {
      const meta = [o.issuer, o.level ? LV[o.level] : null, o.number, o.dueAt ? `due ${dt(o.dueAt)}` : null, o.estValueCents != null ? `estimated ${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: o.estValueCents % 100 === 0 ? 0 : 2 }).format(o.estValueCents / 100)}` : null].filter(Boolean).join(' · ');
      const card = tid('pub-opp').filter({ hasText: o.title });
      await card.filter({ hasText: meta }).first().waitFor();
      await card.getByTestId('pub-opp-checked').filter({ hasText: `Source checked ${dt(o.sourceCheckedAt)} · ${o.community} community` }).first().waitFor();
    }
  }
  await tid('pub-opp-communities').click();
  await page.waitForURL(/\/communities$/);

  // A visitor with no session.
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  try {
    await g.goto(`${APP}/communities`); await g.waitForLoadState('networkidle');
    assert.equal(await g.getByTestId('pub-community').count(), cms.length);
    await g.getByTestId('pub-cm-join').waitFor();
    await g.getByTestId('pub-cm-open').first().filter({ hasText: 'Sign in to open it' }).click();
    await g.waitForURL(/\/sign-in$/);
    await g.goto(`${APP}/grant-opportunities`); await g.waitForLoadState('networkidle');
    assert.equal(await g.getByTestId('pub-opp').count(), grants.length);
  } finally { await gctx.close(); }
});

test('Event Gallery, About THE NET and the membership office form on the phone: Discover opens the gallery, which lists the public clips the API returns newest first with their platform and business, and the contact form refuses an incomplete message, sends one the office can read, and thanks the sender; a visitor can use both', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  // Beta posts a YouTube clip; clips show in the gallery right away.
  const clip = await ok('POST', '/v1/spotlight/library', { token, body: { businessId: fx.b.business.id, kind: 'clip', title: `Ribbon cutting ${fx.tag}`, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', caption: 'Opening day at the new shop.' } });
  const pub = await call('POST', `/v1/spotlight/library/${clip.id}/public`, { token, body: { show: true } });
  assert.ok(pub.status < 300 || pub.status === 409, `show ${pub.status}`);
  const clips = (await ok('GET', '/v1/spotlight/clips?limit=12', {})).clips;
  assert.ok(clips.some(c => c.id === clip.id));

  await go('/discover');
  await tid('discover-media').click();
  await page.waitForURL(/\/media$/);
  await tid('media').getByText('Event Gallery').first().waitFor();
  await tid('md-clip').first().waitFor();
  assert.equal(await tid('md-clip').count(), clips.length);
  for (const [i, c] of clips.entries()) await tid('md-clip').nth(i).filter({ hasText: c.business.name }).filter({ hasText: c.title }).waitFor();
  const mine = tid('md-clip').filter({ hasText: `Ribbon cutting ${fx.tag}` });
  await mine.filter({ hasText: 'Opening day at the new shop.' }).getByTestId('md-platform').filter({ hasText: 'YouTube' }).waitFor();
  await mine.getByTestId('md-play').filter({ hasText: 'Play on YouTube' }).waitFor();
  await tid('md-shows').filter({ hasText: 'Beyond Potential Podcast · Host partner' }).waitFor();
  await mine.getByTestId('md-business').click();
  await page.waitForURL(new RegExp(`/m/${fx.b.business.slug}$`));

  // Contact form, signed in: name and email come from the account.
  await go('/discover');
  await tid('discover-contact').click();
  await page.waitForURL(/\/contact$/);
  assert.equal(await tid('ct-email').inputValue(), fx.b.user.email);
  assert.ok((await tid('ct-name').inputValue()).length >= 2);
  await tid('ct-topic-sponsorship').click();
  await tid('ct-message').fill('Too short');
  await tid('ct-send').click();
  await tid('ct-err').filter({ hasText: 'Write a message of at least 10 characters.' }).waitFor();
  const text = `We would like to sponsor the spring mixer ${fx.tag}.`;
  await tid('ct-message').fill(text);
  await tid('ct-send').click();
  await tid('ct-err').filter({ hasText: 'Tick the box so the office may reply to you.' }).waitFor();
  await tid('ct-consent').click(); await tid('ct-send').click();
  await tid('ct-done').filter({ hasText: 'Your message is with the membership office.' }).waitFor();
  const row = execFileSync('psql', [DB, '-qtAX', '-F', '|', '-c', `select topic, email, consent_reply, business_name from contact_messages where message = '${text}'`]).toString().trim();
  assert.equal(row, `sponsorship|${fx.b.user.email}|t|${fx.b.name}`);

  // About THE NET.
  await go('/discover');
  await tid('discover-about').click();
  await page.waitForURL(/\/about$/);
  await tid('about').getByText('A business network ecosystem for the people who build Dallas–Fort Worth').waitFor();
  assert.equal(await tid('ab-point').count(), 6);
  await tid('ab-point').filter({ hasText: 'Private by default' }).filter({ hasText: 'Network staff cannot browse them.' }).waitFor();
  assert.equal(await tid('ab-join').count(), 0);
  await tid('ab-contact').click();
  await page.waitForURL(/\/contact$/);

  // A visitor with no session.
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  try {
    await g.goto(`${APP}/about`); await g.waitForLoadState('networkidle');
    await g.getByTestId('ab-join').waitFor();
    await g.goto(`${APP}/media`); await g.waitForLoadState('networkidle');
    assert.equal(await g.getByTestId('md-clip').count(), clips.length);
    await g.goto(`${APP}/contact`); await g.waitForLoadState('networkidle');
    const gt = `Is membership open to new restaurants ${fx.tag}`;
    await g.getByTestId('ct-name').fill('Dana Visitor'); await g.getByTestId('ct-email').fill(`visitor-${fx.tag}@example.com`);
    await g.getByTestId('ct-message').fill(gt); await g.getByTestId('ct-consent').click(); await g.getByTestId('ct-send').click();
    await g.getByTestId('ct-done').waitFor();
    assert.equal(execFileSync('psql', [DB, '-qtAX', '-c', `select topic from contact_messages where message = '${gt}'`]).toString().trim(), 'membership');
    await g.getByTestId('ct-messages').click();
    await g.waitForURL(/\/sign-in$/);
  } finally { await gctx.close(); }
});

test('sponsorship steps: a business applies for a sponsor tier, opens and signs the agreement the office uploads, downloads its 501(c)(3) document after approval and accepts the offered terms, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b; const admin = fx.admin.token;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const pdf = (s) => Buffer.from('%PDF-1.4\n% ' + s + '\n%%EOF').toString('base64');
  const tierName = `Silver ${fx.tag}`.slice(0, 60);
  const tier = await ok('POST', '/v1/spotlight/sponsors/tiers', { token: admin, body: { key: 'mobsx' + fx.tag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20), name: tierName, priceCents: 50000, interval: 'year', benefits: ['Logo on the home page'] } });
  const appsApi = async () => (await ok('GET', `/v1/spotlight/sponsors/applications?businessId=${b.business.id}`, { token })).applications;
  const status = () => tid('sx-status').textContent();

  // Step 1 from the phone: the menu opens the steps, the tier shows its price, and the application goes in.
  await go('/business');
  await tid('menu-sponsorship').click();
  await tid('sx-how').waitFor();
  assert.equal(await tid('sx-how').getByTestId('sx-step-now').count(), 1);
  await tid('sx-tier').filter({ hasText: tierName }).filter({ hasText: '$500 per year' }).filter({ hasText: 'Logo on the home page' }).waitFor();
  assert.equal(await tid('sx-apply-send').isDisabled(), true);
  await tid('sx-tier-pick').filter({ hasText: tierName }).click();
  await tid('sx-message').fill(`We would like to sponsor ${fx.tag}`);
  await tid('sx-apply-send').click();
  await tid('sx-msg').filter({ hasText: 'Your application was sent to the network office.' }).waitFor();
  const ap = (await appsApi()).find(a => a.tier === tierName);
  assert.deepEqual([ap.status, ap.message], ['pending', `We would like to sponsor ${fx.tag}`]);
  await tid('sx-application').waitFor();
  assert.equal(await status(), 'Pending');
  assert.equal(await tid('sx-apply').count(), 0);

  // Step 2 and 3: the office uploads the agreement; the notice link opens it, the PDF downloads, and the owner signs.
  const ag = await ok('POST', `/v1/sponsorship/applications/${ap.id}/agreement`, { token: admin, body: { title: 'Sponsorship agreement 2027', fileName: 'agreement.pdf', contentBase64: pdf(ap.id) } });
  await go(`/business/sponsorship?app=${ap.id}`);
  await tid('sx-status').filter({ hasText: 'Agreement sent' }).waitFor();
  await tid('sx-agreement').filter({ hasText: 'Sponsorship agreement 2027' }).waitFor();
  const dl = page.waitForEvent('download');
  await tid('sx-agreement-open').click();
  const file = await dl;
  assert.equal(file.suggestedFilename(), 'agreement.pdf');
  assert.equal(readFileSync(await file.path()).toString('base64'), pdf(ap.id));
  assert.equal(await tid('sx-fullname').inputValue(), b.user.name);
  await tid('sx-title').fill('Owner');
  assert.equal(await tid('sx-sign-send').isDisabled(), true);
  await tid('sx-agree').click();
  await tid('sx-sign-send').click();
  await tid('sx-msg').filter({ hasText: 'Signed. The network office was notified.' }).waitFor();
  await tid('sx-status').filter({ hasText: 'Signed' }).waitFor();
  let one = (await ok('GET', `/v1/sponsorship/applications/${ap.id}`, { token })).application;
  assert.deepEqual([one.status, one.signedName, one.signedTitle, one.signedAgreementSha256], ['signed', b.user.name, 'Owner', ag.sha256]);
  await tid('sx-signed-by').filter({ hasText: `Signed by ${b.user.name}, Owner` }).waitFor();

  // Steps 4 and 5: approval releases the 501(c)(3) document, which downloads from the phone.
  const np = await ok('POST', '/v1/sponsorship/nonprofit-documents', { token: admin, body: { title: `Determination letter ${fx.tag}`, fileName: 'determination.pdf', contentBase64: pdf('np' + fx.tag) } });
  await ok('POST', `/v1/sponsorship/applications/${ap.id}/decision`, { token: admin, body: { decision: 'approved', note: 'Welcome aboard' } });
  await go(`/business/sponsorship?app=${ap.id}`);
  await tid('sx-status').filter({ hasText: 'Approved' }).waitFor();
  await tid('sx-decision-note').filter({ hasText: 'Welcome aboard' }).waitFor();
  one = (await ok('GET', `/v1/sponsorship/applications/${ap.id}`, { token })).application;
  assert.equal(await tid('sx-npdoc').count(), one.nonprofitDocuments.length);
  const dl2 = page.waitForEvent('download');
  await tid('sx-npdoc').filter({ hasText: `Determination letter ${fx.tag}` }).getByTestId('sx-npdoc-open').click();
  assert.equal((await dl2).suggestedFilename(), 'determination.pdf');
  assert.equal(await tid('sx-application').getByTestId('sx-step-now').count(), 0);

  // The office offers term agreement; the owner accepts it on the phone after the attestation.
  const today = new Date().toISOString().slice(0, 10), later = new Date(Date.now() + 150 * 864e5).toISOString().slice(0, 10);
  const offer = await ok('POST', '/v1/spotlight/sponsors/agreements', { token: admin, body: { applicationId: ap.id, startsOn: today, endsOn: later, amountCents: 50000, slot: 'home', exclusive: false, terms: `Home page recognition for the term ${fx.tag}.`, deliverables: ['Logo on the home page', 'Thank you post'] } });
  await go(`/business/sponsorship?app=${ap.id}`);
  const term = tid('sx-term').filter({ hasText: `Home page recognition for the term ${fx.tag}.` });
  await term.filter({ hasText: 'Offered' }).filter({ hasText: '$500' }).filter({ hasText: 'Home page' }).filter({ hasText: 'Not recorded' }).waitFor();
  assert.equal(await term.getByTestId('sx-deliverable').count(), 2);
  assert.equal(await term.getByTestId('sx-accept').isDisabled(), true);
  await term.getByTestId('sx-attest').click();
  await term.getByTestId('sx-accept').click();
  await tid('sx-msg').filter({ hasText: 'Agreement accepted.' }).waitFor();
  await term.filter({ hasText: 'Accepted' }).waitFor();
  const terms = (await ok('GET', `/v1/spotlight/sponsors/agreements?businessId=${b.business.id}`, { token })).agreements;
  assert.equal(terms.find(g => g.id === offer.id).status, 'accepted');
  assert.equal(await tid('sx-term').count(), terms.length);
  await tid('sx-app-row').filter({ hasText: tierName }).filter({ hasText: 'Approved' }).waitFor();

  // Website RR-132: the office records the receipt and activates the term. With the default 60 day window a term ending in 150 days has no
  // renewal notice; once the office sets the first notice at 180 days, the sponsor sees the notice on My Business and the terms card
  // names the office's window. When the office tells only itself, the sponsor's notice goes away. Settings are restored after.
  await ok('POST', `/v1/spotlight/sponsors/agreements/${offer.id}/receipt`, { token: admin, body: { reference: `CHK-${fx.tag}`.slice(0, 60), amountCents: 50000, confirmed: true } });
  await ok('POST', `/v1/spotlight/sponsors/agreements/${offer.id}/activate`, { token: admin, body: { confirmed: true } });
  const notices = async () => (await ok('GET', `/v1/spotlight/sponsors/renewal-notices?businessId=${b.business.id}`, { token })).notices;
  try {
    assert.deepEqual(await notices(), []);
    await go('/business');
    await tid('business-name').waitFor();
    await page.waitForTimeout(800);
    assert.equal(await tid('sponsor-renewal-notice').count(), 0);
    await ok('PUT', '/v1/spotlight/sponsors/renewal-settings', { token: admin, body: { enabled: true, firstDays: 180, secondDays: 0, notifySponsor: true } });
    const due = await notices();
    assert.deepEqual(due.map(n => n.agreementId), [offer.id]);
    const list = await ok('GET', `/v1/spotlight/sponsors/agreements?businessId=${b.business.id}`, { token });
    assert.equal(list.renewalDays, 180);
    assert.equal(list.agreements.find(g => g.id === offer.id).renewalDue, true);
    await go('/business');
    const rn = tid('sponsor-renewal-notice').filter({ hasText: `Your sponsorship ${tierName} ends on` }).filter({ hasText: `Contact the office to renew. ${due[0].daysLeft} days left.` });
    await rn.waitFor();
    await rn.getByTestId('sponsor-renewal-open').click();
    await tid('sx-renewal').filter({ hasText: 'Renewal due within 180 days. Contact the office for renewal terms.' }).waitFor();
    await ok('PUT', '/v1/spotlight/sponsors/renewal-settings', { token: admin, body: { enabled: true, firstDays: 180, secondDays: 0, notifySponsor: false } });
    assert.deepEqual(await notices(), []);
    await go('/business');
    await tid('business-name').waitFor();
    await page.waitForTimeout(800);
    assert.equal(await tid('sponsor-renewal-notice').count(), 0);
  } finally {
    await ok('PUT', '/v1/spotlight/sponsors/renewal-settings', { token: admin, body: { enabled: true, firstDays: 60, secondDays: 0, notifySponsor: true } });
  }

  // Clean up: close the terms, end the sponsorship, remove the document.
  await ok('POST', `/v1/spotlight/sponsors/agreements/${offer.id}/end`, { token: admin, body: { reason: 'End of the phone test' } });
  await ok('POST', `/v1/sponsorship/applications/${ap.id}/decision`, { token: admin, body: { decision: 'ended', note: 'Term over' } });
  await ok('DELETE', `/v1/sponsorship/nonprofit-documents/${np.documentId}`, { token: admin });
  await go(`/business/sponsorship?app=${ap.id}`);
  await tid('sx-status').filter({ hasText: 'Ended' }).waitFor();
  await tid('sx-npdoc-none').filter({ hasText: 'Access to the documents closed' }).waitFor();
  await tid('sx-contact').click();
  await page.waitForURL('**/contact');
});

test('lead forms: the owner builds a lead form on the phone with the same field rules as the website, copies its public link, and a visitor fills it in on /f/<token>, which adds a contact to the CRM, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const formsApi = async () => (await ok('GET', `/v1/crm/${b.id}/forms`, { token })).forms;
  const before = await formsApi();

  await go('/business/crm');
  await tid('crm-more-tabs').click();
  await tid('crm-tab-forms').click();
  await tid('crm-forms').waitFor();
  assert.equal(await tid('lf-form').count(), before.length);
  const build = tid('lf-build');
  assert.equal(await build.getByTestId('lf-row').count(), 5);
  const name = `Roof estimate ${fx.tag}`;
  await build.getByTestId('lf-name').fill(name);
  // Without a field that saves to Email or Phone the form is refused, as on the website.
  await build.getByTestId('lf-row').nth(2).getByTestId('lf-map-none').click();
  await build.getByTestId('lf-row').nth(3).getByTestId('lf-map-none').click();
  await build.getByTestId('lf-create').click();
  await tid('lf-msg').filter({ hasText: 'Map one field to Email or Phone' }).waitFor();
  await build.getByTestId('lf-row').nth(2).getByTestId('lf-map-email').click();
  await build.getByTestId('lf-row').nth(3).getByTestId('lf-map-phone').click();
  // A sixth field: a required choice list.
  await build.getByTestId('lf-add-field').click();
  const r6 = build.getByTestId('lf-row').nth(5);
  await r6.getByTestId('lf-label').fill('Budget');
  await r6.getByTestId('lf-type-select').click();
  await r6.getByTestId('lf-choices').fill('Under 5000, 5000 or more');
  await r6.getByTestId('lf-required').click();
  await build.getByTestId('lf-create').click();
  await tid('lf-msg').filter({ hasText: 'Form created.' }).waitFor();
  const f = (await formsApi()).find(x => x.name === name);
  assert.deepEqual(f.fields.map(x => [x.key, x.type, x.mapTo ?? null, x.required]), [
    ['first_name', 'text', 'first_name', true], ['last_name', 'text', 'last_name', false], ['email', 'email', 'email', true],
    ['phone', 'phone', 'phone', false], ['how_can_we_help', 'textarea', null, false], ['budget', 'select', null, true]]);
  assert.deepEqual(f.fields[5].options, ['Under 5000', '5000 or more']);
  const card = tid('lf-form').filter({ hasText: name });
  await card.filter({ hasText: '0 submissions' }).waitFor();
  assert.ok((await card.getByTestId('lf-link').textContent()).endsWith(`/f/${f.publicToken}`));
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  await card.getByTestId('lf-copy').click();
  await tid('lf-msg').filter({ hasText: 'Link copied.' }).waitFor();
  assert.ok((await page.evaluate(() => navigator.clipboard.readText())).endsWith(`/f/${f.publicToken}`));

  // The visitor's side: the preview opens the public form; required fields and the consent box are checked before sending.
  await card.getByTestId('lf-preview').click();
  await page.waitForURL(`**/f/${f.publicToken}`);
  await tid('public-form').getByText(name).first().waitFor();
  await tid('pf-email').fill(`lead-${fx.tag}@example.org`);
  await tid('pf-send').click();
  await tid('pf-error').filter({ hasText: 'First name is required.' }).waitFor();
  await tid('pf-first_name').fill('Lena');
  await tid('pf-budget-opt').filter({ hasText: '5000 or more' }).click();
  await tid('pf-how_can_we_help').fill('Two warehouses need a quote');
  await tid('pf-send').click();
  await tid('pf-error').filter({ hasText: 'Tick the box' }).waitFor();
  await tid('pf-consent').click();
  await tid('pf-send').click();
  await tid('pf-sent').filter({ hasText: `${fx.b.name} has your details.` }).waitFor();
  assert.equal((await formsApi()).find(x => x.id === f.id).submissions, 1);
  const owner = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const row = execFileSync('psql', [owner, '-Atc', `select first_name || '|' || source || '|' || source_detail || '|' || email_ok from crm_contacts where business_id = '${b.id}' and email = 'lead-${fx.tag}@example.org'`]).toString().trim();
  assert.equal(row, `Lena|website|Form: ${name}|true`);
  const sub = execFileSync('psql', [owner, '-Atc', `select answers->>'budget' || '|' || consent_given from crm_form_submissions where form_id = '${f.id}'`]).toString().trim();
  assert.equal(sub, '5000 or more|true');

  // A link to a form that does not exist says so.
  await go('/f/AAAAAAAAAAAAAAAAAAAAAAAA');
  await tid('pf-gone').waitFor();
});

test('CRM social and marketing on the phone: a manager creates a tracked social campaign link, assigns a contact to it, enters ad figures and reads the same returns the API computes, adds a monthly plan item and changes its status, and downloads the campaign returns CSV', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business; const base = `/v1/crm/${b.id}`;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const social = async () => (await ok('GET', `${base}/campaigns`, { token })).campaigns.filter(c => ['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube', 'x', 'threads', 'pinterest', 'snapchat', 'whatsapp', 'google_business'].includes(c.channel));
  const name = `Spring roofs ${fx.tag}`;

  await go('/business/crm?tab=social');
  await tid('crm-social').waitFor();
  let list = await social();
  await tid('so-stat-campaigns').filter({ hasText: `Social campaigns: ${list.length}` }).waitFor();
  await tid('so-name').fill(name);
  await tid('so-ch-linkedin').click();
  await tid('so-type-grand_opening').click();
  await tid('so-dest').fill('http://example.org/spring');
  await tid('so-create').click();
  await tid('mk-msg').filter({ hasText: 'Enter a link that starts with https://' }).waitFor();
  await tid('so-dest').fill('https://example.org/spring');
  await tid('so-create').click();
  await tid('mk-msg').filter({ hasText: 'Tracked link created.' }).waitFor();
  list = await social();
  const camp = list.find(c => c.name === name);
  assert.deepEqual([camp.channel, camp.campaignType], ['linkedin', 'grand_opening']);
  const card = tid('so-campaign').filter({ hasText: `${name}, LinkedIn` });
  await card.getByTestId('so-link').filter({ hasText: camp.trackedUrl }).waitFor();
  await card.getByTestId('so-type-tag').filter({ hasText: 'Grand opening' }).waitFor();
  assert.equal(await tid('so-campaign').count(), list.length);
  // Campaign types (website RR-112): the filter shows what the API returns for each type, and a manager changes or clears the type.
  const ofType = async (ty) => (await ok('GET', `${base}/campaigns?type=${ty}`, { token })).campaigns.filter(c => list.some(x => x.id === c.id));
  await tid('so-filter-grand_opening').click();
  assert.equal(await tid('so-campaign').count(), (await ofType('grand_opening')).length);
  await tid('so-filter-educational_video').click();
  if ((await ofType('educational_video')).length === 0) await tid('so-none-of-type').filter({ hasText: 'No campaigns of this type.' }).waitFor();
  await tid('so-filter-all').click();
  await card.getByTestId('so-change-type').click();
  await card.getByTestId('so-set-none').click();
  await tid('mk-msg').filter({ hasText: 'Saved.' }).waitFor();
  assert.equal((await social()).find(c => c.id === camp.id).campaignType, null);
  await tid('so-filter-none').click();
  await card.waitFor();
  assert.equal(await tid('so-campaign').count(), (await ofType('none')).length);
  await tid('so-filter-all').click();
  await tid('so-stat-leads').filter({ hasText: `Leads: ${list.reduce((n, c) => n + c.leads, 0)}` }).waitFor();
  const socialLeads = (await ok('GET', `${base}/contacts?source=social&limit=100`, { token })).contacts;
  assert.equal(await tid('so-lead').count(), Math.min(20, socialLeads.length));

  // Marketing: assign a contact to the campaign, then enter ad figures.
  const contact = (await ok('POST', `${base}/contacts`, { token, body: { firstName: 'Marta', lastName: `Campaign ${fx.tag}`, email: `marta-${fx.tag}@example.org`, allowDuplicate: true } })).contact;
  await go('/business/crm?tab=marketing');
  await tid('crm-marketing').waitFor();
  const mrow = tid('mk-campaign').filter({ hasText: `${name}, LinkedIn` });
  await mrow.getByTestId('mk-spend').filter({ hasText: 'Not entered' }).waitFor();
  await tid('mk-find').fill(`Campaign ${fx.tag}`);
  await tid('mk-found').filter({ hasText: `Marta Campaign ${fx.tag}` }).click();
  await tid('mk-picked').waitFor();
  await tid('mk-assign-campaign').filter({ hasText: name }).click();
  await tid('mk-assign-go').click();
  await tid('mk-msg').filter({ hasText: 'Contact assigned to the campaign.' }).waitFor();
  await mrow.getByTestId('mk-leads').filter({ hasText: '1' }).waitFor();
  await mrow.getByTestId('mk-in-spend').fill('120.50');
  await mrow.getByTestId('mk-in-impressions').fill('1000');
  await mrow.getByTestId('mk-in-adclicks').fill('2000');
  await mrow.getByTestId('mk-save-figs').click();
  await tid('mk-msg').filter({ hasText: 'Ad clicks cannot be more than impressions.' }).waitFor();
  await mrow.getByTestId('mk-in-adclicks').fill('40');
  await mrow.getByTestId('mk-save-figs').click();
  await tid('mk-msg').filter({ hasText: 'Saved.' }).waitFor();
  const r = (await ok('GET', `${base}/marketing`, { token })).campaigns.find(c => c.id === camp.id);
  assert.deepEqual([r.leads, r.spentCents, r.impressions, r.adClicks, r.costPerLeadCents], [1, 12050, 1000, 40, 12050]);
  await mrow.getByTestId('mk-spend').filter({ hasText: '$120.50' }).waitFor();
  await mrow.getByTestId('mk-cpl').filter({ hasText: '$120.50' }).waitFor();
  await mrow.getByTestId('mk-adclicks').filter({ hasText: '40' }).waitFor();
  await mrow.getByTestId('mk-won').filter({ hasText: String(r.won) }).waitFor();
  const srcCount = (await ok('GET', `${base}/marketing`, { token })).sources.length;
  assert.equal(await tid('mk-source').count(), srcCount);

  // Monthly plan.
  const objective = `Fill the spring calendar ${fx.tag}`;
  await tid('mk-objective').fill(objective);
  await tid('mk-plan-channel').filter({ hasText: 'Email' }).click();
  await tid('mk-budget').fill('250');
  await tid('mk-goal').fill('5');
  await tid('mk-plan-go').click();
  await tid('mk-msg').filter({ hasText: 'Added to the plan.' }).waitFor();
  const item = tid('mk-plan-item').filter({ hasText: objective });
  await item.filter({ hasText: 'Email, $250 budget, goal 5 leads, Planned' }).waitFor();
  await item.getByTestId('mk-plan-active').click();
  await item.filter({ hasText: 'Active' }).waitFor();
  const p = (await ok('GET', `${base}/marketing`, { token })).plan.find(x => x.objective === objective);
  assert.deepEqual([p.channel, p.budgetCents, p.leadGoal, p.status], ['Email', 25000, 5, 'active']);

  // The campaign returns CSV holds this campaign's figures.
  const dl = page.waitForEvent('download');
  await tid('mk-csv-campaigns').click();
  const file = await dl;
  assert.equal(file.suggestedFilename(), 'thenet-marketing-campaigns.csv');
  const text = readFileSync(await file.path(), 'utf8');
  assert.ok(text.split(/\r?\n/).some(l => l.startsWith(`${name},linkedin,`) && l.includes(',1,') && l.includes('12050')), text);
});

test('CRM appointments on the phone: the owner adds an appointment with a contact in Central time, a past time and bad input are refused, then edits it, downloads its calendar file and marks it held, the Upcoming and Past tabs list what the API returns, and a contact who is a member shows the member record the API gives', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business; const base = `/v1/crm/${b.id}`;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const central = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  const tomorrow = central(Date.now() + 864e5), later = central(Date.now() + 3 * 864e5), yesterday = central(Date.now() - 864e5);
  // A member asks about a listing, which puts that member in the CRM as a linked contact (website RR-75).
  const lst = await ok('POST', '/v1/listings', { token, body: { businessId: b.id, kind: 'service', name: `Site walk ${fx.tag}`, pricingMode: 'request', primaryAction: 'request_information' } });
  await ok('POST', `/v1/listings/${lst.id}/publish`, { token, body: { publish: true } });
  await ok('POST', `/v1/ecosystem/listings/${lst.id}/inquiries`, { token: fx.a.user.token, body: { kind: 'inquiry', message: `Walk our site ${fx.tag}`, consent: true } });
  const contact = (await ok('GET', `${base}/contacts?limit=200`, { token })).contacts.find(c => c.linkedUserId === fx.a.user.id);
  assert.ok(contact, 'linked contact');
  const title = `Site walk ${fx.tag}`;
  const apps = async (w) => (await ok('GET', `${base}/appointments?when=${w}`, { token })).appointments;
  const mine = async () => (await ok('GET', `${base}/appointments?when=all&contactId=${contact.id}`, { token })).appointments;

  await go(`/business/contact/${contact.id}`);
  await tid('contact-appointments').waitFor();
  const rec = await ok('GET', `${base}/contacts/${contact.id}/member-record`, { token });
  assert.equal(rec.linked, true);
  await tid('mr-membership').filter({ hasText: rec.membership === 'in_good_standing' ? 'In good standing' : 'Not in good standing' }).waitFor();
  await tid('mr-posts').filter({ hasText: `Feed posts: ${rec.posts.count}` }).waitFor();
  await tid('mr-discussions').filter({ hasText: `${rec.discussions.count} topics, ${rec.discussions.replies} replies` }).waitFor();
  if (rec.inquiries.length) await tid('mr-inquiries').filter({ hasText: rec.inquiries[0].listing ?? 'Listing' }).waitFor();
  const before = (await mine()).length;
  assert.equal(await tid('appointment').count(), before);

  await tid('apn-add').click();
  await tid('ap-new-msg').filter({ hasText: 'Enter a title.' }).waitFor();
  await tid('apn-title').fill(title);
  await tid('apn-date').fill('tomorrow');
  await tid('apn-add').click();
  await tid('ap-new-msg').filter({ hasText: 'Enter the date as YYYY-MM-DD and the time as HH:MM.' }).waitFor();
  await tid('apn-date').fill(yesterday); await tid('apn-time').fill('10:00');
  await tid('apn-add').click();
  await tid('ap-new-msg').filter({ hasText: 'Choose a time that has not passed yet.' }).waitFor();
  await tid('apn-date').fill(tomorrow); await tid('apn-length').fill('2');
  await tid('apn-add').click();
  await tid('ap-new-msg').filter({ hasText: 'Enter a length from 5 to 480 minutes.' }).waitFor();
  await tid('apn-length').fill('45'); await tid('apn-mode-video').click();
  await tid('apn-video').fill('http://example.org/room');
  await tid('apn-add').click();
  await tid('ap-new-msg').filter({ hasText: 'The video link must start with https://' }).waitFor();
  await tid('apn-video').fill('https://example.org/room');
  await tid('apn-notes').fill('Bring the plans.');
  await tid('apn-add').click();
  await tid('ap-new-msg').filter({ hasText: 'Appointment added.' }).waitFor();
  let a = (await mine()).find(x => x.title === title);
  assert.deepEqual([a.durationMin, a.mode, a.videoUrl, a.notes, a.status], [45, 'video', 'https://example.org/room', 'Bring the plans.', 'scheduled']);
  const hm = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(a.startsAt));
  assert.deepEqual([central(new Date(a.startsAt).getTime()), hm], [tomorrow, '10:00']);
  const row = tid('appointment').filter({ hasText: title });
  await row.getByTestId('ap-when').filter({ hasText: 'Central, 45 minutes, Video call' }).waitFor();
  await row.getByTestId('ap-video').waitFor();

  // Edit: a new day and time and an in person place.
  await row.getByTestId('ap-edit').click();
  await row.getByTestId('ape-date').fill(later); await row.getByTestId('ape-time').fill('14:30');
  await row.getByTestId('ape-mode-in_person').click(); await row.getByTestId('ape-location').fill('1200 Main St, Dallas');
  await row.getByTestId('ape-video').fill('');
  await row.getByTestId('ape-save').click();
  await row.getByTestId('ap-when').filter({ hasText: 'In person, 1200 Main St, Dallas' }).waitFor();
  a = (await mine()).find(x => x.id === a.id);
  assert.deepEqual([a.mode, a.location, central(new Date(a.startsAt).getTime())], ['in_person', '1200 Main St, Dallas', later]);

  // The calendar file is the same one the API serves.
  const dl = page.waitForEvent('download');
  await row.getByTestId('ap-ics').click();
  const file = await dl;
  const got = readFileSync(await file.path()).toString();
  const want = await (await fetch(`${API}${base}/appointments/${a.id}/ics`, { headers: { authorization: `Bearer ${token}`, 'x-thenet-association': 'the-net' } })).text();
  // DTSTAMP is the moment each file was made, so it can differ by a second between the two downloads.
  const noStamp = (x) => x.replace(/^DTSTAMP:.*$/m, 'DTSTAMP:');
  assert.match(got, /^DTSTAMP:\d{8}T\d{6}Z/m);
  assert.equal(noStamp(got), noStamp(want));
  assert.ok(got.includes('BEGIN:VEVENT'));

  // The Upcoming tab lists what the API returns; marking it held moves it to Past.
  await go('/business/crm?tab=appointments');
  await tid('crm-appointments').waitFor();
  const up = await apps('upcoming');
  await tid('appointment').filter({ hasText: title }).waitFor();
  assert.equal(await tid('appointment').count(), up.length);
  const tabRow = tid('appointment').filter({ hasText: title });
  await tabRow.getByTestId('ap-contact').waitFor();
  await tabRow.getByTestId('ap-mark-held').click();
  await tabRow.waitFor({ state: 'detached' });
  assert.equal((await mine()).find(x => x.id === a.id).status, 'held');
  if (up.length === 1) await tid('ap-none').filter({ hasText: 'No upcoming appointments' }).waitFor();
  await tid('ap-past').click();
  const past = await apps('past');
  await tid('appointment').filter({ hasText: title }).filter({ hasText: 'Held' }).waitFor();
  assert.equal(await tid('appointment').count(), past.length);
  assert.equal(await tid('appointment').filter({ hasText: title }).getByTestId('ap-edit').count(), 0, 'a closed appointment is not edited');
  await go('/business/crm?tab=appointments&when=past');
  await tid('appointment').filter({ hasText: title }).waitFor();
  await call('POST', `/v1/listings/${lst.id}/publish`, { token, body: { publish: false } });
});

test('CRM referral tracking on the phone: the business sees its referral link, a business that applied naming it and was approved counts as a new member it brought in, the referral leader rule and the leader the office records for the month with the event picked, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business; const admin = fx.admin.token;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const credits = async () => (await ok('GET', `/v1/referral-leaders/credits?businessId=${b.id}`, { token })).credits.filter(c => !c.revoked);
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' }).format(new Date());
  const label = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  await go('/business/crm?tab=referral');
  await tid('crm-referral').waitFor();
  await tid('rf-link').filter({ hasText: `/join?ref=${b.slug}` }).waitFor();
  await tid('rf-copy').click();
  await tid('rf-msg').filter({ hasText: 'Link copied.' }).waitFor();
  // Website RR-117: the link comes from the API with its application counts, and the QR code downloads as the API's SVG.
  const inv = await ok('GET', `/v1/onboarding/invite-link?businessId=${b.id}`, { token });
  await tid('rf-link').filter({ hasText: inv.url }).waitFor();
  await tid('rf-link-counts').filter({ hasText: `from your link, ${inv.approved} approved` }).filter({ hasText: `${inv.applications} application` }).waitFor();
  const qrDl = page.waitForEvent('download');
  await tid('rf-qr').click();
  const qr = await qrDl;
  assert.equal(qr.suggestedFilename(), 'invitation-qr.svg');
  const qrWant = await fetch(`${API}/v1/onboarding/invite-link.svg?businessId=${b.id}`, { headers: { authorization: `Bearer ${token}`, 'x-thenet-association': 'the-net' } }).then(r => r.text());
  assert.equal(readFileSync(await qr.path()).toString(), qrWant);
  assert.ok(qrWant.includes('<svg'));
  // The QR picture is the API's PNG (website RR-120), shown on the phone.
  await tid('rf-qr-image').waitFor();
  const png = await fetch(`${API}/v1/onboarding/invite-link.png?businessId=${b.id}`, { headers: { authorization: `Bearer ${token}`, 'x-thenet-association': 'the-net' } });
  assert.equal(png.headers.get('content-type'), 'image/png');
  assert.equal(png.status, 200);
  const rule = (await ok('GET', '/v1/referral-leaders/leaders', { token })).rule;
  await tid('rf-rule').filter({ hasText: rule }).waitFor();
  const before = (await credits()).length;
  await tid('rf-stat-total').filter({ hasText: `New members you brought in: ${before}` }).waitFor();

  // A new business applies naming Beta, and the membership office approves it.
  const u = await ok('POST', '/v1/auth/register', { body: { email: `ref-${fx.tag}@example.org`.toLowerCase().replace(/[^a-z0-9@.-]/g, ''), password: PASSWORD, displayName: 'Delta Owner', client: 'mobile' } });
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const ind = Number(execFileSync('psql', [DB, '-qtAX', '-c', `select id from industries where slug = 'construction'`]).toString().trim());
  const nb = await ok('POST', '/v1/businesses', { token: u.token, body: { legalName: `Delta Signs ${fx.tag} LLC`, displayName: `Delta Signs ${fx.tag}`, primaryIndustryId: Number(ind), city: 'Dallas', region: 'TX', servicesText: 'Signs for Dallas businesses' } });
  const ap = await ok('POST', '/v1/membership/applications', { token: u.token, body: { businessId: nb.id, attest: true, referredBy: { businessId: b.id, source: 'chosen' } } });
  await ok('POST', `/v1/admin/applications/${ap.applicationId}/decision`, { token: admin, body: { decision: 'approve', payOutside: 'Pays the office by check' } });
  const after = await credits();
  assert.equal(after.length, before + 1);
  const cr = after.find(c => c.newMember.name === `Delta Signs ${fx.tag}`);
  assert.equal(cr.source, 'chosen');

  await go('/business/crm?tab=referral');
  await tid('rf-credit').filter({ hasText: `Delta Signs ${fx.tag}` }).filter({ hasText: 'Named on the application' }).waitFor();
  assert.equal(await tid('rf-credit').count(), after.length);
  await tid('rf-stat-total').filter({ hasText: `New members you brought in: ${after.length}` }).waitFor();
  await tid('rf-stat-month').filter({ hasText: `Brought in during ${label(month)}: ${after.filter(c => c.creditedAt.slice(0, 7) === month).length}` }).waitFor();

  // The office records the leader for the month and picks an event; the phone shows both and links the event.
  let d = (await ok('GET', `/v1/referral-leaders/leaders?month=${month}`, { token }));
  if (!d.highlight) {
    await tid('rf-office-note').filter({ hasText: 'The membership office records the referral leader for this month.' }).waitFor();
    await ok('POST', `/v1/referral-leaders/leaders/${month}/choose`, { token: admin, body: { note: `Recorded ${fx.tag}` } });
    d = (await ok('GET', `/v1/referral-leaders/leaders?month=${month}`, { token }));
  }
  await ok('POST', `/v1/referral-leaders/highlights/${d.highlight.id}/events`, { token: admin, body: { eventId: fx.eventId } });
  d = (await ok('GET', `/v1/referral-leaders/leaders?month=${month}`, { token }));
  await go(`/business/crm?tab=referral&month=${month}`);
  await tid('rf-leader').filter({ hasText: `${d.highlight.name} is the referral leader, with ${d.highlight.newMembers} new member` }).waitFor();
  await tid('rf-stat-leader').filter({ hasText: d.highlight.name }).waitFor();
  assert.equal(await tid('rf-event').count(), d.highlight.events.length);
  await tid('rf-event').filter({ hasText: d.highlight.events[0].title }).click();
  await page.waitForURL(new RegExp(`/events/${d.highlight.events[0].id}`));

  // Earlier months read from the API too.
  await go('/business/crm?tab=referral');
  await tid('rf-prev').click();
  const prev = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1)).toISOString().slice(0, 7);
  await tid('rf-month').getByText(label(prev)).waitFor();
  const pd = await ok('GET', `/v1/referral-leaders/leaders?month=${prev}`, { token });
  if (!pd.highlight) await tid('rf-office-note').waitFor(); else await tid('rf-leader').filter({ hasText: pd.highlight.name }).waitFor();
});

test('Texas businesses in the CRM on the phone: the owner loads a business list from a CSV file with the same checks as the website, filters it by city and by a saved region, adds businesses to Prospecting, marks one do not contact, downloads the list, and every count matches the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business; const base = `/v1/crm/${b.id}`;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const listed = async (q = '') => ok('GET', `${base}/texas?limit=200${q ? '&' + q : ''}`, { token });
  const n = String(Date.now()).slice(-6);
  const csv = ['Taxpayer Number,Outlet Number,Outlet Name,Outlet Address,Outlet City,Outlet State,Outlet Zip Code,Outlet County Code,Outlet NAICS Code',
    `3${n}01,00001,Lone Star Plumbing ${n},100 Elm St,Dallas,TX,75201,057,238220`,
    `3${n}02,00001,Trinity Print ${n},200 Main St,Fort Worth,TX,761021234,220,323111`,
    `3${n}03,00001,Prairie Dental ${n},300 Oak Ave,Plano,TX,75024,043,621210`,
    `3${n}03,00001,Prairie Dental ${n},300 Oak Ave,Plano,TX,75024,043,621210`].join('\n');
  const pick = async (name, text) => { const ch = page.waitForEvent('filechooser'); await tid('bl-pick').click(); await (await ch).setFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) }); await tid('bl-file').filter({ hasText: name }).waitFor(); };

  await go('/business/crm?tab=texas');
  await tid('crm-texas').waitFor();
  const before = (await listed()).total;
  await tid('bl-stat-matching').filter({ hasText: `Matching the filter: ${before}` }).waitFor();
  if (before === 0) await tid('bl-empty').filter({ hasText: 'No business list loaded yet' }).waitFor();
  await tid('bl-load-btn').click();
  await tid('bl-msg').filter({ hasText: 'Choose a CSV file to load.' }).waitFor();
  await pick('people.csv', 'Person,Email\nPat,pat@example.org\n');
  await tid('bl-load-btn').click();
  await tid('bl-msg').filter({ hasText: 'Confirm that your business has the right to use this list.' }).waitFor();
  await tid('bl-right').click();
  await tid('bl-load-btn').click();
  await tid('bl-msg').filter({ hasText: 'Give the list a name, such as where it came from.' }).waitFor();
  await tid('bl-source').fill(`Comptroller ${n}`);
  await tid('bl-load-btn').click();
  await tid('bl-msg').filter({ hasText: 'No business name column was found. Columns in the file: Person, Email.' }).waitFor();
  await pick('permits.csv', csv);
  await tid('bl-load-btn').click();
  await tid('bl-msg').filter({ hasText: 'Loaded 3 new businesses and refreshed 0. 1 rows were skipped (no business name or repeated in the file).' }).waitFor();
  let all = await listed();
  assert.equal(all.total, before + 3);
  await tid('bl-stat-matching').filter({ hasText: `Matching the filter: ${all.total}` }).waitFor();
  assert.equal(await tid('bl-company').count(), Math.min(50, all.total));
  const fw = all.items.find(c => c.name === `Trinity Print ${n}`);
  assert.deepEqual([fw.zip, fw.county, fw.naics, fw.listSource], ['76102-1234', '220', '323111', `Comptroller ${n}`]);
  await tid('bl-company').filter({ hasText: `Trinity Print ${n}` }).getByTestId('bl-address').filter({ hasText: '200 Main St, Fort Worth, TX 76102-1234' }).waitFor();

  // Filter by city.
  await tid('bl-f-city').fill('Plano');
  await tid('bl-apply').click();
  const plano = await listed('city=Plano');
  await tid('bl-stat-matching').filter({ hasText: `Matching the filter: ${plano.total}` }).waitFor();
  assert.equal(await tid('bl-company').count(), plano.total);
  await tid('bl-clear').click();

  // A region: a bad ZIP prefix is refused, then counties 043 and 057 are saved and shown.
  await tid('bl-r-name').fill(`North ${n}`);
  await tid('bl-r-zips').fill('75');
  await tid('bl-r-save').click();
  await tid('bl-msg').filter({ hasText: 'ZIP code prefixes must be 3 to 5 digits.' }).waitFor();
  await tid('bl-r-zips').fill('');
  await tid('bl-r-counties').fill('043, 057');
  await tid('bl-r-save').click();
  await tid('bl-msg').filter({ hasText: 'Region saved.' }).waitFor();
  const region = (await ok('GET', `${base}/regions`, { token })).regions.find(r => r.name === `North ${n}`);
  assert.deepEqual(region.counties, ['043', '057']);
  await tid('bl-region').filter({ hasText: `North ${n}` }).getByTestId('bl-region-show').click();
  const inRegion = await listed(`regionId=${region.id}`);
  await tid('bl-stat-matching').filter({ hasText: `Matching the filter: ${inRegion.total}` }).waitFor();
  assert.equal(await tid('bl-company').count(), inRegion.total);
  await tid('bl-company').filter({ hasText: `Prairie Dental ${n}` }).waitFor();
  assert.equal(await tid('bl-company').filter({ hasText: `Trinity Print ${n}` }).count(), 0);

  // One business to Prospecting.
  const dental = tid('bl-company').filter({ hasText: `Prairie Dental ${n}` });
  await dental.getByTestId('bl-add-one').click();
  await tid('bl-msg').filter({ hasText: 'Added to Prospecting.' }).waitFor();
  await dental.getByTestId('bl-in-prospecting').waitFor();
  assert.equal((await listed(`regionId=${region.id}`)).items.find(c => c.name === `Prairie Dental ${n}`).inProspecting, true);

  // Do not contact needs a reason; the business leaves the list and shows under Do not contact.
  await tid('bl-clear').click();
  await tid('bl-f-q').fill(`Trinity Print ${n}`);
  await tid('bl-apply').click();
  const print = tid('bl-company').filter({ hasText: `Trinity Print ${n}` });
  await print.getByTestId('bl-dnc').click();
  await tid('bl-msg').filter({ hasText: 'Say why this business should not be contacted.' }).waitFor();
  await print.getByTestId('bl-reason').fill('Asked not to be contacted');
  await print.getByTestId('bl-dnc').click();
  await tid('bl-msg').filter({ hasText: 'Marked do not contact.' }).waitFor();
  await tid('bl-dnc-row').filter({ hasText: `Trinity Print ${n}` }).filter({ hasText: 'Asked not to be contacted' }).waitFor();
  assert.equal((await listed(`q=${encodeURIComponent(`Trinity Print ${n}`)}`)).total, 0);
  await tid('bl-empty').filter({ hasText: 'No business matches this filter' }).waitFor();

  // Add every business in the region to Prospecting, then download the region's list.
  await tid('bl-clear').click();
  await tid('bl-region').filter({ hasText: `North ${n}` }).getByTestId('bl-region-show').click();
  await tid('bl-add-all').filter({ hasText: `Add all ${inRegion.total} to Prospecting` }).click();
  await tid('bl-msg').filter({ hasText: `Added ${inRegion.total - 1} businesses to Prospecting. 1 were already there and 0 are marked do not contact.` }).waitFor();
  const dl = page.waitForEvent('download');
  await tid('bl-download').click();
  const file = await dl;
  assert.equal(file.suggestedFilename(), 'business-list.csv');
  const want = await fetch(`${API}${base}/texas/export.csv?regionId=${region.id}`, { headers: { authorization: `Bearer ${token}`, 'x-thenet-association': 'the-net' } }).then(r => r.text());
  assert.equal(readFileSync(await file.path()).toString(), want);
  assert.ok(want.includes(`Prairie Dental ${n}`) && !want.includes(`Trinity Print ${n}`));

  // Remove the mark and delete the region.
  await tid('bl-dnc-row').filter({ hasText: `Trinity Print ${n}` }).getByTestId('bl-unmark').click();
  await tid('bl-msg').filter({ hasText: 'The do-not-contact mark is removed.' }).waitFor();
  assert.equal((await listed(`q=${encodeURIComponent(`Trinity Print ${n}`)}`)).items[0].doNotContact, false);
  await tid('bl-region').filter({ hasText: `North ${n}` }).getByTestId('bl-region-delete').click();
  await tid('bl-msg').filter({ hasText: 'Region deleted.' }).waitFor();
  assert.equal((await ok('GET', `${base}/regions`, { token })).regions.some(r => r.id === region.id), false);
  await tid('bl-stat-matching').filter({ hasText: `Matching the filter: ${(await listed()).total}` }).waitFor();
});

test('getting started and social links on the phone: My Business shows the eight-step checklist the API works out, Do this opens My Profile, social links are checked and saved there, the step turns done, and the member page lists the links', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const check = async () => ok('GET', `/v1/onboarding/checklist?businessId=${b.id}`, { token });
  await ok('PATCH', `/v1/businesses/${b.id}`, { token, body: { socialLinks: [] } });
  let c = await check();
  assert.equal(c.total, 8);
  assert.equal(c.steps.find(x => x.key === 'social').done, false);
  await go('/business');
  await tid('getting-started').waitFor();
  await tid('gs-count').filter({ hasText: `${c.done} of 8 done (${c.percent}%)` }).waitFor();
  for (const st of c.steps) {
    const row = tid(`gs-${st.key}`);
    if (st.done) await row.getByTestId('gs-done').waitFor(); else await row.getByTestId('gs-do').waitFor();
  }
  await tid('gs-social').getByTestId('gs-do').click();
  await page.waitForURL(/\/business\/profile$/);
  await tid('pf-social').waitFor();
  await tid('pf-social-links').fill('http://linkedin.com/company/beta');
  await tid('pf-social-save').click();
  await tid('pf-msg').filter({ hasText: 'Each social link must start with https://' }).waitFor();
  await tid('pf-social-links').fill(Array.from({ length: 9 }, (_, i) => `https://example.org/${i}`).join(', '));
  await tid('pf-social-save').click();
  await tid('pf-msg').filter({ hasText: 'Add up to 8 social links.' }).waitFor();
  await tid('pf-social-links').fill('https://www.linkedin.com/company/beta-bakery, https://instagram.com/betabakery');
  await tid('pf-social-save').click();
  await tid('pf-msg').filter({ hasText: 'Saved' }).waitFor();
  const pub = (await ok('GET', `/v1/businesses/by-slug/${b.slug}`, { token })).business;
  assert.deepEqual(pub.socialLinks, ['https://www.linkedin.com/company/beta-bakery', 'https://instagram.com/betabakery']);
  c = await check();
  assert.equal(c.steps.find(x => x.key === 'social').done, true);
  await go('/business');
  await tid('gs-social').getByTestId('gs-done').waitFor();
  await tid('gs-count').filter({ hasText: `${c.done} of 8 done (${c.percent}%)` }).waitFor();
  await go(`/m/${b.slug}`);
  await tid('social-links').waitFor();
  assert.deepEqual(await tid('social-link').allInnerTexts(), ['linkedin.com', 'instagram.com']);
});

test('CRM support tickets on the phone: a ticket is opened on a contact with its priority and channel, edited, given a note, moved only along the allowed steps, the Tickets tab views and counts match the API, and the member record shows Classroom completions', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business; const base = `/v1/crm/${b.id}`;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const contact = (await ok('GET', `${base}/contacts?limit=200`, { token })).contacts.find(c => c.linkedUserId === fx.a.user.id);
  assert.ok(contact, 'linked contact from the appointments test');
  const mine = async () => (await ok('GET', `${base}/tickets?view=all&contactId=${contact.id}`, { token })).tickets;
  const subject = `Leak after install ${fx.tag}`;

  await go(`/business/contact/${contact.id}`);
  await tid('contact-tickets').waitFor();
  // The member record now has the Classroom line the API gives.
  const rec = await ok('GET', `${base}/contacts/${contact.id}/member-record`, { token });
  await tid('mr-classroom').filter({ hasText: `${rec.classroom.lessonsCompleted} lessons completed` }).waitFor();
  if (!rec.classroom.courses.length) await tid('mr-classroom').filter({ hasText: 'no courses completed yet' }).waitFor();
  else await tid('mr-classroom').filter({ hasText: `certificate ${rec.classroom.courses[0].certificateNo}` }).waitFor();

  const before = (await mine()).length;
  assert.equal(await tid('contact-tickets').getByTestId('ticket').count(), before);
  await tid('tkn-add').click();
  await tid('tk-new-msg').filter({ hasText: 'Say what the customer needs.' }).waitFor();
  await tid('tkn-subject').fill(subject);
  await tid('tkn-p-high').click(); await tid('tkn-c-phone').click();
  await tid('tkn-details').fill('Water under the sink since Monday.');
  await tid('tkn-add').click();
  await tid('tk-new-msg').filter({ hasText: 'Ticket opened.' }).waitFor();
  let x = (await mine()).find(y => y.subject === subject);
  assert.deepEqual([x.priority, x.channel, x.status, x.description], ['high', 'phone', 'open', 'Water under the sink since Monday.']);
  const row = tid('contact-tickets').getByTestId('ticket').filter({ hasText: subject });
  await row.getByTestId('tk-tags').filter({ hasText: 'Open, High priority' }).waitFor();
  await row.getByTestId('tk-when').filter({ hasText: 'by Phone' }).waitFor();

  // Edit to urgent by email, then a note.
  await row.getByTestId('tk-edit-open').click();
  await row.getByTestId('tke-p-urgent').click(); await row.getByTestId('tke-c-email').click();
  await row.getByTestId('tke-save').click();
  await row.getByTestId('tk-tags').filter({ hasText: 'Urgent priority' }).waitFor();
  x = (await mine()).find(y => y.id === x.id);
  assert.deepEqual([x.priority, x.channel], ['urgent', 'email']);
  await row.getByTestId('tk-note-open').click();
  await row.getByTestId('tk-note-save').click();
  await row.getByTestId('tk-error').filter({ hasText: 'Write the note first.' }).waitFor();
  await row.getByTestId('tk-note-body').fill('Plumber booked for Thursday.');
  await row.getByTestId('tk-note-save').click();
  await row.getByTestId('tk-note').filter({ hasText: 'Plumber booked for Thursday.' }).waitFor();
  const one = await ok('GET', `${base}/tickets/${x.id}`, { token });
  assert.deepEqual(one.notes.map(n => n.body), ['Plumber booked for Thursday.']);
  assert.deepEqual(one.allowedMoves, ['waiting', 'resolved']);

  // Only the allowed moves show: Open to Waiting, Waiting to Resolved, Resolved to Closed, Closed back to Open.
  assert.equal(await row.getByTestId('tk-move-closed').count(), 0);
  await row.getByTestId('tk-move-waiting').click();
  await row.getByTestId('tk-tags').filter({ hasText: 'Waiting on customer' }).waitFor();
  await row.getByTestId('tk-move-resolved').click();
  await row.getByTestId('tk-tags').filter({ hasText: 'Resolved' }).waitFor();
  await row.getByTestId('tk-when').filter({ hasText: 'resolved' }).waitFor();
  x = (await mine()).find(y => y.id === x.id);
  assert.equal(x.status, 'resolved'); assert.ok(x.resolvedAt);
  await row.getByTestId('tk-move-closed').click();
  await row.getByTestId('tk-tags').filter({ hasText: 'Closed' }).waitFor();
  assert.deepEqual(await row.getByTestId('tk-move-open').count(), 1);
  assert.equal(await row.getByTestId('tk-move-resolved').count(), 0);

  // The Tickets tab: each view and count matches the API, and the contact link opens the contact.
  await go('/business/crm?tab=tickets');
  await tid('crm-tickets').waitFor();
  const all = await ok('GET', `${base}/tickets?view=all`, { token });
  for (const v of ['active', 'resolved', 'closed', 'all']) {
    await tid(`tk-view-${v}`).filter({ hasText: `(${all.counts[v]})` }).waitFor();
    await tid(`tk-view-${v}`).click();
    const want = (await ok('GET', `${base}/tickets?view=${v}`, { token })).tickets;
    if (!want.length) await tid('tk-none').waitFor();
    for (let i = 0; i < 50 && (await tid('ticket').count()) !== want.length; i++) await page.waitForTimeout(100);
    assert.equal(await tid('ticket').count(), want.length);
    if (want.length) await tid('ticket').filter({ hasText: want[want.length - 1].subject }).first().waitFor();
  }
  await tid('tk-view-closed').click();
  const closedRow = tid('ticket').filter({ hasText: subject });
  await closedRow.getByTestId('tk-move-open').click();
  await tid('ticket').filter({ hasText: subject }).waitFor({ state: 'detached' });
  assert.equal((await mine()).find(y => y.id === x.id).status, 'open');
  await tid('tk-view-active').click();
  await tid('ticket').filter({ hasText: subject }).getByTestId('tk-contact').click();
  await page.waitForURL(new RegExp(`/business/contact/${contact.id}`));
  await go('/business/crm?tab=tickets&view=all');
  await tid('tk-view-all').filter({ hasText: `(${(await ok('GET', `${base}/tickets?view=all`, { token })).counts.all})` }).waitFor();
});

test('post impressions from the phone: a post by another business that stays on screen in the feed for a second is counted once for the day, a post of the member own business is not, and the post page does not count it again the same day', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const seen = (id) => Number(execFileSync('psql', [DB, '-qtAX', '-c', `select count(*) from page_views where kind = 'post' and ref_id = '${id}'`]).toString().trim());
  const own = await ok('POST', '/v1/social/posts', { token, body: { kind: 'text', body: `Own impression post ${fx.tag}`, businessId: fx.b.business.id, visibility: 'public' } });
  const other = await ok('POST', '/v1/social/posts', { token: fx.a.user.token, body: { kind: 'text', body: `Impression check ${fx.tag}`, businessId: fx.a.business.id, visibility: 'public' } });
  const ownId = own.id ?? own.post?.id, otherId = other.id ?? other.post?.id;
  assert.ok(ownId && otherId);
  assert.deepEqual([seen(ownId), seen(otherId)], [0, 0]);
  await go('/feed');
  await tid('post-card').filter({ hasText: `Impression check ${fx.tag}` }).waitFor();
  await tid('post-card').filter({ hasText: `Own impression post ${fx.tag}` }).waitFor();
  for (let i = 0; i < 80 && seen(otherId) === 0; i++) await page.waitForTimeout(100);
  assert.equal(seen(otherId), 1, 'the other business post is counted');
  await page.waitForTimeout(1500);
  assert.equal(seen(ownId), 0, 'the member own business post is not counted');
  await go(`/social/p/${otherId}`);
  await tid('post-card').filter({ hasText: `Impression check ${fx.tag}` }).waitFor();
  await page.waitForTimeout(2500);
  assert.equal(seen(otherId), 1, 'one count per viewer per day');
  // Alpha's My Numbers counts it as a post impression.
  const m = (await ok('GET', `/v1/revenue-reports/metrics?businessId=${fx.a.business.id}&period=today`, { token: fx.a.user.token })).metrics.find(x => x.key === 'post_impressions');
  assert.ok(m.value >= 1, `post impressions ${m.value}`);
});

test('member page connect, refer and share: Connect With This Business and Refer My Business open the filled in forms, the own page hides both, Share My Business copies the page link, and a signed out visitor is sent to sign in first', async () => {
  const a = fx.a, b = fx.b;
  await go(`/m/${a.business.slug}`);
  await tid('member-ask-intro').filter({ hasText: 'Connect With This Business' }).click();
  await page.waitForURL('**/business/introductions**');
  await tid('intro-target-picked').filter({ hasText: a.name }).waitFor();
  await go(`/m/${a.business.slug}`);
  await tid('member-refer').filter({ hasText: 'Refer My Business' }).click();
  await page.waitForURL(/\/business\/referrals\?/);
  await tid('referral-to').filter({ hasText: a.name }).waitFor();
  // Share copies the page link where the browser has no share sheet.
  await go(`/m/${a.business.slug}`);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  await page.evaluate(() => { try { delete Object.getPrototypeOf(navigator).share; } catch {} });
  await tid('member-share').click();
  await tid('member-share-note').filter({ hasText: 'Link copied. Paste it anywhere to share this business.' }).waitFor();
  assert.ok((await page.evaluate(() => navigator.clipboard.readText())).endsWith(`/m/${a.business.slug}`));
  // The own page has share but not connect or refer.
  await go(`/m/${b.business.slug}`);
  await tid('member-share').waitFor();
  assert.equal(await tid('member-ask-intro').count(), 0);
  assert.equal(await tid('member-refer').count(), 0);
  // A signed out visitor sees all three and is sent to sign in.
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  try {
    await g.goto(`${APP}/m/${a.business.slug}`); await g.waitForLoadState('networkidle');
    await g.getByTestId('member-share').waitFor();
    assert.equal(await g.getByTestId('member-refer').count(), 1);
    await g.getByTestId('member-ask-intro').click();
    await g.waitForURL('**/sign-in**');
  } finally { await gctx.close(); }
});

test('success stories: the home screen shows the newest public success story posts for everyone, a members only story stays off it, a story opens its post page, and the feed has a Success stories filter, matching the API', async () => {
  const a = fx.a;
  const mk = async (body, visibility) => (await call('POST', '/v1/social/posts', { token: a.user.token, body: { kind: 'success_story', body, visibility, businessId: a.business.id, action: 'publish' } })).json.id;
  const pub = await mk(`We closed a joint bid with a member ${fx.tag}`, 'public');
  const mem = await mk(`Members only story ${fx.tag}`, 'members');
  try {
    const api = (await call('GET', '/v1/social/feed?filter=stories&limit=3')).json.posts;
    assert.ok(api.some(p => p.id === pub));
    assert.ok(!api.some(p => p.id === mem));
    const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
    const g = await gctx.newPage();
    try {
      await g.goto(`${APP}/`); await g.waitForLoadState('networkidle');
      await g.getByTestId('home-stories').waitFor();
      assert.equal(await g.getByTestId('home-story').count(), api.length);
      assert.equal(await g.getByTestId('home-story').filter({ hasText: `Members only story ${fx.tag}` }).count(), 0);
      await g.getByTestId('home-story').filter({ hasText: `We closed a joint bid with a member ${fx.tag}` }).click();
      await g.waitForURL(`**/social/p/${pub}`);
    } finally { await gctx.close(); }
    // Signed in, the feed filter lists success stories only.
    await go('/feed');
    await Promise.all([page.waitForResponse(r => r.url().includes('filter=stories')), tid('filter-stories').click()]);
    await page.getByText(`We closed a joint bid with a member ${fx.tag}`).first().waitFor();
    await page.getByText(`Members only story ${fx.tag}`).first().waitFor();
  } finally {
    for (const id of [pub, mem]) await call('DELETE', `/v1/social/posts/${id}`, { token: a.user.token, body: {} });
  }
});

test('products page and sponsored placements: the public Products and Services page lists what the API lists with search and a services choice, sponsored placements show on the products and Spotlight pages labeled Sponsored, a tap counts one click, and the ads form offers the new places', async () => {
  const c = fx.c; const admin = fx.admin.token;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const sql = (q) => execFileSync('psql', [DB, '-qtAX', '-c', q], { encoding: 'utf8' }).trim();
  const name = `Bookkeeping cleanup ${fx.tag}`;
  const lst = await ok('POST', '/v1/listings', { token: c.user.token, body: { businessId: c.business.id, kind: 'service', name, pricingMode: 'request', primaryAction: 'request_information', visibility: 'public' } });
  await ok('POST', `/v1/listings/${lst.id}/publish`, { token: c.user.token, body: { publish: true } });
  // Ads start on a Central day; a UTC date runs a day ahead in the Central evening.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()), later = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const mkAd = async (slot, headline) => { const ad = await ok('POST', '/v1/governance/ads', { token: admin, body: { sponsorName: c.name, businessId: c.business.id, slot, headline, targetUrl: 'https://example.org/offer', startsOn: today, endsOn: later } });
    await ok('POST', `/v1/governance/ads/${ad.id}/review`, { token: admin, body: { decision: 'approved' } }); return ad; };
  const pAd = await mkAd('products', `Gamma products ad ${fx.tag.slice(0, 20)}`);
  const sAd = await mkAd('spotlight', `Gamma spotlight ad ${fx.tag.slice(0, 20)}`);
  try {
    await go('/discover');
    await tid('discover-products').click();
    await tid('products').waitFor();
    const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
    const all = (await ok('GET', '/v1/listings?limit=60', { token: me })).listings;
    await tid('listing-card').first().waitFor();
    assert.equal(await tid('listing-card').count(), all.length);
    const svc = (await ok('GET', '/v1/listings?limit=60&kind=service,consultation,custom_quote', { token: me })).listings;
    await tid('pr-group-services').click();
    await page.waitForTimeout(800);
    assert.equal(await tid('listing-card').count(), svc.length);
    await tid('pr-search').fill(name);
    await tid('pr-search-go').click();
    await page.waitForTimeout(800);
    assert.equal(await tid('listing-card').count(), 1);
    await tid('listing-card').filter({ hasText: name }).waitFor();
    await tid('pr-business').filter({ hasText: c.name }).waitFor();
    // The products placement, labeled Sponsored; a tap counts one click.
    const ad = tid('sponsored-ad').filter({ hasText: `Gamma products ad ${fx.tag.slice(0, 20)}` });
    await ad.getByText('Sponsored').waitFor();
    assert.equal(sql(`select count(*) from ad_clicks where ad_id = '${pAd.id}'`), '0');
    // Seen once it has been at least half on screen for one second (website RR-127), once a day per visitor.
    await ad.scrollIntoViewIfNeeded();
    for (let i = 0; i < 50 && sql(`select count(*) from ad_impressions where ad_id = '${pAd.id}'`) !== '1'; i++) await page.waitForTimeout(100);
    assert.equal(sql(`select count(*) from ad_impressions where ad_id = '${pAd.id}'`), '1');
    const [pop] = await Promise.all([ctx.waitForEvent('page'), ad.click()]);
    for (let i = 0; i < 50 && sql(`select count(*) from ad_clicks where ad_id = '${pAd.id}'`) !== '1'; i++) await page.waitForTimeout(100);
    assert.equal(sql(`select count(*) from ad_clicks where ad_id = '${pAd.id}'`), '1');
    await pop.close();
    // The Spotlight page placement.
    await go('/spotlight');
    await tid('sponsored-ad').filter({ hasText: `Gamma spotlight ad ${fx.tag.slice(0, 20)}` }).waitFor();
    assert.equal(await tid('sponsored-ad').filter({ hasText: `Gamma products ad ${fx.tag.slice(0, 20)}` }).count(), 0);
    // The ads form offers the three new places.
    await go('/business/governance?tab=ads');
    for (const s of ['spotlight', 'communities', 'products']) await tid(`ad-slot-${s}`).waitFor();
    await tid('ad-slot-products').filter({ hasText: 'Products and services page' }).waitFor();
    // Gamma reads the results of its placements, the same figures the API gives.
    const an = await ok('GET', `/v1/governance/ads/analytics?businessId=${c.business.id}`, { token: c.user.token });
    const pr = an.placements.find(x => x.id === pAd.id);
    assert.deepEqual([pr.impressions, pr.clicks, pr.clickRatePct], [1, 1, 100]);
    const back = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
    await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), c.user.token);
    try {
      await go('/business/governance?tab=ads');
      await tid('sponsor-totals').filter({ hasText: `Seen ${an.totals.impressions} · Clicks ${an.totals.clicks}` }).waitFor();
      assert.equal(await tid('sponsor-result').count(), an.placements.length);
      await tid('sponsor-result').filter({ hasText: `Gamma products ad ${fx.tag.slice(0, 20)}` }).filter({ hasText: '1 seen · 1 clicks (100%) · 0 questions · 0 won deals' }).waitFor();
      // Website RR-145: the monthly sponsor report for this Central month, then the month before, matching the API.
      const rep = await ok('GET', `/v1/governance/ads/report?businessId=${c.business.id}`, { token: c.user.token });
      assert.equal(rep.months.length, 12);
      const R = tid('sponsor-month-report');
      await R.getByText(`Monthly sponsor report: ${rep.business.name}`).waitFor();
      const figs = (T) => [`Seen: ${T.impressions}`, `Clicks: ${T.clicks}`, `Questions from placements: ${T.inquiries}`, `Sponsor page visits: ${T.sponsorPageVisits}`, `Questions on the sponsor page: ${T.sponsorPageQuestions}`,
        `Member page visits: ${T.memberPageVisits}`, `Product views: ${T.productViews}`, `Product inquiries: ${T.productInquiries}`];
      assert.deepEqual((await R.getByTestId('smr-fig').allInnerTexts()).slice(0, 8), figs(rep.totals));
      assert.equal(await R.getByTestId('smr-placement').count(), rep.placements.length);
      assert.equal(await R.getByTestId(`smr-month-${rep.month}`).count(), 1);
      const prev = rep.months.find(m => m < rep.month);
      const old = await ok('GET', `/v1/governance/ads/report?businessId=${c.business.id}&month=${prev}`, { token: c.user.token });
      await R.getByTestId(`smr-month-${prev}`).click();
      await R.getByTestId('smr-period').filter({ hasText: new Date(prev + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) }).waitFor();
      assert.deepEqual((await R.getByTestId('smr-fig').allInnerTexts()).slice(0, 8), figs(old.totals));
      assert.equal(await R.getByTestId('smr-placement').count(), old.placements.length);
      assert.equal((await call('GET', `/v1/governance/ads/report?businessId=${c.business.id}`, { token: back })).status, 403, 'another business cannot read it');
    } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), back); }
  } finally {
    for (const a of [pAd, sAd]) await call('POST', `/v1/governance/ads/${a.id}/review`, { token: admin, body: { decision: 'ended' } });
  }
});

test('dues grace period on the phone: with a grace period set by the office, a business past its paid through date shows the past due and last grace dates on My Business, in Settings and on a CRM member record, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const admin = fx.admin.token; const a = fx.a.business; const b = fx.b.business;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const sql = (q) => execFileSync('psql', [DB, '-qtAX', '-c', q], { encoding: 'utf8' }).trim();
  const before = sql(`select business_id || '|' || status || '|' || coalesce(paid_through::text, '') || '|' || coalesce(grace_until::text, '') from memberships where business_id in ('${a.id}', '${b.id}')`).split('\n');
  try {
    await ok('POST', '/v1/admin/membership/settings', { token: admin, body: { graceDays: 10 } });
    sql(`update memberships set paid_through = (now() at time zone 'America/Chicago')::date - 3, status = 'active', grace_until = null where business_id in ('${a.id}', '${b.id}')`);
    const m = (await ok('GET', `/v1/membership/status?businessId=${b.id}`, { token })).membership;
    assert.equal(m.status, 'grace');
    assert.ok(m.grace && m.grace.pastDueSince && m.grace.lastDay);
    // My Business notice.
    await go('/business');
    await tid('dues-grace-notice').filter({ hasText: 'Your membership stays in good standing through the grace period' }).waitFor();
    // Settings, Membership card.
    await go('/business/settings');
    await tid('mbs-status').filter({ hasText: 'Status: Grace period' }).waitFor();
    await tid('dues-grace').filter({ hasText: 'dues past due since' }).waitFor();
    // Website RR-137: another business's CRM member record shows good standing only, never the grace dates.
    const contact = (await ok('GET', `/v1/crm/${b.id}/contacts?limit=200`, { token })).contacts.find(c => c.linkedUserId === fx.a.user.id);
    assert.ok(contact, 'linked contact from the appointments test');
    const rec = await ok('GET', `/v1/crm/${b.id}/contacts/${contact.id}/member-record`, { token });
    assert.deepEqual([rec.membership, rec.duesGrace], ['in_good_standing', []]);
    await go(`/business/contact/${contact.id}`);
    await tid('member-record').waitFor();
    await page.waitForTimeout(800);
    assert.equal(await tid('mr-grace').count(), 0);
  } finally {
    for (const line of before) { const [id, st, pt, gu] = line.split('|');
      sql(`update memberships set status = '${st}', paid_through = ${pt ? `'${pt}'` : 'null'}, grace_until = ${gu ? `'${gu}'` : 'null'} where business_id = '${id}'`); }
    await call('POST', '/v1/admin/membership/settings', { token: admin, body: { graceDays: 0 } });
  }
  // Back in good standing with no grace period, the notice is gone.
  await go('/business');
  await tid('business-name').waitFor();
  await page.waitForTimeout(800);
  assert.equal(await tid('dues-grace-notice').count(), 0);
});

test('academy and community pages: the public Academy lists the published courses by category with who teaches each one, as the website does, the Community page lists what the network offers and the nine levels, links open the matching screens, and a signed out visitor gets the join link', async () => {
  await go('/discover');
  await tid('discover-academy').click();
  await tid('academy').getByText('Learn from people who have done it').waitFor();
  // Website RR-194: the public Academy lists the catalog, members-only courses included.
  const pub = (await call('GET', '/v1/classroom/catalog', {})).json.courses;
  assert.ok(pub.length >= 35, 'THE NET starter courses are published');
  await tid('ac-course').first().waitFor();
  assert.equal(await tid('ac-course').count(), pub.length);
  await tid('academy-notice').filter({ hasText: 'Education only. Not legal, tax, investment, lending, credit repair or counseling advice.' }).waitFor();
  const starter = pub.find(c => c.teacher?.kind === 'network');
  assert.ok(starter, 'a course presented by THE NET');
  await tid('ac-course').filter({ hasText: starter.title }).getByTestId('ac-course-teacher').filter({ hasText: `Presented by THE NET · ${starter.lessons} lessons` }).waitFor();
  assert.equal(await tid('ac-empty').count(), 0);
  await tid('academy-teach').filter({ hasText: 'Members apply once to teach' }).waitFor();
  await tid('ac-teach').click();
  await page.waitForURL('**/business/classroom?tab=teach');
  await tid('teach-how').waitFor();
  await go('/academy');
  await tid('ac-classroom').click();
  await page.waitForURL('**/business/classroom');
  await go('/discover');
  await tid('discover-community').click();
  await tid('community').getByText('The network between meetings').waitFor();
  assert.equal(await tid('cy-feature').count(), 6);
  assert.deepEqual((await tid('cy-level').allInnerTexts()).map(x => x.replace(/\s+/g, ' ').trim()), ['1 New Member', '2 Active Member', '3 Connector', '4 Collaborator', '5 Business Builder', '6 Network Leader', '7 Business Mentor', '8 Executive Ambassador', '9 Founders Circle']);
  assert.equal(await tid('cy-join').count(), 0);
  await tid('cy-feature').filter({ hasText: 'Calendar' }).click();
  await page.waitForURL('**/events');
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  try {
    await g.goto(`${APP}/community`); await g.waitForLoadState('networkidle');
    await g.getByTestId('cy-join').waitFor();
    await g.goto(`${APP}/academy`); await g.waitForLoadState('networkidle');
    await g.getByTestId('ac-course').first().waitFor();
    assert.equal(await g.getByTestId('ac-classroom').count(), 0);
    await g.getByTestId('ac-teach').click();
    await g.waitForURL('**/sign-in');
  } finally { await gctx.close(); }
});

test('invitation messages on the phone: the Referral tab shows the email, text and post the API fills in with the member link, edits stay within the text limit, and Copy puts the words on the clipboard', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business;
  const m = (await call('GET', `/v1/onboarding/invite-messages?businessId=${b.id}`, { token })).json;
  assert.ok(m.text.includes(m.link) && m.email.body.includes(m.link) && m.social.includes(m.link));
  await go('/business/crm?tab=referral');
  const box = tid('invite-messages'); await box.waitFor();
  assert.equal(await tid('invite-email-subject').inputValue(), m.email.subject);
  assert.equal(await tid('invite-email-body').inputValue(), m.email.body);
  assert.equal(await tid('invite-text-body').inputValue(), m.text);
  assert.equal(await tid('invite-social-body').inputValue(), m.social);
  await tid('invite-text-count').filter({ hasText: `${m.text.length} of ${m.textLimit} characters` }).waitFor();
  await tid('invite-text-body').fill('x'.repeat(m.textLimit + 40));
  assert.equal((await tid('invite-text-body').inputValue()).length, m.textLimit);
  const mine = `Join me on THE NET ${m.link}`;
  await tid('invite-text-body').fill(mine);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  await tid('invite-text-copy').click();
  await tid('invite-note').filter({ hasText: 'Text message copied.' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), mine);
  await tid('invite-email-copy').click();
  await tid('invite-note').filter({ hasText: 'Email copied.' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `${m.email.subject}\n\n${m.email.body}`);
  await tid('invite-social-copy').click();
  await tid('invite-note').filter({ hasText: 'Post copied.' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), m.social);
});

test('room milestones and meetings on the phone: in a collaboration room a milestone is added and marked reached, a meeting is scheduled in Central time with a place, answered, downloaded as the same calendar file the API serves and canceled, and the room history lists each step, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const central = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  const room = (await ok('POST', '/v1/spotlight/rooms', { token, body: { name: `Plan room ${fx.tag}`.slice(0, 120), kind: 'project', openToJoin: false, businessId: fx.b.business.id } })).id;
  const plans = () => ok('GET', `/v1/spotlight/rooms/${room}/plans`, { token });
  await go(`/business/room/${room}`);
  await tid('milestone-summary').filter({ hasText: 'No milestones yet' }).waitFor();
  // A milestone, added and marked reached.
  await tid('milestone-title').fill('Pricing sheet');
  await tid('milestone-target').fill(central(Date.now() + 9 * 864e5));
  await tid('milestone-add').click();
  await tid('milestone-summary').filter({ hasText: '0 of 1 milestones reached' }).waitFor();
  await tid('room-milestone').filter({ hasText: 'Pricing sheet · Planned' }).getByTestId('milestone-toggle').click();
  await tid('milestone-summary').filter({ hasText: '1 of 1 milestones reached' }).waitFor();
  assert.equal((await plans()).milestones[0].status, 'reached');
  // A meeting needs a place or a link.
  const day = central(Date.now() + 2 * 864e5);
  await tid('meeting-title').fill('Kickoff');
  await tid('meeting-date').fill(day); await tid('meeting-time').fill('14:30');
  await tid('meeting-add').click();
  await tid('plans-msg').filter({ hasText: 'Give a place or an https meeting link.' }).waitFor();
  await tid('meeting-place').fill('Main office');
  await tid('meeting-add').click();
  const card = tid('room-meeting').filter({ hasText: 'Kickoff' }); await card.waitFor();
  let mt = (await plans()).meetings.find(m => m.title === 'Kickoff');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(mt.startsAt)).map(x => [x.type, x.value]));
  assert.equal(`${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`, `${day} 14:30`);
  assert.deepEqual([mt.durationMin, mt.place, mt.myAnswer], [60, 'Main office', 'going']);
  await card.getByTestId('meeting-my-answer').filter({ hasText: 'Your answer: Going' }).waitFor();
  await card.getByTestId('meeting-not-going').click();
  await tid('room-meeting').filter({ hasText: 'Kickoff' }).getByTestId('meeting-my-answer').filter({ hasText: 'Your answer: Not going' }).waitFor();
  // The calendar file is the one the API serves (DTSTAMP is the moment each file was made).
  const dl = page.waitForEvent('download');
  await tid('room-meeting').filter({ hasText: 'Kickoff' }).getByTestId('meeting-ics').click();
  const got = readFileSync(await (await dl).path()).toString();
  const want = await (await fetch(`${API}/v1/spotlight/rooms/${room}/meetings/${mt.id}/ics`, { headers: { authorization: `Bearer ${token}`, 'x-thenet-association': 'the-net' } })).text();
  const noStamp = (x) => x.replace(/^DTSTAMP:.*$/m, 'DTSTAMP:');
  assert.equal(noStamp(got), noStamp(want));
  assert.ok(got.includes('SUMMARY:Kickoff'));
  await tid('room-meeting').filter({ hasText: 'Kickoff' }).getByTestId('meeting-cancel').click();
  await tid('room-meeting').filter({ hasText: 'Kickoff · Canceled' }).waitFor();
  assert.equal((await plans()).meetings.find(m => m.id === mt.id).status, 'canceled');
  const hist = (await plans()).history;
  assert.equal(await tid('room-history-row').count(), hist.length);
  for (const w of ['added milestone: Pricing sheet', 'marked reached: Pricing sheet', 'scheduled meeting: Kickoff', 'canceled meeting: Kickoff']) await tid('room-history-row').filter({ hasText: w }).first().waitFor();
});

test('download my data after a membership ends: an owner whose membership is suspended sees the download on My Business and in Settings and gets the same file the API serves, and an active member sees nothing', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business;
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const sql = (q) => execFileSync('psql', [DB, '-qtAX', '-c', q], { encoding: 'utf8' }).trim();
  await go('/business');
  await tid('business-name').waitFor();
  await page.waitForTimeout(800);
  assert.equal(await tid('ended-export').count(), 0);
  const was = sql(`select status from memberships where business_id = '${b.id}' order by updated_at desc limit 1`);
  try {
    sql(`update memberships set status = 'suspended' where business_id = '${b.id}'`);
    const list = (await call('GET', '/v1/privacy/ended-export', { token })).json.businesses;
    assert.deepEqual(list.map(x => [x.businessId, x.state]), [[b.id, 'suspended']]);
    await go('/business');
    await tid('ended-export-row').filter({ hasText: fx.b.name }).filter({ hasText: 'Membership suspended' }).waitFor();
    await go('/business/settings');
    const row = tid('ended-export-row').filter({ hasText: fx.b.name }); await row.waitFor();
    const dl = page.waitForEvent('download');
    await row.getByTestId('ended-export-download').click();
    const file = await dl;
    const got = JSON.parse(readFileSync(await file.path()).toString());
    const want = await (await fetch(`${API}/v1/privacy/ended-export/${b.id}`, { headers: { authorization: `Bearer ${token}`, 'x-thenet-association': 'the-net' } })).json();
    const strip = (o) => JSON.stringify(o, (k, v) => /^(generatedAt|exportedAt|createdAt_export)$/.test(k) ? undefined : v);
    assert.equal(strip(got), strip(want));
    assert.ok(JSON.stringify(got).includes(fx.b.name));
    await tid('ended-export-msg').filter({ hasText: 'Your data file was saved.' }).waitFor();
  } finally { sql(`update memberships set status = '${was}' where business_id = '${b.id}'`); }
});

test('bid deadline notices on the phone: the member sets their own rule in notification settings, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const rule = async () => (await call('GET', '/v1/notifications/bid-deadlines', { token })).json;
  assert.deepEqual(await rule(), { enabled: true, daysBefore: 3 });
  await go('/business/notification-settings');
  const card = tid('bid-deadline-rule'); await card.waitFor();
  await tid('bid-deadline-summary').filter({ hasText: 'On. You get a notice 3 days before the due date of each government bid your business is watching or preparing. Owners, managers and sales reps get these notices.' }).waitFor();
  assert.equal(await tid('bid-deadline-days').inputValue(), '3');
  assert.equal(await tid('bid-deadline-save').isDisabled(), true);
  try {
    await tid('bid-deadline-days').fill('61');
    await tid('bid-deadline-save').click();
    await tid('bid-deadline-msg').filter({ hasText: 'Enter a whole number of days from 0 to 60.' }).waitFor();
    assert.deepEqual(await rule(), { enabled: true, daysBefore: 3 });
    await tid('bid-deadline-days').fill('7');
    await tid('bid-deadline-save').click();
    await tid('bid-deadline-msg').filter({ hasText: 'Bid deadline notices saved.' }).waitFor();
    assert.deepEqual(await rule(), { enabled: true, daysBefore: 7 });
    await tid('bid-deadline-summary').filter({ hasText: 'On. You get a notice 7 days before the due date' }).waitFor();
    await tid('bid-deadline-days').fill('0');
    await tid('bid-deadline-save').click();
    await tid('bid-deadline-summary').filter({ hasText: 'On. You get a notice on the due date' }).waitFor();
    assert.deepEqual(await rule(), { enabled: true, daysBefore: 0 });
    await tid('bid-deadline-enabled').locator('input').click();
    await tid('bid-deadline-save').click();
    await tid('bid-deadline-summary').filter({ hasText: 'Off. You get no bid deadline notices.' }).waitFor();
    assert.deepEqual(await rule(), { enabled: false, daysBefore: 0 });
    await go('/business/notification-settings');
    await tid('bid-deadline-summary').filter({ hasText: 'Off.' }).waitFor();
    assert.equal(await tid('bid-deadline-enabled').locator('input').isChecked(), false);
  } finally { await call('PUT', '/v1/notifications/bid-deadlines', { token, body: { enabled: true, daysBefore: 3 } }); }
});

test('brand kit on the phone: the owner saves the tagline, colors, fonts, voice and usage notes, adds a brand file, downloads the same bytes, has a mismatched file refused and deletes a file after confirming, matching the API; another business is refused', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business; const base = `/v1/brand-kit/${b.id}`;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  await go('/business');
  await tid('menu-brand-kit').click();
  await page.waitForURL('**/business/brand-kit');
  await tid('brand-no-colors').waitFor();
  await tid('brand-no-files').waitFor();
  await tid('brand-files-title').filter({ hasText: 'Brand files (0 of 20)' }).waitFor();
  assert.equal(await tid('brand-save').isDisabled(), true);

  // A color code that is not #RRGGBB is refused on the phone and nothing is saved.
  await tid('brand-tagline-input').fill(`Built for Texas ${fx.tag}`);
  await tid('brand-color-label-0').fill('Emerald');
  await tid('brand-color-hex-0').fill('#0b3d2e');
  await tid('brand-color-hex-1').fill('zz');
  await tid('brand-save').click();
  await tid('brand-msg').filter({ hasText: 'Write the color as # and six letters or numbers, such as #1F6F50.' }).waitFor();
  assert.equal((await ok('GET', base, { token })).updatedAt, null);
  await tid('brand-color-hex-1').fill('c9a96e');
  await tid('brand-fonts-input').fill('Playfair Display, Inter');
  await tid('brand-voice-input').fill('Plain, warm and direct.');
  await tid('brand-usage-input').fill('Keep the logo on ivory or emerald only.');
  await tid('brand-save').click();
  await tid('brand-msg').filter({ hasText: 'The brand kit was saved.' }).waitFor();
  let kit = await ok('GET', base, { token });
  assert.deepEqual([kit.canEdit, kit.tagline, kit.colors, kit.fonts, kit.voice, kit.usageNotes],
    [true, `Built for Texas ${fx.tag}`, [{ label: 'Emerald', hex: '#0B3D2E' }, { label: 'Color 2', hex: '#C9A96E' }], 'Playfair Display, Inter', 'Plain, warm and direct.', 'Keep the logo on ivory or emerald only.']);
  await tid('brand-tagline').filter({ hasText: `Built for Texas ${fx.tag}` }).waitFor();
  assert.equal(await tid('brand-color').count(), 2);
  await tid('brand-color').filter({ hasText: 'Emerald' }).filter({ hasText: '#0B3D2E' }).waitFor();
  await tid('brand-color').filter({ hasText: 'Color 2' }).filter({ hasText: '#C9A96E' }).waitFor();
  await tid('brand-fonts').filter({ hasText: 'Fonts: Playfair Display, Inter' }).waitFor();
  await tid('brand-voice').filter({ hasText: 'Brand voice: Plain, warm and direct.' }).waitFor();
  await tid('brand-usage').filter({ hasText: 'Usage notes: Keep the logo on ivory or emerald only.' }).waitFor();

  // A PNG is added with its title, listed like the API, and downloads with the same bytes.
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`logo ${fx.tag}`)]);
  await tid('brand-file-title').fill(`Primary logo ${fx.tag}`);
  let chooser = page.waitForEvent('filechooser');
  await tid('brand-file-add').click();
  await (await chooser).setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png });
  await tid('brand-msg').filter({ hasText: 'The file was added.' }).waitFor();
  const row = tid('brand-file').filter({ hasText: `Primary logo ${fx.tag}` });
  await row.filter({ hasText: 'PNG, 1 KB' }).filter({ hasText: fx.b.user.name }).waitFor();
  kit = await ok('GET', base, { token });
  assert.deepEqual(kit.files.map(f => [f.title, f.filename, f.contentType, f.sizeBytes, f.sha256]), [[`Primary logo ${fx.tag}`, 'logo.png', 'image/png', png.length, createHash('sha256').update(png).digest('hex')]]);
  await tid('brand-files-title').filter({ hasText: 'Brand files (1 of 20)' }).waitFor();
  const dl = page.waitForEvent('download');
  await row.getByTestId('brand-file-download').click();
  const got = readFileSync(await (await dl).path());
  assert.ok(got.equals(png));

  // A file whose content does not match its type is refused with the API's words, and nothing is stored.
  chooser = page.waitForEvent('filechooser');
  await tid('brand-file-add').click();
  await (await chooser).setFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('not really a picture') });
  await tid('brand-msg').filter({ hasText: 'The file content does not match its type.' }).waitFor();
  assert.equal((await ok('GET', base, { token })).files.length, 1);

  // Another business cannot read this brand kit.
  const other = await call('GET', base, { token: fx.a.user.token });
  assert.equal(other.status, 403);

  // Delete asks first; Keep it leaves the file, and Yes deletes it.
  await row.getByTestId('brand-file-delete').click();
  await tid('brand-delete-confirm').filter({ hasText: `Delete Primary logo ${fx.tag}? This cannot be undone.` }).waitFor();
  await row.getByTestId('brand-file-keep').click();
  assert.equal(await tid('brand-delete-confirm').count(), 0);
  assert.equal((await ok('GET', base, { token })).files.length, 1);
  await row.getByTestId('brand-file-delete').click();
  await row.getByTestId('brand-file-delete-yes').click();
  await tid('brand-msg').filter({ hasText: 'The file was deleted.' }).waitFor();
  await tid('brand-no-files').waitFor();
  assert.deepEqual((await ok('GET', base, { token })).files, []);
});

test('social profiles on the phone: the Members and map screen lists the businesses that chose to list social accounts, with only links on the platform hosts, in the API order, and the search, industry and platform filters match the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const was = (await ok('GET', `/v1/businesses/${b.id}`, { token })).business?.socialLinks ?? [];
  const api = async (qs = '') => ok('GET', `/v1/classroom/members/social${qs}`, { token });
  try {
    await ok('PATCH', `/v1/businesses/${b.id}`, { token, body: { socialLinks: ['https://instagram.com/beta' + fx.tag.toLowerCase().replace(/[^a-z0-9]/g, ''), 'https://www.linkedin.com/company/beta-social', 'https://example.org/not-a-platform'] } });
    const all = await api();
    const mine = all.profiles.find(p => p.businessId === b.id);
    assert.ok(mine, 'Beta lists social accounts');
    assert.deepEqual(mine.links.filter(l => l.platform !== 'website').map(l => l.platform), ['instagram', 'linkedin']);
    await go('/business/members?tab=social');
    await tid('mso-platform-all').filter({ hasText: `All platforms (${all.total})` }).waitFor();
    assert.equal(await tid('mso-row').count(), all.profiles.length);
    for (const p of all.platforms) await tid(`mso-platform-${p.key}`).filter({ hasText: `${p.label} (${p.count})` }).waitFor();
    const row = tid('mso-row').filter({ hasText: fx.b.name });
    await row.waitFor();
    const texts = await row.locator('[data-testid^="mso-link-"]').allTextContents();
    assert.deepEqual(texts, mine.links.map(l => l.platform === 'website' ? 'Website' : l.label));
    assert.equal(await row.getByText('example.org').count(), 0);
    // A link opens that platform's page.
    await page.evaluate(() => { window.__opened = []; window.__open0 = window.open; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
    await row.getByTestId('mso-link-linkedin').click();
    await page.waitForFunction(() => window.__opened.length === 1);
    assert.deepEqual(await page.evaluate(() => { window.open = window.__open0; return window.__opened; }), ['https://www.linkedin.com/company/beta-social']);
    // Platform filter.
    await tid('mso-platform-instagram').click();
    const ig = await api('?platform=instagram');
    await page.waitForFunction(n => document.querySelectorAll('[data-testid="mso-row"]').length === n, ig.profiles.length);
    assert.ok(ig.profiles.some(p => p.businessId === b.id));
    // Search that matches nothing.
    await tid('mso-platform-all').click();
    await tid('mso-q').fill(`no such business ${fx.tag}`);
    await tid('mso-search').click();
    await tid('mso-none').filter({ hasText: 'No member businesses match.' }).waitFor();
    assert.equal((await api(`?q=${encodeURIComponent(`no such business ${fx.tag}`)}`)).total, 0);
    // Search by business name, then the industry filter, each matching the API.
    await tid('mso-q').fill(fx.b.name);
    await tid('mso-search').click();
    const byName = await api(`?q=${encodeURIComponent(fx.b.name)}`);
    await tid('mso-platform-all').filter({ hasText: `All platforms (${byName.total})` }).waitFor();
    if (mine.industry) {
      await tid('mso-industry').filter({ hasText: mine.industry }).first().click();
      const byInd = await api(`?q=${encodeURIComponent(fx.b.name)}&industry=${encodeURIComponent(mine.industry)}`);
      await tid('mso-platform-all').filter({ hasText: `All platforms (${byInd.total})` }).waitFor();
      assert.equal(await tid('mso-row').count(), byInd.profiles.length);
    }
    // The business name opens its member page.
    await tid('mso-row').filter({ hasText: fx.b.name }).getByTestId('mso-business').click();
    await page.waitForURL(`**/m/${b.slug}`);
  } finally { await ok('PATCH', `/v1/businesses/${b.id}`, { token, body: { socialLinks: was } }); }
});

test('weekly promotion on the phone: the owner asks for a week, withdraws and asks again, the office features the business and publishes the week on the website, and My Business shows the week with a post to copy, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business; const admin = fx.admin.token;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const mine = async () => ok('GET', `/v1/promotions/requests?businessId=${b.id}`, { token });
  let r = await mine();
  assert.equal(r.canAsk, true);
  assert.equal(r.weeks.length, 12);
  const [thisWeek, nextWeek] = r.weeks;
  await go('/business');
  await tid('menu-promotion').click();
  await page.waitForURL('**/business/promotion');
  await tid('promotion-no-requests').waitFor();
  assert.equal(await tid('promotion-week').count(), 12);

  // Ask for next week with a note; that week leaves the choices.
  await tid('promotion-week').nth(1).click();
  await tid('promotion-note').fill(`Holiday catering ${fx.tag}`);
  await tid('promotion-ask-send').click();
  await tid('promotion-msg').filter({ hasText: 'Your request was sent to the office.' }).waitFor();
  r = await mine();
  assert.deepEqual(r.requests.map(x => [x.weekStart, x.status, x.note]), [[nextWeek, 'requested', `Holiday catering ${fx.tag}`]]);
  await tid('promotion-request').filter({ hasText: 'Asked' }).filter({ hasText: `Holiday catering ${fx.tag}` }).waitFor();
  assert.equal(await tid('promotion-week').count(), 11);

  // Withdraw, then the week can be asked for again.
  await tid('promotion-request').filter({ hasText: 'Asked' }).getByTestId('promotion-withdraw').click();
  await tid('promotion-msg').filter({ hasText: 'Your request was withdrawn.' }).waitFor();
  await tid('promotion-request').filter({ hasText: 'Withdrawn' }).waitFor();
  assert.equal((await mine()).requests[0].status, 'withdrawn');
  assert.equal(await tid('promotion-week').count(), 12);

  // Ask for this week; the office makes the week, features Beta and publishes it on the website.
  await tid('promotion-week').nth(0).click();
  await tid('promotion-ask-send').click();
  await tid('promotion-msg').filter({ hasText: 'Your request was sent to the office.' }).waitFor();
  const theme = `Holiday gifts from members ${fx.tag}`.slice(0, 80);
  const wk = await ok('POST', '/v1/promotions/admin/weeks', { token: admin, body: { weekStart: thisWeek, theme, note: 'Buy from each other this week.' } });
  try {
    await ok('POST', `/v1/promotions/admin/weeks/${wk.id}/feature`, { token: admin, body: { businessId: b.id } });
    await ok('POST', `/v1/promotions/admin/weeks/${wk.id}/publish`, { token: admin });
    const cur = (await ok('GET', '/v1/promotions/current', { token })).week;
    assert.equal(cur.theme, theme);
    const mineCur = cur.businesses.find(x => x.businessId === b.id);
    assert.ok(mineCur);
    await go('/business/promotion');
    await tid('promotion-request').filter({ hasText: 'Featured' }).waitFor();
    assert.equal(await tid('promotion-request').filter({ hasText: 'Featured' }).getByTestId('promotion-withdraw').count(), 0);

    // My Business shows the week and a post to copy.
    await go('/business');
    await tid('weekly-promotion-theme').filter({ hasText: theme }).waitFor();
    await tid('weekly-promotion').filter({ hasText: 'Buy from each other this week.' }).waitFor();
    assert.equal(await tid('promoted-business').count(), cur.businesses.length);
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    const card = tid('promoted-business').filter({ hasText: fx.b.name });
    await card.getByTestId('promoted-copy').click();
    await card.getByTestId('promoted-copied').waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), mineCur.post);
    assert.ok(mineCur.post.includes(`/m/${b.slug}`));
    await card.getByTestId('promoted-view').click();
    await page.waitForURL(`**/m/${b.slug}`);

    // Unpublished, the week leaves My Business.
    await ok('POST', `/v1/promotions/admin/weeks/${wk.id}/unpublish`, { token: admin });
    assert.equal((await ok('GET', '/v1/promotions/current', { token })).week, null);
    await go('/business');
    await tid('business-name').waitFor();
    await page.waitForTimeout(800);
    assert.equal(await tid('weekly-promotion').count(), 0);
  } finally {
    await call('POST', `/v1/promotions/admin/weeks/${wk.id}/unpublish`, { token: admin });
    await call('POST', `/v1/promotions/admin/weeks/${wk.id}/remove`, { token: admin, body: { businessId: b.id } });
  }
});

test('cross-promotion on the phone: Beta asks Gamma to cross-promote a campaign, a repeat is skipped, Gamma accepts on its phone and copies the post with its tagged link, and Beta sees the answer, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b.business, c = fx.c;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const name = `Winter open house ${fx.tag}`.slice(0, 120);
  await ok('POST', `/v1/crm/${b.id}/campaigns`, { token, body: { name, channel: 'instagram', destinationUrl: 'https://thenetdfw.com/events' } });
  await go('/business/crm?tab=social');
  await tid('crosspromo-send').waitFor();
  await tid('xp-campaign').filter({ hasText: name }).click();
  await tid('xp-goal').fill('Bring neighbors to the open house.');
  assert.equal(await tid('xp-send').isDisabled(), true);
  await tid('xp-partner').filter({ hasText: c.name }).click();
  await tid('xp-send').click();
  await tid('xp-msg').filter({ hasText: 'Sent to 1. Skipped 0.' }).waitFor();
  const mine = async () => (await ok('GET', `/v1/cross-promotions?businessId=${b.id}`, { token })).outgoing.find(o => o.campaign === name);
  assert.deepEqual((await mine()).partners.map(p => [p.business, p.status]), [[c.name, 'requested']]);
  await tid('crosspromo-campaign').filter({ hasText: name }).getByTestId('xp-partner-status').filter({ hasText: `${c.name}: Requested` }).waitFor();
  // Asking the same partner again is skipped.
  await tid('xp-campaign').filter({ hasText: name }).click();
  await tid('xp-partner').filter({ hasText: c.name }).click();
  await tid('xp-send').click();
  await tid('xp-msg').filter({ hasText: 'Sent to 0. Skipped 1.' }).waitFor();
  assert.equal((await mine()).partners.length, 1);

  // Gamma answers on its phone.
  const theirs = (await ok('GET', `/v1/cross-promotions?businessId=${c.business.id}`, { token: c.user.token })).incoming.find(q => q.campaign === name);
  assert.deepEqual([theirs.from, theirs.status, theirs.goal, theirs.link], [fx.b.name, 'requested', 'Bring neighbors to the open house.', undefined]);
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), c.user.token);
  try {
    await go('/business/crm?tab=social');
    const req = tid('crosspromo-request').filter({ hasText: `${fx.b.name}: ${name}` });
    await req.filter({ hasText: 'Requested' }).filter({ hasText: 'Bring neighbors to the open house.' }).waitFor();
    assert.equal(await req.getByTestId('xp-link').count(), 0);
    await req.getByTestId('xp-accept').click();
    await tid('xp-msg').filter({ hasText: 'Accepted. Your link and a ready post are below.' }).waitFor();
    const acc = (await ok('GET', `/v1/cross-promotions?businessId=${c.business.id}`, { token: c.user.token })).incoming.find(q => q.id === theirs.id);
    assert.equal(acc.status, 'accepted');
    assert.ok(new URL(acc.link).searchParams.get('utm_source') === `partner_${c.business.slug}`);
    await req.filter({ hasText: 'Accepted' }).getByTestId('xp-link').filter({ hasText: acc.link }).waitFor();
    assert.equal(await req.getByTestId('xp-accept').count(), 0);
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await req.getByTestId('xp-copy').click();
    await tid('xp-msg').filter({ hasText: 'The post was copied.' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), acc.post);
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }

  // Beta sees the answer.
  await go('/business/crm?tab=social');
  await tid('crosspromo-campaign').filter({ hasText: name }).getByTestId('xp-partner-status').filter({ hasText: `${c.name}: Accepted` }).waitFor();
  assert.equal((await mine()).partners[0].status, 'accepted');
});

test('room tasks on the phone: tasks are added for people in the room with a due date, an overdue task is labeled, a task is reassigned, marked done and reopened, and the summary and room history match the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const central = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  const room = (await ok('POST', '/v1/spotlight/rooms', { token, body: { name: `Task room ${fx.tag}`.slice(0, 120), kind: 'project', openToJoin: true, businessId: fx.b.business.id } })).id;
  await ok('POST', `/v1/spotlight/rooms/${room}/join`, { token: fx.c.user.token, body: { businessId: fx.c.business.id } });
  const plans = () => ok('GET', `/v1/spotlight/rooms/${room}/plans`, { token });
  let p = await plans();
  const gamma = p.people.find(q => q.id === fx.c.user.id), beta = p.people.find(q => q.id === fx.b.user.id);
  assert.ok(gamma && beta);
  const label = (q) => q.business ? `${q.name}, ${q.business}` : q.name;
  await go(`/business/room/${room}`);
  await tid('task-summary').filter({ hasText: 'No tasks yet' }).waitFor();
  assert.equal(await tid('task-assignee').count(), p.people.length);

  // A task needs someone to do it.
  await tid('task-title').fill('Draft the flyer');
  await tid('task-add').click();
  await tid('plans-msg').filter({ hasText: 'choose who it is for' }).waitFor();
  // A task for Gamma that was due yesterday shows as overdue.
  const yesterday = central(Date.now() - 864e5);
  await tid('task-assignee').filter({ hasText: label(gamma) }).click();
  await tid('task-due').fill(yesterday);
  await tid('task-add').click();
  const flyer = tid('room-task').filter({ hasText: 'Draft the flyer' });
  await flyer.filter({ hasText: 'Overdue' }).getByTestId('task-meta').filter({ hasText: `For ${gamma.name}` }).waitFor();
  p = await plans();
  let f = p.tasks.find(x => x.title === 'Draft the flyer');
  assert.deepEqual([f.assignedTo.id, f.dueOn, f.status, f.canReassign], [fx.c.user.id, yesterday, 'overdue', true]);
  // A task for Beta with no due date.
  await tid('task-title').fill('Book the venue');
  await tid('task-assignee').filter({ hasText: label(beta) }).click();
  await tid('task-add').click();
  const venue = tid('room-task').filter({ hasText: 'Book the venue' });
  await venue.filter({ hasText: 'Open' }).getByTestId('task-meta').filter({ hasText: 'For you' }).waitFor();
  await tid('task-summary').filter({ hasText: '0 of 2 tasks done' }).waitFor();

  // Reassign the flyer to Beta.
  await flyer.getByTestId('task-reassign').click();
  await flyer.getByTestId('task-reassign-to').filter({ hasText: label(beta) }).click();
  await flyer.getByTestId('task-meta').filter({ hasText: 'For you' }).waitFor();
  assert.equal((await plans()).tasks.find(x => x.title === 'Draft the flyer').assignedTo.id, fx.b.user.id);
  // Mark the venue done, then reopen it.
  await venue.getByTestId('task-toggle').click();
  await tid('task-summary').filter({ hasText: '1 of 2 tasks done' }).waitFor();
  await venue.filter({ hasText: 'Done' }).getByTestId('task-meta').filter({ hasText: 'done by' }).waitFor();
  assert.equal((await plans()).tasks.find(x => x.title === 'Book the venue').status, 'done');
  await venue.getByTestId('task-toggle').click();
  await tid('task-summary').filter({ hasText: '0 of 2 tasks done' }).waitFor();
  p = await plans();
  assert.equal(p.tasks.find(x => x.title === 'Book the venue').status, 'open');
  for (const a of ['added task', 'reassigned task', 'marked done', 'reopened task']) await tid('room-history-row').filter({ hasText: a }).first().waitFor();
  assert.equal(await tid('room-history-row').count(), p.history.length);
});

test('email links on the phone: the confirmation link confirms the email after a press, a used link is refused, a reset link asked for on the phone sets a new password that signs out the old session, and an incomplete or used link offers a new one', async () => {
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const sql = (q) => execFileSync('psql', [DB, '-qtAX', '-c', q], { encoding: 'utf8' }).trim();
  const email = `pw-${fx.tag}@example.org`.toLowerCase().replace(/[^a-z0-9@.-]/g, '');
  const tokenFrom = (tpl) => sql(`select substring(body_text from 'token=([A-Za-z0-9_-]+)') from outbound_messages where to_address = '${email}' and template_key = '${tpl}' order by created_at desc limit 1`);
  const u = await ok('POST', '/v1/auth/register', { body: { email, password: PASSWORD, displayName: 'Echo Owner', client: 'mobile' } });
  assert.equal((await call('GET', '/v1/auth/me', { token: u.token })).json.user.emailVerified, false);

  // Confirmation link: an incomplete link says so; the full link confirms only after the button is pressed.
  await go('/verify-email?token=short');
  await tid('verify-incomplete').filter({ hasText: 'This link is not complete.' }).waitFor();
  const vt = tokenFrom('verify_email');
  assert.match(vt, /^[A-Za-z0-9_-]{40,}$/);
  await go(`/verify-email?token=${vt}`);
  await tid('verify-confirm').waitFor();
  assert.equal(sql(`select email_verified_at is null from users where email = '${email}'`), 't', 'opening the link alone does not confirm');
  await tid('verify-confirm').click();
  await tid('verify-done').filter({ hasText: 'Your email address is confirmed.' }).waitFor();
  assert.equal((await call('GET', '/v1/auth/me', { token: u.token })).json.user.emailVerified, true);
  await go(`/verify-email?token=${vt}`);
  await tid('verify-confirm').click();
  await tid('verify-error').filter({ hasText: 'That link has expired or was already used.' }).waitFor();

  // Reset link asked for on the phone.
  await go('/sign-in?mode=forgot');
  await tid('sign-in-email').fill(email);
  await tid('forgot-submit').click();
  await page.getByText('If that email has an account, a reset link is on its way.').waitFor();
  const rt = tokenFrom('reset_password');
  assert.match(rt, /^[A-Za-z0-9_-]{40,}$/);
  await go('/reset-password');
  await tid('reset-incomplete').waitFor();
  await tid('reset-ask-new').waitFor();
  await go(`/reset-password?token=${rt}`);
  await tid('reset-password-field').fill('short');
  await tid('reset-save').click();
  await tid('reset-error').filter({ hasText: 'Use at least 12 characters that do not contain your email name.' }).waitFor();
  const NEWPW = `${PASSWORD}-changed`;
  await tid('reset-password-field').fill(NEWPW);
  await tid('reset-save').click();
  await tid('reset-done').filter({ hasText: 'Your password is changed and your other sessions are signed out.' }).waitFor();
  await tid('reset-sign-in').waitFor();
  assert.equal((await call('GET', '/v1/auth/me', { token: u.token })).status, 401, 'the old session is signed out');
  assert.equal((await call('POST', '/v1/auth/login', { body: { email, password: PASSWORD, client: 'mobile' } })).status, 401, 'the old password no longer works');
  assert.equal((await call('POST', '/v1/auth/login', { body: { email, password: NEWPW, client: 'mobile' } })).status, 200, 'the new password works');

  // The used reset link is refused and offers a new one, which opens the reset form on the sign-in screen.
  await go(`/reset-password?token=${rt}`);
  await tid('reset-password-field').fill(`${NEWPW}-again`);
  await tid('reset-save').click();
  await tid('reset-error').filter({ hasText: 'That link has expired or was already used.' }).waitFor();
  await tid('reset-ask-new').click();
  await tid('forgot-submit').waitFor();
  await shot('99-reset-password');
});

test('industry reports on the phone: the totals and every industry line match the live report from the API', async () => {
  await go('/business');
  await tid('menu-industry-reports').click();
  await tid('ir-totals').waitFor();
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const r = await call('GET', '/v1/ecosystem/industry-report', { token });
  assert.equal(r.status, 200);
  const rows = r.json.industries;
  assert.ok(rows.length > 0, 'the fixture has approved member businesses');
  const num = (x) => (typeof x === 'number' ? x : 0);
  const sum = (k) => rows.reduce((s, x) => s + num(x[k]), 0);
  assert.equal(await tid('ir-total-industries').innerText(), `Industries represented: ${rows.length}`);
  assert.equal(await tid('ir-total-members').innerText(), `Member businesses counted: ${sum('members')}`);
  assert.equal(await tid('ir-total-listings').innerText(), `Storefront items published: ${sum('listings')}`);
  assert.equal(await tid('ir-total-events').innerText(), `Upcoming member events: ${sum('upcomingEvents')}`);
  assert.equal(await tid('ir-row').count(), rows.length);
  const show = (x) => (typeof x === 'number' ? String(x) : 'fewer than 3');
  for (let i = 0; i < rows.length; i++) {
    const x = rows[i];
    assert.equal(await tid('ir-industry').nth(i).innerText(), x.industry);
    assert.equal(await tid('ir-row-counts').nth(i).innerText(), [`Members: ${show(x.members)}`, `Storefront items: ${show(x.listings)}`, `Open jobs: ${show(x.openJobs)}`, `Open quote requests: ${show(x.openQuotes)}`, `Upcoming events: ${show(x.upcomingEvents)}`].join('\n'));
  }
  // Counts of 1 or 2 come from the API as words; the phone shows the same number of them.
  const small = rows.reduce((n, x) => n + Object.values(x).filter(v => v === 'fewer than 3').length, 0);
  assert.equal((await tid('industry-reports').innerText()).split('fewer than 3').length - 1, small + 1, 'each small count plus the note');
  assert.match(await tid('ir-prepared').innerText(), /Counts from 1 to 2 are shown as fewer than 3\./);
  await shot('100-industry-reports');
});

test('questions and answers on the phone: Beta asks a question from the feed, Gamma answers on its phone, Beta marks, moves and takes off the mark, and the filters and counts match the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const c = fx.c;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const feedQ = async (answered) => ok('GET', `/v1/social/feed?filter=questions&answered=${answered}&limit=50`, { token });
  const text = `Who in the network installs commercial security cameras ${fx.tag}`;
  await go('/feed');
  await tid('filter-questions').click();
  await tid('question-filters').waitFor();
  const before = (await feedQ('all')).questionCounts;
  await tid('qfilter-all').filter({ hasText: `All questions (${before.all})` }).waitFor();
  await tid('question-ask').click();
  await tid('compose-body').fill(text);
  await tid('compose-publish').click();
  await tid('compose-result').filter({ hasText: 'Your post is published.' }).waitFor();
  const q = (await feedQ('waiting')).posts.find(p => p.body === text);
  assert.ok(q, 'the question is listed as waiting');
  assert.equal(q.kind, 'question');
  assert.deepEqual([q.question.answered, q.question.answers], [false, 0]);
  const counts = (await feedQ('all')).questionCounts;
  assert.deepEqual([counts.all, counts.waiting], [before.all + 1, before.waiting + 1]);
  await go('/feed');
  await tid('filter-questions').click();
  await tid('qfilter-waiting').filter({ hasText: `Waiting for an answer (${counts.waiting})` }).click();
  const card = tid('post-card').filter({ hasText: text });
  await card.getByTestId('question-status').filter({ hasText: 'Waiting for an answer' }).waitFor();
  assert.equal(await card.getByTestId('question-answers').innerText(), '0 answers');

  // Gamma answers twice on its phone; the asker's buttons are not shown to Gamma.
  const ans = ['Gamma has a licensed installer on staff.', 'Gamma can also refer a camera monitoring service.'];
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), c.user.token);
  try {
    await go(`/social/p/${q.id}`);
    await tid('no-answers').waitFor();
    for (const a of ans) {
      assert.equal(await tid('comment-send').innerText(), 'Post answer');
      await tid('comment-body').fill(a);
      await tid('comment-send').click();
      await tid('answer').filter({ hasText: a }).waitFor();
    }
    assert.equal(await tid('answer-mark').count(), 0);
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }
  const ids = (await ok('GET', `/v1/social/posts/${q.id}/comments`, { token })).comments.filter(x => !x.parentId).map(x => [x.body, x.id]);
  const idOf = (b) => ids.find(x => x[0] === b)[1];

  // Beta marks the second answer, which moves to the top; then moves the mark; then takes it off.
  await go(`/social/p/${q.id}`);
  await tid('question-status').filter({ hasText: 'Waiting for an answer' }).waitFor();
  assert.equal(await tid('question-answers').innerText(), '2 answers');
  assert.equal(await tid('answer-mark').count(), 2);
  await tid('answer').filter({ hasText: ans[1] }).getByTestId('answer-mark').click();
  await tid('answer-msg').filter({ hasText: 'The answer is marked.' }).waitFor();
  await tid('question-status').filter({ hasText: 'Answered' }).waitFor();
  assert.match(await tid('answer').first().innerText(), /Marked as the answer/);
  assert.match(await tid('answer').first().innerText(), new RegExp(ans[1]));
  let api = (await ok('GET', `/v1/social/posts/${q.id}`, { token })).post.question;
  assert.deepEqual([api.answered, api.answerId, api.answerBy.id], [true, idOf(ans[1]), c.user.id]);
  await tid('answer').filter({ hasText: ans[0] }).getByTestId('answer-mark').click();
  await tid('answer').first().filter({ hasText: ans[0] }).getByTestId('marked-answer').waitFor();
  assert.equal(await tid('marked-answer').count(), 1);
  assert.equal((await ok('GET', `/v1/social/posts/${q.id}`, { token })).post.question.answerId, idOf(ans[0]));
  await tid('answer-unmark').click();
  await tid('answer-msg').filter({ hasText: 'The mark is taken off.' }).waitFor();
  await tid('question-status').filter({ hasText: 'Waiting for an answer' }).waitFor();
  assert.equal(await tid('marked-answer').count(), 0);
  assert.equal((await ok('GET', `/v1/social/posts/${q.id}`, { token })).post.question.answered, false);

  // Marked again, it leaves Waiting for an answer and shows under Answered, with the counts the API gives.
  await tid('answer').filter({ hasText: ans[0] }).getByTestId('answer-mark').click();
  await tid('question-status').filter({ hasText: 'Answered' }).waitFor();
  const after = (await feedQ('answered'));
  assert.ok(after.posts.some(p => p.id === q.id));
  assert.ok(!(await feedQ('waiting')).posts.some(p => p.id === q.id));
  await go('/feed');
  await tid('filter-questions').click();
  await tid('qfilter-answered').filter({ hasText: `Answered (${after.questionCounts.answered})` }).click();
  await tid('post-card').filter({ hasText: text }).getByTestId('question-status').filter({ hasText: 'Answered' }).waitFor();
  assert.equal(await tid('post-card').filter({ hasText: text }).getByTestId('question-answers').innerText(), '2 answers');
  await tid('qfilter-waiting').click();
  await tid('qfilter-waiting').filter({ hasText: `(${after.questionCounts.waiting})` }).waitFor();
  // The list reloads for the new view; the answered question leaves it.
  await tid('post-card').filter({ hasText: text }).waitFor({ state: 'detached' });
  await page.waitForLoadState('networkidle');
  assert.equal(await tid('post-card').filter({ hasText: text }).count(), 0);
  await shot('101-questions');
});

test('pinned announcements on the phone: a post the office pins leads the All view once with its last day, other views leave it in place, and an unpinned post goes back to its turn, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const text = `Office hours move to the Dallas chapter room this month ${fx.tag}`;
  const post = await ok('POST', '/v1/social/posts', { token: fx.c.user.token, body: { kind: 'announcement', body: text, visibility: 'members', businessId: fx.c.business.id, action: 'publish' } });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const until = new Date(Date.parse(today + 'T12:00:00Z') + 5 * 86400000).toISOString().slice(0, 10);
  assert.equal((await call('POST', `/v1/social/posts/${post.id}/pin`, { token, body: { pinned: true, until } })).status, 403, 'members cannot pin');
  await ok('POST', `/v1/social/posts/${post.id}/pin`, { token: fx.admin.token, body: { pinned: true, until } });
  try {
    const feed = await ok('GET', '/v1/social/feed?filter=all&limit=25', { token });
    assert.deepEqual(feed.pinned.map(p => p.id), [post.id]);
    assert.equal(feed.canPin, false);
    await go('/feed');
    const pinned = tid('pinned-posts').getByTestId('post-card');
    await pinned.filter({ hasText: text }).waitFor();
    assert.equal(await pinned.count(), feed.pinned.length);
    const label = new Date(until + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    assert.equal(await pinned.filter({ hasText: text }).getByTestId('pinned-label').innerText(), `Pinned announcement until ${label}`);
    assert.equal(await tid('post-card').filter({ hasText: text }).count(), 1, 'listed once, at the top');
    await tid('filter-trending').click();
    await tid('post-card').filter({ hasText: text }).waitFor();
    assert.equal(await tid('pinned-posts').count(), 0);
    assert.equal(await tid('post-card').filter({ hasText: text }).getByTestId('pinned-label').count(), 1, 'the label stays on the post in other views');
  } finally {
    await ok('POST', `/v1/social/posts/${post.id}/pin`, { token: fx.admin.token, body: { pinned: false } });
  }
  await go('/feed');
  await tid('post-card').filter({ hasText: text }).waitFor();
  assert.equal(await tid('pinned-posts').count(), 0);
  assert.equal(await tid('post-card').filter({ hasText: text }).getByTestId('pinned-label').count(), 0);
  await shot('102-pinned');
});

test('room shared documents on the phone: a person in the room adds a PDF that downloads with the same SHA-256, a program file is refused, only the uploader or the host can remove, and the room history and counts match the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const room = (await ok('POST', '/v1/spotlight/rooms', { token, body: { name: `Docs room ${fx.tag}`.slice(0, 120), kind: 'project', openToJoin: true, businessId: fx.b.business.id } })).id;
  await ok('POST', `/v1/spotlight/rooms/${room}/join`, { token: fx.c.user.token, body: { businessId: fx.c.business.id } });
  const plans = () => ok('GET', `/v1/spotlight/rooms/${room}/plans`, { token });
  await go(`/business/room/${room}`);
  await tid('room-docs-none').waitFor();
  assert.equal(await tid('room-docs-count').innerText(), `Only people in this room see these documents. 0 of ${(await plans()).documentLimit}.`);

  const pdf = Buffer.from(`%PDF-1.4\n% THE NET room plan ${fx.tag}\n%%EOF\n`);
  const sha = createHash('sha256').update(pdf).digest('hex');
  await tid('room-doc-title').fill(`Project plan ${fx.tag}`);
  let chooser = page.waitForEvent('filechooser');
  await tid('room-doc-add').click();
  await (await chooser).setFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: pdf });
  await tid('plans-msg').filter({ hasText: 'Document added.' }).waitFor();
  const mine = tid('room-document').filter({ hasText: `Project plan ${fx.tag}` });
  await mine.waitFor();
  let p = await plans();
  assert.equal(p.documents.length, 1);
  const d = p.documents[0];
  assert.deepEqual([d.title, d.filename, d.contentType, d.sizeBytes, d.sha256, d.canRemove], [`Project plan ${fx.tag}`, 'plan.pdf', 'application/pdf', pdf.length, sha, true]);
  assert.match(await mine.getByTestId('room-document-meta').innerText(), new RegExp(`^plan\\.pdf · 1 KB · added by ${d.addedBy}`));
  assert.equal(await mine.getByTestId('room-document-sha').innerText(), `SHA-256 ${sha}`);
  const dl = page.waitForEvent('download');
  await mine.getByTestId('room-document-open').click();
  assert.equal(createHash('sha256').update(readFileSync(await (await dl).path())).digest('hex'), sha);

  // A program file is refused with the API's words; a business outside the room cannot open the document.
  const exe = { name: 'setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ fake program') };
  const refused = await call('POST', `/v1/spotlight/rooms/${room}/documents`, { token, body: { filename: exe.name, base64: exe.buffer.toString('base64') } });
  assert.ok(refused.status >= 400);
  chooser = page.waitForEvent('filechooser');
  await tid('room-doc-add').click();
  await (await chooser).setFiles(exe);
  await tid('plans-msg').filter({ hasText: refused.json.message }).waitFor();
  assert.equal((await plans()).documents.length, 1);
  assert.ok([403, 404].includes((await call('GET', `/v1/spotlight/rooms/${room}/documents/${d.id}`, { token: fx.a.user.token })).status));

  // Gamma adds a document; on Gamma's phone only Gamma's own document can be removed.
  const csv = Buffer.from('week,task\n1,flyer\n');
  await ok('POST', `/v1/spotlight/rooms/${room}/documents`, { token: fx.c.user.token, body: { title: `Gamma schedule ${fx.tag}`, filename: 'schedule.csv', base64: csv.toString('base64') } });
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), fx.c.user.token);
  try {
    await go(`/business/room/${room}`);
    await tid('room-document').filter({ hasText: `Gamma schedule ${fx.tag}` }).waitFor();
    assert.equal(await tid('room-document').count(), 2);
    assert.equal(await tid('room-document').filter({ hasText: `Gamma schedule ${fx.tag}` }).getByTestId('room-document-remove').count(), 1);
    assert.equal(await tid('room-document').filter({ hasText: `Project plan ${fx.tag}` }).getByTestId('room-document-remove').count(), 0);
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }
  assert.equal((await call('DELETE', `/v1/spotlight/rooms/${room}/documents/${d.id}`, { token: fx.c.user.token })).status, 403);

  // The host removes Gamma's document after confirming.
  await go(`/business/room/${room}`);
  const theirs = tid('room-document').filter({ hasText: `Gamma schedule ${fx.tag}` });
  await theirs.getByTestId('room-document-remove').click();
  await theirs.getByTestId('room-document-remove-yes').click();
  await tid('plans-msg').filter({ hasText: 'Document removed.' }).waitFor();
  await theirs.waitFor({ state: 'detached' });
  p = await plans();
  assert.deepEqual(p.documents.map(x => x.id), [d.id]);
  assert.equal(await tid('room-docs-count').innerText(), `Only people in this room see these documents. 1 of ${p.documentLimit}.`);
  assert.equal(await tid('room-history-row').count(), p.history.length);
  await tid('room-history-row').filter({ hasText: 'added document' }).first().waitFor();
  await tid('room-history-row').filter({ hasText: 'removed document' }).waitFor();
});

test('Business Exchange ask link on the phone: the website link for one product or service opens it with the visitor form when signed out and the member form for another business, and its links lead to the member page and Find me someone like this', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const b = fx.b;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const name = `Window washing ${fx.tag}`;
  const lst = await ok('POST', '/v1/listings', { token, body: { businessId: b.business.id, kind: 'service', name, pricingMode: 'request', primaryAction: 'request_information', visibility: 'public' } });
  await ok('POST', `/v1/listings/${lst.id}/publish`, { token, body: { publish: true } });
  const email = `exchange-${fx.tag.toLowerCase()}@example.org`;
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  try {
    await g.goto(`${APP}/exchange/ask/${lst.id}`); await g.waitForLoadState('networkidle');
    await g.getByTestId('listing-ask-business').filter({ hasText: `From ${b.name}` }).waitFor();
    const card = g.getByTestId('listing-card').filter({ hasText: name });
    assert.equal(await card.getByTestId('inquiry-open').count(), 0);
    await card.getByTestId('guest-open').click();
    await card.getByTestId('guest-name').fill('Sam Visitor');
    await card.getByTestId('guest-email').fill(email);
    await card.getByTestId('guest-message').fill('Do you wash second floor windows');
    await card.getByTestId('guest-consent').click();
    await card.getByTestId('guest-send').click();
    await card.getByTestId('inquiry-result').filter({ hasText: 'Your request was sent.' }).waitFor();
  } finally { await gctx.close(); }
  const q = (await ok('GET', `/v1/ecosystem/guest-inquiries?businessId=${b.business.id}`, { token })).inquiries.find(x => x.email === email);
  assert.deepEqual([q.name, q.listing.name, q.message], ['Sam Visitor', name, 'Do you wash second floor windows']);

  // Gamma, signed in, gets the member form; the links open the member page and Find me someone like this.
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), fx.c.user.token);
  try {
    await go(`/exchange/ask/${lst.id}`);
    const card = tid('listing-card').filter({ hasText: name });
    await card.getByTestId('inquiry-open').waitFor();
    assert.equal(await card.getByTestId('guest-open').count(), 0);
    await tid('listing-ask-member').click();
    await page.waitForURL(new RegExp(`/m/${b.business.slug}`));
    await go(`/exchange/ask/${lst.id}`);
    await tid('listing-ask-like').click();
    await page.waitForURL(new RegExp(`/like-this\\?.*id=${lst.id}`));
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }
  await ok('POST', `/v1/listings/${lst.id}/publish`, { token, body: { publish: false } });
});

test('Events on partner websites on the phone: the host invites a member business, the partner opens the notice, places the event on its website, lists its websites and copies the embed and link card, a referral link opened in the app credits the registration to the partner link, and the host sees the results and removes the partner, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const b = fx.b, c = fx.c;
  const title = `Partner mixer ${fx.tag}`;
  const start = new Date(Date.now() + 11 * 864e5); const end = new Date(start.getTime() + 2 * 3600e3);
  const ev = await ok('POST', '/v1/events', { token, body: { organizerBusinessId: b.business.id, kind: 'networking', title, description: 'Members meet and trade referrals.',
    startsAt: start.toISOString(), endsAt: end.toISOString(), timeZone: 'America/Chicago', venueName: 'Main Street Hall', address: '100 Main St, Dallas, TX', visibility: 'public', guestEligibility: 'public',
    cancellationPolicy: 'Cancel any time before the event.' } });
  // Website RR-184: sign-up, tickets and check-in are for THE NET's own events, so the events office makes this one THE NET's.
  await asNet(ev.id);
  await ok('POST', `/v1/events/${ev.id}/publish`, { token });
  await ok('POST', `/v1/events/${ev.id}/review`, { token: fx.admin.token, body: { decision: 'approve', reason: 'Approved for the mobile test run' } });
  const hostApi = async () => ok('GET', `/v1/event-partners/events/${ev.id}`, { token });

  // The host invites Gamma from the event's manage screen.
  await go(`/business/host/${ev.id}`);
  const wp = tid('website-partners');
  await wp.getByTestId('ep-none').waitFor();
  await wp.getByTestId('ep-direct').filter({ hasText: '0 registered directly on THE NET.' }).waitFor();
  await tid('ep-biz-search').fill(c.name);
  await tid('ep-biz-search-go').click();
  await tid('ep-biz-pick').filter({ hasText: c.name }).first().click();
  await tid('ep-invite').click();
  await tid('ep-msg').filter({ hasText: 'Invitation sent.' }).waitFor();
  await tid('ep-partner').filter({ hasText: `${c.name} · Invited` }).getByTestId('ep-partner-links').filter({ hasText: 'No links yet' }).waitFor();
  let p = (await hostApi()).partners.find(x => x.business.id === c.business.id);
  assert.equal(p.status, 'invited');

  let embed, card;
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), c.user.token);
  try {
    // The invitation notice opens Partner events.
    await go('/business/notifications');
    await tid('notification-row').filter({ hasText: `You're invited to partner on "${title}"` }).first().click();
    await page.waitForURL(/\/business\/on-my-site/);
    const mine = tid('ep-mine').filter({ hasText: title });
    const hostName = (await ok('GET', `/v1/event-partners/mine?businessId=${c.business.id}`, { token: c.user.token })).partners.find(x => x.id === p.id).hostName;
    assert.ok(hostName);
    await mine.getByTestId('ep-mine-meta').filter({ hasText: `hosted by ${hostName}` }).waitFor();
    assert.equal(await mine.getByTestId('ep-get-embed').count(), 0);
    await mine.getByTestId('ep-approve').click();
    await tid('ep-msg').filter({ hasText: 'Approved. Get your links below.' }).waitFor();

    // A website with a path is refused with the API's words; a proper origin is saved scheme and host only.
    await mine.getByTestId('ep-origins').fill('https://www.gamma-example.com/events');
    await mine.getByTestId('ep-origins-save').click();
    await tid('ep-msg').filter({ hasText: 'https://www.gamma-example.com/events is not a website origin. Use the form https://www.example.com with no path.' }).waitFor();
    await mine.getByTestId('ep-origins').fill('https://WWW.Gamma-Example.com, https://shop.gamma-example.com');
    await mine.getByTestId('ep-origins-save').click();
    await tid('ep-msg').filter({ hasText: 'Websites saved.' }).waitFor();

    // An embed and a link card, each made once.
    await mine.getByTestId('ep-get-embed').click();
    await tid('ep-msg').filter({ hasText: 'Link ready.' }).waitFor();
    await mine.getByTestId('ep-get-link_card').click();
    await mine.getByTestId('ep-link').nth(1).waitFor();
    assert.equal(await mine.getByTestId('ep-get-embed').count(), 0);
    assert.equal(await mine.getByTestId('ep-get-link_card').count(), 0);
    assert.equal(await mine.getByTestId('ep-get-website').count(), 1);
    const me = (await ok('GET', `/v1/event-partners/mine?businessId=${c.business.id}`, { token: c.user.token })).partners.find(x => x.id === p.id);
    assert.equal(me.status, 'approved');
    assert.deepEqual(me.allowedOrigins, ['https://www.gamma-example.com', 'https://shop.gamma-example.com']);
    embed = me.links.find(l => l.channel === 'embed'); card = me.links.find(l => l.channel === 'link_card');
    assert.equal(me.links.length, 2);
    await mine.getByTestId('ep-link').filter({ hasText: `Embed: ${embed.url}` }).waitFor();
    await mine.getByTestId('ep-link').filter({ hasText: `Link card: ${card.url}` }).filter({ hasText: 'Link card: 0 clicks, 0 registered' }).waitFor();

    // Copying puts the link, the embed code and the link card code on the clipboard, the same code the website shows.
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await mine.getByTestId('ep-copy-link_card').click();
    await tid('ep-msg').filter({ hasText: 'Copied.' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), card.url);
    await mine.getByTestId('ep-copy-embed-code').click();
    const code = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(code, new RegExp(`^<iframe src="[^"]+/embed/${embed.token}" title="${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" style="width:100%;min-height:360px;border:0" loading="lazy"></iframe>$`));
    await mine.getByTestId('ep-copy-card-code').click();
    const cc = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(cc.startsWith(`<a href="${card.url}" style=`) && cc.includes(`<b>${title}</b>`) && cc.endsWith('<br>Register on THE NET</a>'), cc);
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }

  // The host's notice of the approval links the event (website RR-150); its page offers Manage, which opens the partner panel.
  await go('/business/notifications');
  await tid('notification-row').filter({ hasText: `A partner accepted your invitation to partner on "${title}"` }).first().click();
  await page.waitForURL(new RegExp(`/events/${ev.id}$`));
  await tid('event-manage').click();
  await page.waitForURL(new RegExp(`/business/host/${ev.id}$`));
  await tid('ep-partner').filter({ hasText: `${c.name} · Approved` }).waitFor();

  // Alpha opens the link card's referral link in the app: the click is counted and the registration is credited to Gamma's link.
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), fx.a.user.token);
  try {
    await go(`/r/${card.token}`);
    await page.waitForURL(new RegExp(`/events/${ev.id}\\?ref=${card.token}`));
    await tid('rsvp').waitFor(); if (await tid('policy-accept').count()) await tid('policy-accept').click();
    await tid('rsvp').click();
    await tid('rsvp-status').waitFor();
    await go('/r/AAAAAAAAAAAAAAAA');
    await tid('partner-link-dead').filter({ hasText: 'This event link is no longer active.' }).waitFor();
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }
  const reg = (await ok('GET', `/v1/events/${ev.id}`, { token: fx.a.user.token })).myRegistration;
  assert.equal(reg.status, 'confirmed');
  p = (await hostApi()).partners.find(x => x.id === p.id);
  const cl = p.links.find(l => l.channel === 'link_card');
  assert.deepEqual([cl.clicks, cl.registrations], [1, 1]);
  assert.equal((await hostApi()).directRegistrations, 0);

  // The host sees the partner's results and removes the partner, who is told.
  await go(`/business/host/${ev.id}`);
  const row = tid('ep-partner').filter({ hasText: `${c.name} · Approved` });
  await row.getByTestId('ep-partner-links').filter({ hasText: 'Embed: 0 clicks, 0 registered · Link card: 1 clicks, 1 registered' }).waitFor();
  await row.getByTestId('ep-remove').click();
  await tid('ep-msg').filter({ hasText: 'Partner removed.' }).waitFor();
  await tid('ep-partner').filter({ hasText: `${c.name} · Removed` }).waitFor();
  assert.equal((await hostApi()).partners.find(x => x.id === p.id).status, 'removed');
  const notes = (await ok('GET', '/v1/notifications', { token: c.user.token })).notifications ?? [];
  assert.ok(notes.some(n => n.title === `Your business is no longer a partner on "${title}"` && n.link === '/portal/events?tab=partner'));
  await ok('POST', `/v1/events/${ev.id}/cancel`, { token, body: { reason: 'End of the partner test.' } });
});

test('Event calendar on the phone: day, week and month views in Central time list the same events as the API, move by period, open a day from the month, filter to my events, the host gets a Manage button on the event page, and a tracked share link opens in the app', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const a = fx.a;
  const D = centralDay(new Date(Date.now() + 23 * 864e5));
  const at = (h) => new Date(Date.parse(centralMidnight(D)) + h * 3600e3).toISOString();
  const mk = async (title, h) => {
    const e = await ok('POST', '/v1/events', { token: a.user.token, body: { organizerBusinessId: a.business.id, kind: 'workshop', title, description: 'A members workshop.',
      startsAt: at(h), endsAt: at(h + 2), timeZone: 'America/Chicago', venueName: 'Main Street Hall', address: '100 Main St, Dallas, TX', visibility: 'public', guestEligibility: 'public', capacity: 40,
      cancellationPolicy: 'Cancel any time before the event.' } });
    // Website RR-184: sign-up, tickets and check-in are for THE NET's own events, so the events office makes this one THE NET's.
    await asNet(e.id, 40);
    await ok('POST', `/v1/events/${e.id}/publish`, { token: a.user.token });
    await ok('POST', `/v1/events/${e.id}/review`, { token: fx.admin.token, body: { decision: 'approve', reason: 'Approved for the mobile test run' } });
    return e.id;
  };
  const t1 = `Calendar workshop ${fx.tag}`, t2 = `Second workshop ${fx.tag}`;
  const e1 = await mk(t1, 10), e2 = await mk(t2, 18);
  await ok('POST', `/v1/events/${e1}/register`, { token, body: { quantity: 1, policyAccepted: true } });
  const apiOn = async (view, day, mine) => { const p = period(view, day); return (await ok('GET', `/v1/events?from=${encodeURIComponent(p.from)}&to=${encodeURIComponent(p.to)}&limit=500${mine ? '&mine=true' : ''}`, { token })).events; };
  const label = (d) => new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));

  // Day view from a website calendar link, through the phone's link map.
  await go(`/events?view=day&date=${D}`);
  await tid('calendar-title').filter({ hasText: label(D) }).waitFor();
  const dayCard = tid(`cal-day-${D}`);
  await dayCard.getByTestId('cal-event').filter({ hasText: t2 }).waitFor();
  assert.equal(await dayCard.getByTestId('cal-event').count(), onDay(await apiOn('day', D), D).length);
  const times = await page.evaluate(([s, e]) => [s, e].map(x => new Date(x).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' })), [at(10), at(12)]);
  await dayCard.getByTestId('cal-event').filter({ hasText: `${t1} · Workshop` }).getByTestId('cal-event-meta').filter({ hasText: `${times[0]} to ${times[1]} · Main Street Hall · ${a.name} · 39 spots left` }).waitFor();

  // Week view: seven days Sunday to Saturday, next and previous move by a week.
  await tid('cal-view-week').click();
  const w = period('week', D);
  await tid('calendar-title').filter({ hasText: `${label(w.start)} to ${label(addDays(w.end, -1))}` }).waitFor();
  assert.equal(await page.locator('[data-testid^="cal-day-"]').count(), 7);
  const wk = await apiOn('week', D);
  for (const d of [w.start, addDays(w.start, 3), D]) assert.equal(await tid(`cal-day-${d}`).getByTestId('cal-event').count(), onDay(wk, d).length, d);
  await tid('cal-next').click();
  await tid('calendar-title').filter({ hasText: label(w.end) }).waitFor();
  await tid('cal-prev').click();
  await tid('calendar-title').filter({ hasText: label(w.start) }).waitFor();

  // Month view: each day shows the API's count; a day opens the day view.
  await tid('cal-view-month').click();
  const m = period('month', D); const mo = await apiOn('month', D);
  await tid('calendar-title').filter({ hasText: new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m.start + 'T00:00:00Z')) }).waitFor();
  assert.equal(await page.locator('[data-testid^="cal-cell-2"]').count(), m.days);
  for (let i = 0; i < m.days; i++) {
    const d = addDays(m.start, i); const n = onDay(mo, d).length;
    // The day number is the visible text; the spoken name gives the date and the number of events, shown as up to three dots.
    const cell = tid(`cal-cell-${d}`);
    assert.equal(await cell.getAttribute('aria-label'), `${Number(d.slice(8))}, ${label(d)}${n ? `, ${n} events` : ''}`, d);
    assert.equal(await cell.getByTestId('cal-cell-count').count(), n ? 1 : 0, d);
  }
  await tid(`cal-cell-${D}`).click();
  await tid('calendar-title').filter({ hasText: label(D) }).waitFor();

  // Only events I signed up for: Beta registered for the first workshop only.
  await tid('cal-mine').click();
  await tid('cal-mine').filter({ hasText: 'Show all events' }).waitFor();
  await tid(`cal-day-${D}`).getByTestId('cal-event').filter({ hasText: t2 }).waitFor({ state: 'detached' });
  await tid(`cal-day-${D}`).getByTestId('cal-event').filter({ hasText: t1 }).waitFor();
  assert.equal(await tid(`cal-day-${D}`).getByTestId('cal-event').count(), onDay(await apiOn('day', D, true), D).length);
  await tid('cal-mine').filter({ hasText: 'Show all events' }).click();
  await tid(`cal-day-${D}`).getByTestId('cal-event').filter({ hasText: t2 }).waitFor();
  await tid('cal-today').click();
  await tid('calendar-title').filter({ hasText: label(centralDay()) }).waitFor();
  await tid('cal-view-list').click();
  await tid('event-calendar').waitFor({ state: 'detached' });

  // An event opens from the calendar; Beta is not the host, so there is no Manage button.
  await go(`/events?view=day&date=${D}`);
  await tid('cal-event').filter({ hasText: t2 }).click();
  await page.waitForURL(new RegExp(`/events/${e2}$`));
  assert.equal(await tid('event-manage').count(), 0);

  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    // The host's own event page offers Manage, which opens the manage screen (the notices for a host link the event).
    await go(`/events/${e2}`);
    await tid('event-manage').click();
    await page.waitForURL(new RegExp(`/business/host/${e2}$`));
    await tid('website-partners').waitFor();
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }

  // A tracked share link: a THE NET page opens its phone screen and the click is counted; an unknown link says so.
  const item = await ok('POST', '/v1/spotlight/library', { token: a.user.token, body: { businessId: a.business.id, kind: 'photo', title: `Calendar share ${fx.tag}`, url: `https://thenetdfw.com/m/${a.business.slug}`, caption: 'Visit our page.' } });
  const link = (await ok('POST', `/v1/share-kit/items/${item.id}/link`, { token, body: { businessId: fx.b.business.id } })).trackedLink;
  const stk = link.split('/s/')[1];
  await go(`/s/${stk}`);
  await page.waitForURL(new RegExp(`/m/${a.business.slug}$`));
  await tid('member').waitFor();
  assert.equal((await ok('GET', `/v1/share-kit/items/${item.id}/stats?businessId=${fx.b.business.id}`, { token })).trackedClicks, 1);
  await go('/s/AAAAAAAAAAAAAAAA');
  await tid('shared-link-dead').filter({ hasText: 'This shared link is no longer active.' }).waitFor();
  for (const id of [e1, e2]) await ok('POST', `/v1/events/${id}/cancel`, { token: a.user.token, body: { reason: 'End of the calendar test.' } });
});

test('Search on the phone: one search across member businesses, products and services and public posts, a hashtag search, a city search that covers businesses only, and the website search link, each listing exactly what the public API returns', async () => {
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const a = fx.a;
  const tag = ('phonesearch' + fx.tag.replace(/[^A-Za-z0-9]/g, '')).toLowerCase().slice(0, 50);
  await ok('POST', '/v1/social/posts', { token: a.user.token, body: { kind: 'text', body: `Search check ${fx.tag} #${tag}`, businessId: a.business.id, visibility: 'public' } });
  // Website RR-198: the API caps lists for a caller without a paid membership, and the phone asks signed in, so compare with the signed-in member.
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const pub = async (path) => (await call('GET', path, { token: me })).json;
  // Each search waits for the phone's own requests, so no earlier result is counted.
  const search = async (part) => { await Promise.all([page.waitForResponse(r => r.url().includes(part)), tid('sr-go').click()]); await page.waitForLoadState('networkidle'); };

  await go('/discover');
  await tid('discover-search').click();
  await page.waitForURL(/\/search$/);
  await tid('sr-empty').waitFor();

  // A word searches businesses, products and services, and posts.
  await tid('sr-q').fill(a.name);
  await search('/v1/social/feed?');
  await tid('sr-business').filter({ hasText: a.name }).first().waitFor();
  const q = encodeURIComponent(a.name);
  const [bz, ls, ps] = await Promise.all([pub(`/v1/businesses?limit=12&q=${q}`), pub(`/v1/listings?limit=12&q=${q}`), pub(`/v1/social/feed?limit=10&q=${q}`)]);
  await tid('sr-listings').waitFor(); await tid('sr-posts').waitFor();
  assert.equal(await tid('sr-business').count(), bz.businesses.length);
  assert.equal(await tid('sr-listing').count(), ls.listings.length);
  assert.equal(await tid('sr-post').count(), ps.posts.length);
  if (!ls.listings.length) await tid('sr-no-listing').waitFor();

  // A hashtag searches posts by tag only.
  await tid('sr-q').fill(`#${tag}`);
  await search(`hashtag=${tag}`);
  await tid('sr-posts').getByText(`Posts tagged #${tag}`).waitFor();
  const hp = await pub(`/v1/social/feed?limit=10&hashtag=${tag}`);
  assert.equal(hp.posts.length, 1);
  await tid('sr-post').filter({ hasText: `Search check ${fx.tag}` }).waitFor();
  assert.equal(await tid('sr-post').count(), 1);
  assert.equal(await tid('sr-listings').count(), 0);
  await tid('sr-tag').filter({ hasText: `#${tag}` }).waitFor();

  // A city with a word covers member businesses only.
  await tid('sr-q').fill('');
  await tid('sr-city').fill('Dallas');
  await search('limit=12&city=Dallas');
  const cb = await pub('/v1/businesses?limit=12&city=Dallas');
  await tid('sr-business').first().waitFor();
  assert.equal(await tid('sr-business').count(), cb.businesses.length);
  assert.equal(await tid('sr-posts').count(), 0);
  await tid('sr-q').fill(a.name);
  await search('&city=Dallas');
  await tid('sr-scope').filter({ hasText: 'With a location or industry, the search covers member businesses.' }).waitFor();
  const cq = await pub(`/v1/businesses?limit=12&q=${q}&city=Dallas`);
  await page.waitForLoadState('networkidle');
  assert.equal(await tid('sr-business').count(), cq.businesses.length);
  assert.equal(await tid('sr-listings').count(), 0);

  // The website's search link opens the phone screen with the search run, and a business opens its page.
  await go(`/search?q=${q}`);
  await tid('sr-business').filter({ hasText: a.name }).first().click();
  await page.waitForURL(new RegExp(`/m/${a.business.slug}$`));
});

test('Networking on the phone: the dashboard and this week plan show what the API returns for the business, suggestions open the introduction and referral forms, and the member sets the grant deadline notice rule', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const biz = fx.b.business.id;
  const o = await ok('GET', `/v1/networking/overview?businessId=${biz}`, { token });
  const longDay = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d + 'T12:00:00Z'));

  await go('/business');
  await tid('menu-networking').click();
  await page.waitForURL(/\/business\/networking$/);
  await tid('net-referrals').waitFor();
  const f = o.referrals;
  await tid('net-ref-given').filter({ hasText: `Given: ${f.sentTotal} in all, ${f.sentOpen} open, ${f.sentWon} won` }).waitFor();
  await tid('net-ref-received').filter({ hasText: `Received: ${f.receivedTotal} in all, ${f.receivedOpen} open, ${f.receivedWon} won` }).waitFor();
  assert.equal(await tid('net-waiting-you').getByTestId('net-pending').count(), o.introductions.waitingOnYou.length);
  assert.equal(await tid('net-waiting-others').getByTestId('net-pending').count(), o.introductions.waitingOnOthers.length);
  // Each pending line says what the API says.
  for (const r of [...o.introductions.waitingOnYou, ...o.introductions.waitingOnOthers]) await tid('net-pending').filter({ hasText: r.what }).first().waitFor();
  assert.equal(await tid('net-relationship').count(), o.relationships.length);
  for (const x of o.relationships.slice(0, 5)) await tid('net-relationship').filter({ hasText: x.name }).first().waitFor();
  if (!o.relationships.length) await tid('net-no-relationships').waitFor();
  assert.equal(await tid('net-room').count(), o.collaboration.rooms.length);
  assert.equal(await tid('net-meeting').count(), o.collaboration.meetingsHeld.length);

  // This week: the week, suggestions with their reasons, and the other lists, as the API gives them.
  const w = await ok('GET', `/v1/networking/weekly?businessId=${biz}`, { token });
  await tid('nk-tab-weekly').click();
  await tid('net-week').filter({ hasText: `Week of ${longDay(w.weekStart)} to ${longDay(w.weekEnd)}` }).waitFor();
  assert.equal(await tid('net-suggestion').count(), w.suggestions.length);
  for (const s of w.suggestions) for (const r of s.reasons) await tid('net-suggestion').filter({ hasText: s.name }).getByTestId('net-reason').filter({ hasText: r }).first().waitFor();
  assert.equal(await tid('net-to-answer').getByTestId('net-pending').count(), w.introductionsToAnswer.length);
  assert.equal(await tid('net-followup').count(), w.referralFollowUps.length);
  for (const x of w.referralFollowUps) await tid('net-followup').filter({ hasText: x.what }).first().waitFor();
  assert.equal(await tid('net-event').count(), w.events.length);
  assert.equal(await tid('net-reconnect-row').count(), w.reconnect.length);
  if (w.suggestions.length) {
    const s = w.suggestions[0];
    await tid('net-suggestion').filter({ hasText: s.name }).getByTestId('net-ask-intro').click();
    await page.waitForURL(new RegExp(`/business/introductions\\?.*to=${s.businessId}`));
    await tid('intro-target-picked').filter({ hasText: s.name }).waitFor();
    await go('/business/networking?tab=weekly');
    await tid('net-suggestion').filter({ hasText: s.name }).getByTestId('net-refer').click();
    await page.waitForURL(new RegExp(`/business/referrals\\?.*to=${s.businessId}`));
  } else await tid('net-no-suggestions').waitFor();

  // Grant deadline notices: on by default 7 days before the close date; the member changes and restores the rule.
  const rule = async () => (await call('GET', '/v1/notifications/grant-deadlines', { token })).json;
  assert.deepEqual(await rule(), { enabled: true, daysBefore: 7 });
  await go('/business/notification-settings');
  await tid('grant-deadline-summary').filter({ hasText: "On. You get a notice 7 days before the close date of each grant project your business has not yet submitted. Owners, managers and each project's owner get these notices." }).waitFor();
  try {
    await tid('grant-deadline-days').fill('61');
    await tid('grant-deadline-save').click();
    await tid('grant-deadline-msg').filter({ hasText: 'Enter a whole number of days from 0 to 60.' }).waitFor();
    await tid('grant-deadline-days').fill('1');
    await tid('grant-deadline-save').click();
    await tid('grant-deadline-msg').filter({ hasText: 'Grant deadline notices saved.' }).waitFor();
    await tid('grant-deadline-summary').filter({ hasText: 'On. You get a notice 1 day before the close date' }).waitFor();
    assert.deepEqual(await rule(), { enabled: true, daysBefore: 1 });
    await tid('grant-deadline-enabled').locator('input').click();
    await tid('grant-deadline-save').click();
    await tid('grant-deadline-summary').filter({ hasText: 'Off. You get no grant deadline notices.' }).waitFor();
    assert.deepEqual(await rule(), { enabled: false, daysBefore: 1 });
  } finally { await ok('PUT', '/v1/notifications/grant-deadlines', { token, body: { enabled: true, daysBefore: 7 } }); }
});

test('Account in Settings: the phone shows the signed-in account as the API reports it, and the AI permission is given and withdrawn from Settings and shows on the assistants list', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const me = (await call('GET', '/v1/auth/me', { token })).json;
  const roles = { owner: 'Owner', manager: 'Manager', sales_rep: 'Sales representative', assistant: 'Assistant', finance: 'Finance' };
  await go('/business/settings');
  await tid('account-card').waitFor();
  assert.equal((await tid('account-name').innerText()).trim(), me.user.displayName);
  assert.equal((await tid('account-email').innerText()).trim(), me.user.email);
  assert.equal((await tid('account-businesses').innerText()).trim(), `Businesses: ${me.businesses.map(b => `${b.name} (${roles[b.role] ?? b.role})`).join(', ')}`);
  assert.match(await tid('account-mfa').innerText(), new RegExp(`^Two-step sign-in: ${me.user.mfaEnabled ? 'On' : 'Off'}\\.`));
  assert.equal((await tid('account-email-state').innerText()).trim(), `Email address: ${me.user.emailVerified ? 'Confirmed' : 'Not confirmed yet'}`);
  const c0 = (await call('GET', '/v1/agents/consent', { token })).json;
  assert.equal((await tid('ai-consent-text').innerText()).trim(), c0.text.trim());
  try {
    if (c0.given) { await tid('ai-consent-withdraw').click(); await tid('ai-consent-give').waitFor(); }
    assert.equal((await call('GET', '/v1/agents/consent', { token })).json.given, false);
    await tid('ai-consent-give').click();
    await tid('ai-consent-withdraw').waitFor();
    const c1 = (await call('GET', '/v1/agents/consent', { token })).json;
    assert.equal(c1.given, true);
    assert.match(await tid('ai-consent-state').innerText(), /You gave permission on/);
    await go('/business/agents');
    await tid('ai-consent').waitFor();
    await tid('ai-consent-withdraw').waitFor();
    await tid('ai-consent-withdraw').click();
    await tid('ai-consent-give').waitFor();
    assert.equal((await call('GET', '/v1/agents/consent', { token })).json.given, false);
    await go('/business/settings');
    await tid('ai-consent-give').waitFor();
    await tid('account-profile').click();
    await page.waitForURL(/\/business\/profile$/);
  } finally { await call('PUT', '/v1/agents/consent', { token, body: { given: c0.given, source: 'web' } }); }
});

test('Event results on the phone: a member visit to a published event page is counted once for the day, the host and its own people are not counted, and the host screen shows the figures the API reports', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const start = new Date(Date.now() + 9 * 864e5); const end = new Date(start.getTime() + 2 * 3600e3);
  const ev = await ok('POST', '/v1/events', { token, body: { organizerBusinessId: fx.b.business.id, kind: 'networking', title: `Results mixer ${fx.tag}`, description: 'Members meet and trade referrals.',
    startsAt: start.toISOString(), endsAt: end.toISOString(), timeZone: 'America/Chicago', venueName: 'Main Street Hall', address: '100 Main St, Dallas, TX', visibility: 'public', guestEligibility: 'public',
    cancellationPolicy: 'Cancel any time before the event.' } });
  // Website RR-184: sign-up, tickets and check-in are for THE NET's own events, so the events office makes this one THE NET's.
  await asNet(ev.id);
  await ok('POST', `/v1/events/${ev.id}/publish`, { token });
  await ok('POST', `/v1/events/${ev.id}/review`, { token: fx.admin.token, body: { decision: 'approve', reason: 'Approved for the mobile test run' } });
  const stats = async () => ok('GET', `/v1/events/${ev.id}/analytics`, { token });
  const waitVisits = async (n) => { let a; for (let i = 0; i < 40; i++) { a = await stats(); if (a.visits >= n) break; await page.waitForTimeout(250); } return a; };

  // The host's own visit is not counted.
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/v1/pages/views') && r.request().method() === 'POST'), go(`/events/${ev.id}`)]);
  assert.equal((await stats()).visits, 0);
  // Another member opens the page twice on the phone: one visit for the day.
  try {
    await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), fx.c.user.token);
    await Promise.all([page.waitForResponse(r => r.url().endsWith('/v1/pages/views') && r.request().method() === 'POST'), go(`/events/${ev.id}`)]);
    await Promise.all([page.waitForResponse(r => r.url().endsWith('/v1/pages/views') && r.request().method() === 'POST'), go(`/events/${ev.id}`)]);
    await ok('POST', `/v1/events/${ev.id}/register`, { token: fx.c.user.token, body: { quantity: 1, policyAccepted: true, idempotencyKey: `results-${fx.tag}` } });
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }
  const a = await waitVisits(1);
  assert.equal(a.visits, 1);
  assert.equal(a.visitsLast7Days, 1);
  assert.equal(a.registered, 1);
  assert.equal(a.registeredFromVisitsPct, 100);

  await go(`/business/host/${ev.id}`);
  const box = tid('event-results');
  await box.getByTestId('evr-visits').filter({ hasText: 'Page visits: 1' }).waitFor();
  assert.equal((await box.getByTestId('evr-registered').innerText()).trim(), `Seats registered: ${a.registered}`);
  assert.equal((await box.getByTestId('evr-checked-in').innerText()).trim(), `Checked in: ${a.checkedIn}`);
  assert.equal((await box.getByTestId('evr-attendance').innerText()).trim(), `Attendance: ${a.attendancePct == null ? 'Not yet' : a.attendancePct + '%'}`);
  const pc = (v) => (v == null ? 'Not yet' : `${v}%`);
  assert.equal(await box.getByTestId('event-results-detail').count(), 0, 'the detail is folded under More detail');
  await box.getByTestId('event-results-more').click();
  assert.equal((await box.getByTestId('event-results-detail').innerText()).trim(), `${a.visitsLast7Days} visits in the last 7 days · ${pc(a.registeredFromVisitsPct)} of visits registered · ${a.waitlisted} on the waitlist${a.pendingPayment ? ` · ${a.pendingPayment} waiting for payment` : ''} · ${a.canceled} canceled · ${a.followUpConsent} agreed to follow-up · ${a.fromPartners} through partner websites · ${a.guests} guests`);
  assert.equal((await box.getByTestId('event-results-defs').innerText()).trim(), `${a.definitions.visits} ${a.definitions.attendancePct} ${a.definitions.registeredFromVisitsPct}`);
  // Another business cannot read the results.
  assert.equal((await call('GET', `/v1/events/${ev.id}/analytics`, { token: fx.c.user.token })).status, 403);
  await ok('POST', `/v1/events/${ev.id}/cancel`, { token, body: { reason: 'Test finished', wholeSeries: false } });
});

test('Page preview on the phone: My Profile opens the business page in preview with draft sections in English and Spanish, the page shows its story sections, and visitors see only what is published', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const biz = fx.b.business.id; const slug = fx.b.business.slug;
  const before = (await ok('GET', `/v1/pages/${biz}/edit`, { token })).sections.filter(x => x.section_key === 'accomplishments');
  const en = `Finished ${fx.tag} roof projects across Dallas.`; const es = `Terminamos ${fx.tag} proyectos de techos en Dallas.`;
  try {
    await ok('PUT', `/v1/pages/${biz}/sections/accomplishments`, { token, body: { locale: 'en', body: en, visibility: 'public' } });
    await ok('PUT', `/v1/pages/${biz}/sections/accomplishments`, { token, body: { locale: 'es', body: es, visibility: 'public' } });
    const pe = await ok('GET', `/v1/pages/${biz}/preview?locale=en`, { token });
    assert.equal(pe.preview, true);
    await go('/business/profile');
    await tid('pf-preview').waitFor();
    await tid('pf-preview-en').click();
    await page.waitForURL(new RegExp(`/m/${slug}\\?preview=1$`));
    const banner = pe.page?.status === 'published' ? 'Preview of your page.' : 'Preview of your page. It is not published yet, so visitors cannot see it.';
    assert.equal((await tid('page-preview-banner').innerText()).trim(), banner);
    await tid('story-section').filter({ hasText: 'Accomplishments' }).getByTestId('story-section-body').filter({ hasText: en }).waitFor();
    const shown = pe.sections.filter(x => x.key !== 'story' && String(typeof x.body === 'string' ? x.body : x.body?.text ?? '').trim()).length;
    assert.equal(await tid('story-section').count(), shown);
    await go('/business/profile');
    await tid('pf-preview-es').click();
    await page.waitForURL(new RegExp(`/m/${slug}\\?preview=1&lang=es$`));
    await tid('story-section-body').filter({ hasText: es }).waitFor();
    // A visitor sees the section only when the page is published.
    await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), fx.c.user.token);
    try {
      await go(`/m/${slug}`);
      await tid('member').waitFor();
      const pub = await call('GET', `/v1/pages/by-slug/${slug}?locale=en`, {});
      if (pub.status === 200) await tid('story-section-body').filter({ hasText: en }).waitFor();
      else { assert.equal(pub.status, 404); await page.waitForTimeout(800); assert.equal(await tid('story-section').count(), 0); }
      assert.equal(await tid('page-preview-banner').count(), 0);
      // Preview mode is only for the business's own team: another member gets the public page.
      await go(`/m/${slug}?preview=1`);
      await tid('member').waitFor();
      await page.waitForTimeout(800);
      assert.equal(await tid('page-preview-banner').count(), 0);
    } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }
  } finally {
    for (const l of ['en', 'es']) { const o = before.find(x => x.locale === l);
      await call('PUT', `/v1/pages/${biz}/sections/accomplishments`, { token, body: { locale: l, body: o?.body ?? '', visibility: o?.visibility ?? 'public' } }); }
  }
});

test('Directory by industry on the phone: picking an industry lists its members with the most shares given this month first, in the order and with the counts the API reports', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const top = (await call('GET', '/v1/industries?locale=en', {})).json.industries.filter(x => !x.parentId);
  let pick = null, list = null;
  for (const i of top) {
    const r = (await call('GET', `/v1/businesses?limit=30&industryId=${i.id}&sort=shares`, { token })).json;
    if (r.businesses.length && (!pick || r.businesses.some(b => b.sharesGiven > 0))) { pick = i; list = r; if (r.businesses.some(b => b.sharesGiven > 0)) break; }
  }
  assert.ok(pick, 'some industry has members');
  assert.equal((await call('GET', '/v1/businesses?sort=shares', { token })).status, 400);
  await go('/discover');
  await tid('share-sort-hint').waitFor();
  assert.equal(await tid('share-sort-note').count(), 0);
  await Promise.all([page.waitForResponse(r => r.url().includes(`industryId=${pick.id}&sort=shares`)), tid(`dir-ind-${pick.id}`).click()]);
  await tid('share-sort-note').filter({ hasText: 'Members who gave the most shares this month come first in this industry.' }).waitFor();
  await page.waitForFunction(n => document.querySelectorAll('[data-testid="directory-row"]').length === n, list.businesses.length);
  const rows = await tid('directory-row').allInnerTexts();
  list.businesses.forEach((b, i) => {
    assert.ok(rows[i].startsWith(b.name), `row ${i} is ${b.name}`);
    if (b.sharesGiven > 0) assert.ok(rows[i].includes(b.sharesGiven === 1 ? '1 share given this month' : `${b.sharesGiven} shares given this month`), rows[i]);
    else assert.ok(!rows[i].includes('given this month'), rows[i]);
  });
  await tid('share-sort-scoreboard').click();
  await page.waitForURL(/\/scoreboard$/);
  await go('/discover');
  await tid('dir-ind-all').click();
  await tid('share-sort-hint').waitFor();
});

test('Featured by on the phone: a member page lists the people of other member businesses who posted about it, as the API reports, and each opens that business', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a.business;
  const r0 = await call('POST', '/v1/spotlight/shares', { token, body: { businessId: fx.b.business.id, featuredBusinessId: a.id, platform: 'facebook', url: `https://www.facebook.com/thenet-featured-${fx.tag}` } });
  assert.ok(r0.status < 300, JSON.stringify(r0.json));
  const fb = (await call('GET', `/v1/businesses/${a.id}/featured-by`, {})).json;
  assert.ok(fb.total >= 1);
  assert.equal(fb.people[0].business.slug, fx.b.business.slug, 'the newest share is listed first');
  await go(`/m/${a.slug}`);
  const box = tid('featured-by');
  await box.waitFor();
  await box.getByText(`Members who posted about ${(await call('GET', `/v1/businesses/by-slug/${a.slug}`, {})).json.business.name}.`).waitFor();
  const pills = await box.getByTestId('featured-by-pill').allInnerTexts();
  assert.deepEqual(pills.map(x => x.trim()), fb.people.map(x => `${x.firstName} · ${x.business.name}`));
  if (fb.total > fb.people.length) assert.equal((await box.getByTestId('featured-by-more').innerText()).trim(), `+ ${fb.total - fb.people.length} more`);
  else assert.equal(await box.getByTestId('featured-by-more').count(), 0);
  await box.getByTestId('featured-by-pill').first().click();
  await page.waitForURL(new RegExp(`/m/${fb.people[0].business.slug}$`));
});

test('Hosting an event on the phone: the six-step guide, a members event with a partner that shares by email, registration through the partner link with both follow-up choices, I am in with follow-up, door check-in by name and the follow-up list into the CRM, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const a = fx.a, c = fx.c;
  const swap = (tk) => page.evaluate(x => sessionStorage.setItem('thenet.session', x), tk);

  // The Host an event form opens with How hosting works: six steps in the website's words.
  await go('/business/hosting');
  await tid('host-open').click();
  await tid('how-hosting').waitFor();
  const how = await tid('how-hosting-step').allInnerTexts();
  assert.equal(how.length, 5);
  assert.deepEqual(how.map(x => x.split('. ')[1]), ['Post it', 'Partner with members', 'Invite members', 'Share it', 'People contact you']);
  assert.match(how[4], /THE NET does not sign anyone up for a member event/);
  await page.getByText('Step 1. Post your event').waitFor();

  const title = `Members door night ${fx.tag}`;
  const start = new Date(Date.now() + 8 * 864e5); const end = new Date(start.getTime() + 2 * 3600e3);
  const ev = await ok('POST', '/v1/events', { token, body: { organizerBusinessId: fx.b.business.id, kind: 'networking', title, description: 'Members meet and trade referrals.',
    startsAt: start.toISOString(), endsAt: end.toISOString(), timeZone: 'America/Chicago', venueName: 'Main Street Hall', address: '100 Main St, Dallas, TX', visibility: 'members',
    cancellationPolicy: 'Cancel any time before the event.' } });
  // Website RR-184: sign-up, tickets and check-in are for THE NET's own events, so the events office makes this one THE NET's.
  await asNet(ev.id);
  try {
    await go(`/business/host/${ev.id}`);
    await tid('step-publish-detail').filter({ hasText: 'Not published yet. Press Publish below when the details are right.' }).waitFor();
    await ok('POST', `/v1/events/${ev.id}/publish`, { token });
    await go(`/business/host/${ev.id}`);
    await tid('step-publish-detail').filter({ hasText: 'Live. Members can see it and register.' }).waitFor();
    assert.equal((await tid('step-invite-detail').innerText()).trim(), 'Send invites to fill the room.');
    assert.equal((await tid('step-partner-detail').innerText()).trim(), 'Optional. Invite a member business to share the event with its own customers.');
    assert.equal((await tid('step-checkin-detail').innerText()).trim(), 'On the day, open the door list and tap Check in as people arrive.');
    // Partners now work on a members event; the host's note says they share by email and social posts.
    await tid('website-partners').getByTestId('ep-direct').filter({ hasText: 'this event is for members, so it is not placed on public websites' }).waitFor();
    await ok('POST', `/v1/event-partners/events/${ev.id}`, { token, body: { businessId: c.business.id } });
    const pid = (await ok('GET', `/v1/event-partners/events/${ev.id}`, { token })).partners.find(x => x.business.id === c.business.id).id;
    await ok('POST', `/v1/events/${ev.id}/invites`, { token, body: { audience: 'selected', userIds: [c.user.id] } });

    let ref;
    await swap(c.user.token);
    try {
      await go('/business/on-my-site');
      const mine = tid('ep-mine').filter({ hasText: title });
      await mine.getByTestId('partner-explain').filter({ hasText: 'Accepting makes your business a partner on this event. You get your own links to share with your customers and followers. People who sign up' }).waitFor();
      assert.equal((await mine.getByTestId('ep-approve').innerText()).trim(), 'Accept and partner');
      await mine.getByTestId('ep-approve').click();
      await tid('ep-msg').filter({ hasText: 'Approved. Get your links below.' }).waitFor();
      assert.equal(await mine.getByTestId('ep-origins').count(), 0);
      assert.equal(await mine.getByTestId('ep-get-embed').count(), 0);
      await mine.getByTestId('ep-get-other').waitFor();
      await mine.getByTestId('ep-get-email').click();
      await mine.getByTestId('ep-link').first().waitFor();
      const emb = await call('POST', `/v1/event-partners/${pid}/links`, { token: c.user.token, body: { channel: 'embed' } });
      assert.equal(emb.status, 400);
      assert.match(JSON.stringify(emb.json), /members_event_channel/);
      ref = (await ok('GET', `/v1/event-partners/mine?businessId=${c.business.id}`, { token: c.user.token })).partners.find(x => x.id === pid).links.find(l => l.channel === 'email').token;
      // Gamma answers the invite with I'm in and a yes to the host following up.
      await go('/events?tab=invites');
      const row = tid('invite-row').filter({ hasText: title });
      await row.getByTestId('invite-followup').click();
      await row.getByTestId('invite-going').click();
      await tid('invite-row').filter({ hasText: title }).getByTestId('invite-answer').filter({ hasText: 'Going' }).waitFor();
    } finally { await swap(token); }

    // Alpha registers through Gamma's link and lets both the host and Gamma follow up.
    const via = await ok('GET', `/v1/event-partners/link/${ref}/partner?eventId=${ev.id}`, {});
    await swap(a.user.token);
    try {
      await go(`/events/${ev.id}?ref=${ref}`);
      await tid('shared-by').filter({ hasText: `Shared with you by ${via.partner.name}, a partner business on this event.` }).waitFor();
      await tid('rsvp').waitFor(); if (await tid('policy-accept').count()) await tid('policy-accept').click();
      await tid('followup-consent').click();
      await tid('partner-followup-consent').click();
      await page.getByText(`${via.partner.name} may also follow up with me. ${via.consentText}`).waitFor();
      await tid('rsvp').click();
      await tid('rsvp-status').waitFor();
    } finally { await swap(token); }

    let att = (await ok('GET', `/v1/events/${ev.id}/attendees`, { token })).attendees;
    assert.equal(att.filter(x => x.status === 'confirmed').length, 2);
    assert.ok(att.every(x => x.status !== 'confirmed' || x.followupConsent), 'both said yes to follow-up');
    const OWNER = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
    const lead = execFileSync('psql', [OWNER, '-qtAX', '-c', `select count(*) from crm_contacts where business_id = '${c.business.id}' and linked_user_id = '${a.user.id}'`], { encoding: 'utf8' }).trim();
    assert.equal(lead, '1', "Alpha is a lead in Gamma's CRM");

    // The host checks Alpha in by name at the door; the follow-up list opens the CRM record.
    await go(`/business/host/${ev.id}`);
    assert.equal(await tid('door-row').count(), 2);
    const target = att.find(x => x.status === 'confirmed');
    const doorRow = tid('door-row').filter({ hasText: target.name });
    await Promise.all([page.waitForResponse(r => r.url().includes(`/attendees/${target.id}/check-in`)), doorRow.getByTestId('door-check-in').click()]);
    await doorRow.getByTestId('door-checked').waitFor();
    att = (await ok('GET', `/v1/events/${ev.id}/attendees`, { token })).attendees;
    const t2 = att.find(x => x.id === target.id);
    assert.ok(t2.checkedInAt);
    assert.equal((await ok('POST', `/v1/events/${ev.id}/attendees/${target.id}/check-in`, { token })).alreadyCheckedIn, true);
    assert.equal((await call('POST', `/v1/events/${ev.id}/attendees/${target.id}/check-in`, { token: c.user.token })).status, 403);
    assert.equal((await tid('step-checkin-detail').innerText()).trim(), 'On the day, open the door list and tap Check in as people arrive.');
    await tid('follow-up-note').filter({ hasText: '1 came. 1 agreed to follow-up; only they are in your CRM.' }).waitFor();
    assert.ok(t2.crmContactId);
    await tid('follow-up-row').filter({ hasText: target.name }).getByTestId('follow-up-open').click();
    await page.waitForURL(new RegExp(`/business/contact/${t2.crmContactId}$`));
    await tid('contact').waitFor();
  } finally { await call('POST', `/v1/events/${ev.id}/cancel`, { token, body: { reason: 'Test finished', wholeSeries: false } }); }
});

test('Social handles on the phone: My Profile saves the four handles, the member page shows Tag us with a link to each account, and the Share Kit shows the tag line on items about another member and puts it in the copied caption, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const b = fx.b.business; const a = fx.a.business;
  const h = `beta${fx.tag}`;

  // Beta types its handles on My Profile; the @ and a pasted profile address are taken off by the API.
  await go('/business/profile');
  await tid('pf-handles').waitFor();
  await tid('pf-handles').getByText('Your account names, so other members tag the right account when they share about you.', { exact: false }).waitFor();
  await tid('pf-handle-instagram').fill(`@${h}`);
  await tid('pf-handle-facebook').fill(`https://www.facebook.com/${h}`);
  await tid('pf-handle-linkedin').fill(`company/${h}`);
  await tid('pf-handle-tiktok').fill('');
  await tid('pf-handles-save').click();
  await tid('pf-msg').filter({ hasText: 'Saved.' }).waitFor();
  let pub = (await ok('GET', `/v1/businesses/by-slug/${b.slug}`, {})).business;
  assert.deepEqual(pub.socialHandles, { instagram: h, facebook: h, linkedin: `company/${h}` });
  await page.reload(); await page.waitForLoadState('networkidle');
  assert.equal(await tid('pf-handle-instagram').inputValue(), h);
  assert.equal(await tid('pf-handle-tiktok').inputValue(), '');

  // The member page shows Tag us in platform order, each one a link to that account.
  await go(`/m/${b.slug}`);
  const tags = tid('social-handles');
  await tags.waitFor();
  assert.equal((await tags.innerText()).trim(), `Tag us: Instagram @${h} · Facebook @${h} · LinkedIn ${h}`);
  assert.equal(await tid('social-handle-tiktok').count(), 0);

  // Alpha's handles show as a tag line on Alpha's item in Beta's Share Kit, and Copy caption puts them after a blank line.
  await ok('PUT', `/v1/businesses/${a.id}/social-handles`, { token: fx.a.user.token, body: { instagram: `alpha${fx.tag}`, tiktok: `alpha${fx.tag}` } });
  const item = await ok('POST', '/v1/spotlight/library', { token: fx.a.user.token, body: { businessId: a.id, kind: 'photo', title: `Grand reopening ${fx.tag}`, url: 'https://thenetdfw.com/photos/reopening.jpg', caption: 'We reopened on Main Street.' } });
  await ok('POST', '/v1/spotlight/library', { token, body: { businessId: b.id, kind: 'graphic', title: `Our team ${fx.tag}`, url: 'https://thenetdfw.com/graphics/team.png' } });
  await go('/business/share-kit');
  const card = tid('sk-item').filter({ hasText: `Grand reopening ${fx.tag}` });
  await card.waitFor();
  const kit = (await ok('GET', `/v1/share-kit/items?businessId=${b.id}`, { token })).items.find(x => x.id === item.id);
  assert.deepEqual(kit.business.socialHandles, { instagram: `alpha${fx.tag}`, tiktok: `alpha${fx.tag}` });
  assert.equal((await card.getByTestId('sk-tag-handles').innerText()).trim(), `Tag ${kit.business.name}: Instagram @alpha${fx.tag} · TikTok @alpha${fx.tag}. Copy caption includes these tags.`);
  assert.equal(await tid('sk-item').filter({ hasText: `Our team ${fx.tag}` }).getByTestId('sk-tag-handles').count(), 0, 'no tag line on your own item');
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  await card.getByTestId('sk-copy-caption').click();
  await card.getByTestId('sk-msg').filter({ hasText: 'Caption copied with your link.' }).waitFor();
  const link = (await ok('GET', `/v1/share-kit/items?businessId=${b.id}`, { token })).items.find(x => x.id === item.id).trackedLink;
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `We reopened on Main Street.\n\nInstagram @alpha${fx.tag} · TikTok @alpha${fx.tag} ${link}`);

  // Saving with every box empty clears the handles, and the member page then has no Tag us line.
  await ok('PUT', `/v1/businesses/${a.id}/social-handles`, { token: fx.a.user.token, body: {} });
  pub = (await ok('PUT', `/v1/businesses/${b.id}/social-handles`, { token, body: {} }));
  assert.deepEqual(pub.socialHandles, {});
  await go(`/m/${b.slug}`);
  await tid('member').waitFor();
  assert.equal(await tid('social-handles').count(), 0, 'cleared handles leave no Tag us line');
});

test('Event details on the phone: the status box, invites closed until published, Edit details with the public-guests rule and end after start, a members event moved to the public site waits for approval and back to members goes live, and registration asks for the cancellation policy, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const swap = (tk) => page.evaluate(x => sessionStorage.setItem('thenet.session', x), tk);
  const policy = `Cancel by noon the day before ${fx.tag}.`;
  const start = new Date(Date.now() + 9 * 864e5); start.setUTCMinutes(0, 0, 0);
  const ev = await ok('POST', '/v1/events', { token, body: { organizerBusinessId: fx.b.business.id, kind: 'networking', title: `Edit night ${fx.tag}`, startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 2 * 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Beta Hall', address: '2 Elm St, Dallas, TX', cancellationPolicy: policy } });
  // Website RR-184: sign-up, tickets and check-in are for THE NET's own events, so the events office makes this one THE NET's.
  await asNet(ev.id);
  try {
    // The API refuses public guests on a members-only listing and an end before the start.
    let r = await call('PATCH', `/v1/events/${ev.id}`, { token, body: { guestEligibility: 'public' } });
    assert.deepEqual([r.status, r.json.error ?? r.json.code], [400, 'public_guests_need_public_site']);
    r = await call('PATCH', `/v1/events/${ev.id}`, { token, body: { endsAt: new Date(start.getTime() - 3600e3).toISOString() } });
    assert.deepEqual([r.status, r.json.error ?? r.json.code], [400, 'end_before_start']);

    await ok('POST', `/v1/events/${ev.id}/publish`, { token, body: {} });
    await go(`/business/host/${ev.id}`);
    await tid('event-status').filter({ hasText: 'Live. Members can see it and register. Next, send invites.' }).waitFor();
    await tid('host-invites').waitFor();

    // Edit details: the note says a move to the public site needs approval; the public-guests rule is checked before saving.
    await tid('edit-open').click();
    assert.equal((await tid('edit-note').innerText()).trim(), 'Changes to the date, time or place are sent to everyone registered. Changing Who can see it to The public site sends the event to THE NET for approval; it stays off the public site until approved.');
    await tid('who-help').filter({ hasText: 'To let anyone come, choose The public site.' }).waitFor();
    assert.equal(await tid('edit-start-date').inputValue(), new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(start));
    await tid('edit-guests-public').click();
    await tid('edit-save').click();
    await tid('host-msg').filter({ hasText: 'Choose The public site so non-members can find the event.' }).waitFor();
    await tid('edit-end').fill('00:00');
    await tid('edit-end-date').fill(await tid('edit-start-date').inputValue());
    await tid('edit-save').click();
    await tid('host-msg').filter({ hasText: 'The end time must be after the start time.' }).waitFor();
    assert.equal((await ok('GET', `/v1/events/${ev.id}`, { token })).event.guestEligibility, 'members_and_guests', 'nothing was saved');

    // Moving the live members event to the public site with guests welcome sends it back for approval.
    await tid('edit-close').click();
    await tid('edit-open').click();
    await tid('edit-title').fill(`Edit night open house ${fx.tag}`);
    await tid('edit-venue').fill('Beta Hall, upstairs');
    await tid('edit-guests-public').click();
    await tid('edit-vis-public').click();
    await tid('edit-save').click();
    await tid('host-msg').filter({ hasText: 'Changes saved. Anyone registered is told about a new date, time or place. Sent to THE NET for approval. You will get a notification when it is approved.' }).waitFor();
    let e = (await ok('GET', `/v1/events/${ev.id}`, { token })).event;
    assert.deepEqual([e.status, e.visibility, e.guestEligibility, e.title, e.venueName], ['pending_approval', 'public', 'public', `Edit night open house ${fx.tag}`, 'Beta Hall, upstairs']);
    assert.equal(new Date(e.startsAt).toISOString(), start.toISOString(), 'the start is unchanged');
    await tid('event-status').filter({ hasText: 'Waiting for approval. THE NET reviews public events before they go live.' }).waitFor();
    await tid('invite-closed').filter({ hasText: 'Invites open once the event is published.' }).waitFor();
    assert.equal(await tid('host-invites').count(), 0);

    // Back to members: the event goes live again at once.
    await tid('edit-open').click();
    await tid('edit-guests-members_and_guests').click();
    await tid('edit-vis-members').click();
    await tid('edit-save').click();
    await tid('host-msg').filter({ hasText: 'Changes saved.' }).waitFor();
    e = (await ok('GET', `/v1/events/${ev.id}`, { token })).event;
    assert.deepEqual([e.status, e.visibility], ['published', 'members']);
    await tid('event-status').filter({ hasText: 'Live.' }).waitFor();

    // Alpha registers: the cancellation policy sits above Register, which stays off until the box is ticked.
    await swap(fx.a.user.token);
    try {
      await go(`/events/${ev.id}`);
      await tid('rsvp').waitFor();
      assert.equal((await tid('cancel-policy').innerText()).trim(), `Cancellation policy: ${policy}`);
      await page.getByText('I have read the cancellation policy').waitFor();
      assert.equal(await tid('rsvp').isDisabled(), true);
      await tid('policy-accept').click();
      await tid('rsvp').click();
      await tid('rsvp-result').filter({ hasText: 'You are registered. On the day, give your name at the door and the host checks you in.' }).waitFor();
      await tid('rsvp-status').filter({ hasText: 'You are registered. On the day, give your name at the door and the host checks you in.' }).waitFor();
      assert.equal((await ok('GET', `/v1/events/${ev.id}`, { token: fx.a.user.token })).myRegistration.status, 'confirmed');
    } finally { await swap(token); }
  } finally { await call('POST', `/v1/events/${ev.id}/cancel`, { token, body: { reason: 'End of the phone edit test.' } }); }
});

test('Door ticket and after the event on the phone: My ticket shows the QR and number the API gives and turns to Checked in after the scan, and once the event has ended the host thanks the guests who came, sends the survey once, and sees the answer the guest gave, matching the API', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const swap = (tk) => page.evaluate(x => sessionStorage.setItem('thenet.session', x), tk);
  const OWNER = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const at = fx.a.user.token;
  const title = `Door and after ${fx.tag}`;
  const start = new Date(Date.now() + 5 * 864e5);
  const ev = await ok('POST', '/v1/events', { token, body: { organizerBusinessId: fx.b.business.id, kind: 'networking', title, startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 2 * 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Beta Hall', address: '2 Elm St, Dallas, TX' } });
  // Website RR-184: sign-up, tickets and check-in are for THE NET's own events, so the events office makes this one THE NET's.
  await asNet(ev.id);
  await ok('POST', `/v1/events/${ev.id}/publish`, { token, body: {} });

  // Alpha registers on the phone and sees My ticket, the same number and code every time.
  await swap(at);
  try {
    await go(`/events/${ev.id}`);
    await tid('rsvp').click();
    const tk = tid('my-ticket');
    await tk.getByTestId('ticket-show').filter({ hasText: 'Show this at the door. The host scans it to check you in.' }).waitFor();
    const mine = await ok('GET', `/v1/events/${ev.id}/my-ticket`, { token: at });
    assert.equal(mine.status, 'confirmed');
    assert.equal((await tk.getByTestId('ticket-number').innerText()).trim(), mine.ticket.number);
    assert.equal((await ok('GET', `/v1/events/${ev.id}/my-ticket`, { token: at })).ticket.code, mine.ticket.code, 'the code is the same every time');
    assert.ok(await tk.getByTestId('ticket-qr').locator('svg').count() > 0, 'the QR picture shows');
    await tk.getByText('Ticket number. If the scan does not work, give your name at the door.').waitFor();
    assert.equal(await tid('event-survey').count(), 0, 'no survey before check-in');

    // The host scans the code at the door; the ticket then says Checked in.
    await ok('POST', `/v1/events/${ev.id}/check-in`, { token, body: { code: mine.ticket.code } });
    await page.reload(); await page.waitForLoadState('networkidle');
    await tid('ticket-checked-in').filter({ hasText: 'Checked in. Enjoy the event.' }).waitFor();
  } finally { await swap(token); }

  // Before the event ends there is no After the event panel; once it has ended, the three steps show.
  await go(`/business/host/${ev.id}`);
  await tid('door-list').waitFor();
  assert.equal(await tid('after-event').count(), 0);
  assert.equal((await ok('GET', `/v1/events/${ev.id}/after`, { token })).ended, false);
  execFileSync('psql', [OWNER, '-qtAX', '-c', `update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id = '${ev.id}'`]);
  await page.reload(); await page.waitForLoadState('networkidle');
  const box = tid('after-event');
  await box.waitFor();
  assert.equal((await box.getByTestId('after-intro').innerText()).trim(), '1 came. 1 Thank your guests. 2 Send the two-question survey. 3 Follow up with the guests who agreed.');
  assert.equal(await box.getByTestId('after-thanks-note').inputValue(), 'Thank you for coming. It was good to see you, and I hope you met someone worth knowing. See you at the next one.');
  await box.getByTestId('after-thanks-note').fill(`Thanks for coming to ${title}.`);
  await box.getByTestId('after-thanks-send').click();
  await box.getByTestId('after-msg').filter({ hasText: 'Thank-you note sent to 1 guests who came.' }).waitFor();
  await box.getByTestId('after-thanks-text').filter({ hasText: `Thanks for coming to ${title}.` }).waitFor();
  let after = await ok('GET', `/v1/events/${ev.id}/after`, { token });
  assert.deepEqual([after.thanks.count, after.thanks.message], [1, `Thanks for coming to ${title}.`]);
  await box.getByTestId('after-survey-send').click();
  await box.getByTestId('after-msg').filter({ hasText: 'Survey sent to 1 guests who came. Answers show here as they come in.' }).waitFor();
  await box.getByTestId('survey-results').filter({ hasText: '0 answered · 0 would come again · 0 would not' }).waitFor();
  const notes = (await ok('GET', '/v1/notifications?limit=100', { token: at })).notifications.filter(n => n.event === 'event.followup');
  assert.ok(notes.some(n => n.title === `Thank you for coming to ${title}`));
  assert.ok(notes.some(n => n.title === `Two quick questions about ${title}`));

  // Alpha answers the survey once on the phone.
  await swap(at);
  try {
    await go(`/events/${ev.id}`);
    const sv = tid('event-survey');
    await sv.waitFor();
    await sv.getByText('How useful was this event for your business?').waitFor();
    assert.equal(await tid('survey-send').isDisabled(), true, 'the two questions must be answered');
    await tid('survey-useful-4').click();
    await tid('survey-again-Yes').click();
    await tid('survey-comment').fill(`More time to talk ${fx.tag}`);
    await tid('survey-send').click();
    await tid('survey-answered').filter({ hasText: 'Thank you. Your answers went to the host.' }).waitFor();
    await page.reload(); await page.waitForLoadState('networkidle');
    await tid('survey-answered').filter({ hasText: "You answered the host's survey. Thank you." }).waitFor();
    const again = await call('POST', `/v1/events/${ev.id}/survey/responses`, { token: at, body: { answers: { useful: 1, again: 'No' } } });
    assert.equal(again.status, 409);
  } finally { await swap(token); }

  await go(`/business/host/${ev.id}`);
  after = await ok('GET', `/v1/events/${ev.id}/after`, { token });
  assert.deepEqual([after.results.responses, after.results.averageRating, after.results.wouldComeAgain, after.results.wouldNotComeAgain], [1, 4, 1, 0]);
  await tid('survey-results').filter({ hasText: '1 answered · average 4 of 5 · 1 would come again · 0 would not' }).waitFor();
  await tid('survey-comment').filter({ hasText: `More time to talk ${fx.tag}` }).waitFor();
  assert.equal(await tid('after-thanks-send').count(), 0, 'the thank-you goes once');
  assert.equal(await tid('after-survey-send').count(), 0, 'the survey goes once');
});

test('Purpose lines on the phone: each member screen the website explains (RR-166) shows the same purpose line and numbered steps, the Content Library folds the takedown rule under More detail, and the Share Kit links to the Share Scoreboard', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const screens = [
    ['/business/card', 'A card people open from your QR code. You choose which details everyone, members, or only businesses you exchanged contacts with can see.', ['Choose what each kind of viewer sees.', 'Download or show your QR code.', 'When someone scans it, they get your card and can swap contacts with you.']],
    ['/feed', 'Share news, offers and wins with the whole network. Members can like, comment and repost.', ['Write a post or choose a type such as Promotion or Success story.', 'Choose who sees it.', 'Post now or schedule it.']],
    ['/business/grants', 'Your private grant workspace. Each opportunity gets its own folder with the notice, evidence, budget and every section of the application.', ['Find a grant.', 'Check eligibility.', 'Build the application section by section.', 'Submit through the funder.']],
    ['/business/interviews', null, ['Request an interview.', 'The office schedules it.', 'You approve the finished feature before it is published.']],
    ['/business/introductions', null, ['Pick a suggested member or search for one.', 'Say why you want to meet.', 'The person introducing you passes it on; you get a notification when the other side accepts.']],
    ['/business/networking', null, ['Check This week for the members suggested for you.', 'Use Find business relationships to look for customers, suppliers, subcontractors and partners.', 'Ask for an introduction or send a message.', 'Your numbers update as you meet and refer.']],
    ['/business/numbers', 'Revenue members report generating from relationships with members they met in THE NET, added up as reported.', ['When a deal comes from a member you met here, press Add revenue under Report revenue.', 'Enter the amount and the member.', 'It adds to your total and to the network total on the home page.']],
    ['/business/profile', null, ['Fill in your business details.', 'Add a logo or photo.', 'Press Preview my page to see it as visitors do.']],
    ['/business/referrals', "Send business to another member, and see business sent to you. Contact details reach the receiver only after acceptance and only with the prospect's permission.", []],
    ['/business/rooms', null, ["Join your industry room or your city's local room, or start a project room.", 'Invite the members you are working with.', 'Share posts, tasks and documents inside the room.']],
    ['/business/store', 'Products and services shown on your member page. THE NET does not take payments for members or send buyers to outside websites, so buyers request a quote, a booking or information right here.', ['Add a product or service.', 'Choose whether buyers ask for a quote, book a time or contact you.', 'Requests arrive in Inquiries and Bookings.']],
    ['/business/workflows', null, ['Pick a ready-made flow or start blank.', 'Choose what starts it, such as a new contact.', 'Choose what happens, such as a task or a drafted email.', 'Turn it on.']],
    ['/business/weekly', "Each week the office features up to five member businesses on everyone's Home page, with a ready post members can share. Ask for a week here. Only your business and the office see your requests.", []],
    ['/business/whiteboard', 'Plan together on a shared board. Business boards are private to your team; room boards are shared with the members of that collaboration room. Room boards are also inside each room.', []],
  ];
  for (const [route, purpose, steps] of screens) {
    await go(route);
    if (purpose) assert.equal((await tid('page-purpose').first().innerText()).trim(), purpose, route);
    else assert.equal(await tid('page-purpose').count(), 0, route);
    if (steps.length) await tid('how-steps').first().waitFor();
    assert.deepEqual((await tid('how-step').allInnerTexts()).map(x => x.trim()), steps.map((x, i) => `${i + 1}. ${x}`), route);
  }
  // Pages whose purpose line changed in their own words.
  await go('/business/profile');
  await page.getByText('This is what members and visitors see about your business. Saving updates your public member page at once.').waitFor();
  await tid('pf-preview-top').click();
  await page.waitForURL(new RegExp(`/m/${fx.b.business.slug}\\?preview=1`));
  await go('/business/workflows');
  await page.getByText('Set THE NET to do routine follow-up for you. Email and texts go only to contacts who gave permission.').waitFor();
  await go('/business/library');
  await page.getByText('Photos, clips and stories about your business. Approve anything the network team adds before it is used.').waitFor();
  assert.equal(await tid('library-more-text').count(), 0);
  await tid('library-more').click();
  assert.equal((await tid('library-more-text').innerText()).trim(), 'Clips go into the Event Gallery as soon as they are posted. Administrators can take a clip down or stop a business from posting clips, and the reason is shown here.');
  await go('/business/bring-three');
  assert.equal((await tid('bring-three-what').innerText()).trim(), 'Invite three businesses you know to join THE NET. You get credit when they are approved.');
  await go('/business/share-kit');
  assert.equal((await tid('share-scoreboard-link').innerText()).trim(), 'Shares you make here count on the Share Scoreboard.');
  await tid('share-scoreboard-link').getByText('Share Scoreboard').click();
  await page.waitForURL(/\/scoreboard$/);
  // The storefront empty state, when this business has no listings.
  for (const who of [fx.b, fx.c]) {
    const tk = who === fx.b ? token : fx.c.user.token;
    const rows = (await call('GET', `/v1/listings?manage=true&businessId=${who.business.id}&limit=1&offset=0`, { token: tk })).json;
    if (!Array.isArray(rows?.listings) || rows.listings.length) continue;
    await page.evaluate(x => sessionStorage.setItem('thenet.session', x), tk);
    try {
      await go('/business/store');
      await page.getByText('No listings yet. Add your first product or service so members can find and book it.').waitFor();
    } finally { await page.evaluate(x => sessionStorage.setItem('thenet.session', x), token); }
    break;
  }
});

test('Business tab menu on the phone: the website member menu groups in the same order with the same headings, each entry with the website description, and the Business Exchange tabs each carry their one-line purpose', async () => {
  await go('/business');
  await tid('business').waitFor();
  const groups = ['start', 'page', 'members', 'events', 'run', 'funding', 'assoc', 'account'];
  const heads = ['Start here', 'My page', 'Members', 'Events and learning', 'Run my business', 'Funding and contracts', 'Association', 'My account'];
  const found = await page.locator('[data-testid^="menu-group-"]').evaluateAll(els => els.map(e => e.getAttribute('data-testid').replace('menu-group-', '')));
  assert.deepEqual(found, groups);
  assert.deepEqual(await page.locator('[data-testid^="menu-group-"]').evaluateAll(els => els.map(e => e.firstElementChild.textContent.trim())), heads);
  const hint = async (key, name, text) => {
    const item = tid(`menu-${key}`);
    assert.equal((await item.innerText()).split('\n').map(x => x.trim()).filter(x => x && x !== '›').join(' | '), `${name} | ${text}`, key);
  };
  await hint('profile', 'My Profile', 'What members and visitors see about your business');
  await hint('store', 'Storefront', 'Products and services shown on your page');
  await hint('members', 'Members and Map', 'Find any member by business, industry or city');
  await hint('network', 'Business Exchange', 'Quotes, jobs, one-to-ones and trades');
  await hint('rooms', 'Collaboration Rooms', 'Work together in industry and project rooms');
  await hint('whiteboard', 'Whiteboard', 'Plan on a shared board; room boards are inside each room');
  await hint('revenue', 'Member-to-Member Revenue', 'Revenue from members you met here');
  await hint('grants', 'Grant agent', 'Find and prepare grant applications');
  await hint('settings', 'Settings', 'Membership, notifications and account');
  assert.equal(await tid('menu-group-members').getByTestId('menu-share-kit').count(), 1, 'Share Kit sits under Members');
  assert.equal(await tid('menu-group-funding').getByTestId('menu-bids').count(), 1, 'Government bids sit under Funding and contracts');

  // Business Exchange: each tab's one-line purpose in the website's words.
  await tid('menu-network').click();
  await tid('network').waitFor();
  const lines = { meetings: 'Book a one-to-one with another member to learn what each of you does.', quotes: 'Ask several members to price a job and compare.', jobs: 'Post work you need done or find work members need done.',
    discussions: 'Ask questions and talk shop with other members.', resources: 'Templates, guides and links members share.', wanted: 'Say what your business is looking for so members can offer it.', barter: 'Trade goods or services with another member instead of paying.' };
  for (const [tab, line] of Object.entries(lines)) {
    await go(`/business/network?tab=${tab}`);
    assert.equal((await tid('tab-line').innerText()).trim(), line, tab);
  }
});

test('Member Database and shared Members line on the phone: members to support this month with View page and share and Message, the shared line on the five Members screens, the CRM private list line on each tab, and how points work in the Classroom (website RR-168)', async () => {
  const line = 'Members finds anyone. Introductions asks for a warm connection. Referrals sends business. Networking shows your results and who to meet this week. Business Exchange is for quotes, jobs and trades.';
  await go('/business');
  await tid('business').waitFor();
  const item = tid('menu-database');
  assert.equal((await item.innerText()).split('\n').map(x => x.trim()).filter(x => x && x !== '›').join(' | '), 'Member Database | Members to support this month');
  const tk = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  await item.click();
  await tid('database').waitFor();
  assert.equal((await tid('page-purpose').innerText()).trim(), 'Find members to support this month and feature them in your posts.');
  assert.equal((await tid('members-line').innerText()).trim(), line);
  assert.equal((await tid('your-three').innerText()).trim(), 'Your three this month: pick three members, open their page and share it or mention them in a post. Shares you record count on the Share Scoreboard.');
  const api = (await call('GET', `/v1/businesses?limit=50&q=${encodeURIComponent(fx.a.name)}`, { token: tk })).json.businesses;
  await tid('db-q').fill(fx.a.name);
  await tid('db-search').click();
  await page.waitForFunction(n => document.querySelectorAll('[data-testid="db-card"]').length === n, api.length);
  const card = tid('db-card').filter({ hasText: fx.a.name }).first();
  await card.getByTestId('db-message').click();
  await page.waitForURL(/\/conversation\//);
  await go('/business/database');
  await tid('db-q').fill(fx.a.name);
  await tid('db-search').click();
  await tid('db-card').filter({ hasText: fx.a.name }).first().getByTestId('db-view').click();
  await page.waitForURL(new RegExp(`/m/${fx.a.business.slug}`));

  for (const path of ['/business/members', '/business/networking', '/business/introductions', '/business/referrals', '/business/network']) {
    await go(path);
    assert.equal((await tid('members-line').innerText()).trim(), line, path);
  }

  const name = fx.b.name;
  const crm = { contacts: 'Contacts, deals and follow-ups.', deals: 'Deals by stage: add one, move it along, and see open value.', tickets: 'Customer support tickets on your contacts.', appointments: 'Appointments with your contacts, in Central time.',
    reports: 'Lead conversion, follow-up activity, deal value estimates and customer retention.', marketing: 'What each campaign brought in, what it cost, and your monthly plan.', social: 'Campaign links, social leads and results.',
    texas: 'Load a Texas business list, choose businesses by county, city, ZIP, industry or region, then add them to Prospecting or download them.', forms: 'Build a form, share its link, and every submission becomes a contact.' };
  for (const [tab, sub] of Object.entries(crm)) {
    await go(`/business/crm?tab=${tab}`);
    assert.equal((await tid('crm-line').innerText()).trim(), `Your private customer list for ${name}. ${sub}`, tab);
  }
  await go('/business/crm?tab=referral');
  assert.equal((await tid('crm-line').innerText()).trim(), 'Office view in the CRM: the new members each member brought in, and how the referral leader highlighted at events is chosen.');

  const lv = (await call('GET', '/v1/classroom/levels', { token: tk })).json.levels.filter(l => l.level > 1).map(l => `level ${l.level} at ${l.minPoints}`).join(', ');
  await go('/business/classroom');
  const pts = (await tid('points-line').innerText()).split('\n').map(x => x.trim()).filter(Boolean);
  assert.equal(pts[0], `How points work. You earn points only from real activity, such as finishing a lesson or coming to an event, with a daily limit for each kind.${lv ? ` Levels open as points add up: ${lv}.` : ''}`);
  assert.equal(pts[1], 'See every rule');
  await tid('points-rules').click();
  await tid('levels').waitFor();
  assert.equal(await tid('points-line').count(), 0);
});

test('Invites, agents and room boards on the phone: Members I choose adds members as removable chips and invites only them, each assistant says what to ask it, and a room lists its own whiteboards (website RR-169)', async () => {
  const tk = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const start = new Date(Date.now() + 9 * 864e5); const end = new Date(start.getTime() + 2 * 3600e3);
  const ev = (await ok('POST', '/v1/events', { token: tk, body: { organizerBusinessId: fx.b.business.id, kind: 'networking', title: `Chosen guests ${fx.tag}`, description: 'A small table for chosen members.',
    startsAt: start.toISOString(), endsAt: end.toISOString(), timeZone: 'America/Chicago', venueName: 'Beta Bakery', address: '200 Elm St, Dallas, TX', visibility: 'members', guestEligibility: 'members_only' } })).id;
  await ok('POST', `/v1/events/${ev}/publish`, { token: tk });
  await go(`/business/host/${ev}`);
  await tid('host-invites').waitFor();
  await tid('aud-selected').click();
  await tid('member-chips').waitFor();
  assert.equal((await tid('member-chips').innerText()).includes('Type a name or business and press Add.'), true);
  assert.equal(await tid('invite-send').isDisabled(), true, 'nothing to send before a member is chosen');
  await tid('invite-find').fill(fx.a.name);
  await tid('chip-match').first().waitFor();
  const label = (await tid('chip-match').first().innerText()).trim();
  assert.ok(label.endsWith(`, ${fx.a.name}`), label);
  await tid('invite-add').click();
  await tid('chosen-chip').filter({ hasText: label }).waitFor();
  assert.equal(await tid('chip-match').count(), 0);
  await tid('chosen-chip').first().click();
  assert.equal(await tid('chosen-chip').count(), 0, 'pressing a chosen chip removes it');
  await tid('invite-find').fill(fx.a.name);
  await tid('chip-match').first().click();
  assert.equal(await tid('chosen-chip').count(), 1);
  await tid('invite-send').click();
  const sentMsg = (await tid('host-msg').filter({ hasText: 'Invites sent:' }).innerText()).trim();
  const sum = (await call('GET', `/v1/events/${ev}/invites/summary`, { token: tk })).json;
  assert.equal(sum.invited, 1, 'only the chosen member is invited');
  assert.equal(sentMsg, 'Invites sent: 1. Already invited or opted out: 0.');

  const agents = (await call('GET', '/v1/agents', { token: tk })).json.agents;
  const known = ['exec', 'membership', 'match', 'marketing', 'social', 'events', 'funding', 'contracts', 'sponsor', 'coach', 'retention', 'validator', 'attrib', 'revver', 'refintel', 'growth', 'econ', 'finint', 'eirpt', 'eisv',
    'grantresearch', 'granteligibility', 'grantprep', 'grantbudget', 'grantnarrative', 'grantdocs', 'grantdeadlines', 'grantcompliance', 'grantqa', 'legalinfo'];
  await go('/business/agents');
  await tid('agent-row').first().waitFor();
  assert.equal(await tid('agent-ask').count(), agents.filter(a => known.includes(a.key)).length);
  const mk = agents.findIndex(a => a.key === 'marketing');
  if (mk >= 0) assert.equal((await tid('agent-row').nth(mk).getByTestId('agent-ask').innerText()).trim(), 'Ask it for a marketing plan for your next offer.');

  const room = (await ok('POST', '/v1/spotlight/rooms', { token: tk, body: { name: `Board room ${fx.tag}`.slice(0, 120), kind: 'project', openToJoin: false, businessId: fx.b.business.id } })).id;
  await go(`/business/room/${room}`);
  await tid('room-boards').waitFor();
  await tid('room-boards-none').filter({ hasText: 'No board for this room yet.' }).waitFor();
  assert.equal((await tid('room-boards-start').innerText()).trim(), 'Start a board for this room from the Whiteboard page; boards for your own business stay there.');
  const board = (await ok('POST', '/v1/ecosystem/whiteboards', { token: tk, body: { roomId: room, title: `Room plan ${fx.tag}` } })).id;
  await go(`/business/room/${room}`);
  await tid('room-board').filter({ hasText: `Room plan ${fx.tag}` }).click();
  await page.waitForURL(new RegExp(`/business/whiteboard\\?id=${board}`));
});

test('Status meanings on the phone: membership, application, hosted event, payment and sponsorship statuses each carry the website one-line meaning (website RR-170)', async () => {
  const tk = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const M = { membership: { approved_unpaid: 'Approved. The first dues are not paid yet.', active: 'Member in good standing.', past_due: 'Dues are late. Access continues for now.', grace: 'Past the paid-through date, inside the grace days.', suspended: 'Access is paused by the network office.', canceled: 'The membership was ended.', expired: 'The paid-through date and grace days have passed.' },
    application: { submitted: 'Waiting for the membership office.', under_review: 'The membership office is reviewing it.', approved: 'Accepted into THE NET.', rejected: 'Not accepted.', withdrawn: 'Withdrawn by the applicant.' },
    event: { draft: 'Only the host can see it.', pending_approval: 'Waiting for THE NET to approve it.', published: 'Live. Members can register.', suspended: 'Taken down by THE NET.', canceled: 'Canceled. Everyone registered was told.', completed: 'The event has ended.' },
    payment: { created: 'Checkout was opened but not finished.', open: 'Stripe is confirming the payment.', paid: 'The money was received.', expired: 'Checkout closed without a payment.', failed: 'The card was not charged.' },
    sponsor: { pending: 'With the network office for review.', agreement_sent: 'The agreement is ready to sign.', signed: 'Signed and waiting for office approval.', approved: 'Approved and active.', declined: 'Not accepted by the network office.', ended: 'The sponsorship period is over.' } };
  const texts = async (scope) => (await scope.getByTestId('status-meaning').allInnerTexts()).map(x => x.trim());

  const st = (await call('GET', `/v1/membership/status?businessId=${fx.b.business.id}`, { token: tk })).json;
  await go('/business/settings');
  await tid('membership').waitFor();
  await tid('mbs-status').waitFor();
  await tid('mbs-application').first().waitFor();
  assert.equal(await tid('mbs-application').count(), st.applications.length);
  const want = [M.membership[st.membership.status], ...st.applications.map(a => M.application[a.status])].filter(Boolean);
  assert.deepEqual(await texts(tid('membership')), want);
  assert.match((await tid('mbs-application').first().innerText()).trim(), /^Applied /);

  const start = new Date(Date.now() + 12 * 864e5);
  const draft = await call('POST', '/v1/events', { token: tk, body: { organizerBusinessId: fx.b.business.id, kind: 'networking', title: `Status draft ${fx.tag}`, description: 'A draft to read its status line.',
    startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Beta Bakery', address: '200 Elm St, Dallas, TX', visibility: 'members', guestEligibility: 'members_only' } });
  assert.equal(draft.status, 201, JSON.stringify(draft.json));
  const hosted = (await call('GET', '/v1/events?hosting=true&limit=60', { token: tk })).json.events;
  await go('/business/hosting');
  await tid('hosting-row').first().waitFor();
  const rows = await tid('hosting-row').count();
  assert.equal(rows, hosted.length);
  for (let i = 0; i < rows; i++) assert.deepEqual(await texts(tid('hosting-row').nth(i)), M.event[hosted[i].status] ? [M.event[hosted[i].status]] : [], hosted[i].title);
  await tid('hosting-row').filter({ hasText: `Status draft ${fx.tag}` }).getByTestId('status-meaning').filter({ hasText: 'Only the host can see it.' }).waitFor();

  const pays = (await call('GET', '/v1/payments', { token: tk })).json.payments;
  await go('/business/payments');
  await tid('pay-none').or(tid('payment').first()).waitFor();
  assert.equal(await tid('payment').count() >= pays.length, true);
  for (let i = 0; i < await tid('payment').count(); i++) {
    const n = await tid('payment').nth(i).getByTestId('status-meaning').count();
    if (n) assert.ok(Object.values(M.payment).includes((await tid('payment').nth(i).getByTestId('status-meaning').innerText()).trim()));
  }

  // Gamma's own sponsorship applications, signed in as Gamma's owner.
  const apps = (await call('GET', `/v1/spotlight/sponsors/applications?businessId=${fx.c.business.id}`, { token: fx.c.user.token })).json.applications;
  assert.ok(apps.length > 0, 'Gamma has a sponsorship application from the sponsor profile test');
  await page.evaluate(x => sessionStorage.setItem('thenet.session', x), fx.c.user.token);
  await go('/business/sponsorship');
  await tid('sx-app-row').first().waitFor();
  assert.equal(await tid('sx-app-row').count(), apps.length);
  for (let i = 0; i < apps.length; i++) assert.deepEqual(await texts(tid('sx-app-row').nth(i)), M.sponsor[apps[i].status] ? [M.sponsor[apps[i].status]] : []);
  await page.evaluate(x => sessionStorage.setItem('thenet.session', x), tk);
  await go('/business');
});

test('CRM tabs grouped on the phone like the website: three tabs in view, the rest under More in the website groups, More open on any tab inside it (website RR-171)', async () => {
  const names = async (scope) => (await scope.locator('[data-testid^="crm-tab-"]').allInnerTexts()).map(x => x.trim());
  await go('/business/crm');
  await tid('crm-tabs').waitFor();
  assert.deepEqual(await names(tid('crm-tabs')), ['Contacts and deals', 'Deal pipeline', 'Appointments']);
  assert.equal(await tid('crm-group').count(), 0, 'More is closed on the first tabs');
  await tid('crm-more-tabs').click();
  await tid('crm-tab-reports').waitFor();
  const groups = await tid('crm-group').evaluateAll(els => els.map(e => [e.firstElementChild.textContent.trim(), [...e.querySelectorAll('[data-testid^="crm-tab-"]')].map(x => x.textContent.trim())]));
  assert.deepEqual(groups, [['Contacts and deals', ['Conversation inbox', 'Support tickets', 'Tasks']], ['Getting leads', ['Lead forms', 'Social', 'Marketing', 'Texas businesses']], ['Reports', ['Reports', 'Referral tracking']]]);
  await tid('crm-tab-texas').click();
  await tid('crm-line').filter({ hasText: 'Load a Texas business list' }).waitFor();
  await tid('crm-tab-deals').click();
  assert.equal(await tid('crm-group').count(), 0, 'choosing a first tab closes More');
  await go('/business/crm?tab=referral');
  assert.equal(await tid('crm-group').count(), 3, 'More is open on a tab inside it');
  await tid('crm-line').filter({ hasText: 'Office view in the CRM' }).waitFor();
});

test('Door check-in by ticket and date pickers on the phone: the host form uses date and time pickers, and the host checks a guest in from the ticket code, with the time shown on a second scan (audit E-02, E-20)', async () => {
  const tk = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  await go('/business/hosting');
  await tid('host-open').click();
  assert.deepEqual(await page.evaluate(() => ['host-date', 'host-start', 'host-end'].map(id => { const e = document.querySelector(`[data-testid="${id}"]`); return [e.tagName, e.getAttribute('type'), e.getAttribute('aria-label')]; })),
    [['INPUT', 'date', 'Date'], ['INPUT', 'time', 'Starts, Central time'], ['INPUT', 'time', 'Ends, Central time']]);

  const start = new Date(Date.now() + 2 * 3600e3);
  const ev = (await ok('POST', '/v1/events', { token: tk, body: { organizerBusinessId: fx.b.business.id, kind: 'networking', title: `Door scan ${fx.tag}`, description: 'Guests show their ticket at the door.',
    startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 2 * 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Beta Bakery', address: '200 Elm St, Dallas, TX', visibility: 'members', guestEligibility: 'members_only' } })).id;
  // Website RR-184: sign-up, tickets and check-in are for THE NET's own events, so the events office makes this one THE NET's.
  await asNet(ev);
  await ok('POST', `/v1/events/${ev}/publish`, { token: tk });
  await ok('POST', `/v1/events/${ev}/register`, { token: fx.a.user.token, body: { quantity: 1, policyAccepted: true } });
  const ticket = (await ok('GET', `/v1/events/${ev}/my-ticket`, { token: fx.a.user.token })).ticket;
  await go(`/business/host/${ev}`);
  await tid('ticket-scan').waitFor();
  assert.equal((await tid('ticket-scan').innerText()).includes("Point the camera at the guest's ticket QR code, or type the code under it. Each ticket checks in once."), true);
  await tid('ticket-code').fill('https://example.org/not-a-ticket');
  await tid('ticket-check').click();
  await tid('ticket-scan-msg').filter({ hasText: 'That code is not a THE NET ticket.' }).waitFor();
  await tid('ticket-code').fill(ticket.code);
  await tid('ticket-check').click();
  const name = (await ok('GET', `/v1/events/${ev}/attendees`, { token: tk })).attendees[0].name;
  await tid('ticket-scan-msg').filter({ hasText: /^Checked in:|ticket|valid/ }).waitFor();
  assert.equal((await tid('ticket-scan-msg').innerText()).trim(), `Checked in: ${name}.`);
  await tid('door-checked').first().waitFor();
  const at = (await ok('GET', `/v1/events/${ev}/attendees`, { token: tk })).attendees[0].checkedInAt;
  assert.ok(at, 'the API records the check-in');
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }).format(new Date(at));
  await tid('ticket-code').fill(ticket.code);
  await tid('ticket-check').click();
  await tid('ticket-scan-msg').filter({ hasText: `${name} was already checked in at ${time}.` }).waitFor();
});

test('Sponsor vendor details and member page cards on the phone: a current sponsor fills in its vendor details and members read them on the Sponsorship screen; an owner adds a podcast clip and event photos on My Profile and the member page shows them (website RR-172, RR-173)', async () => {
  const tk = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const c = fx.c; const admin = fx.admin.token;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const tier = await ok('POST', '/v1/spotlight/sponsors/tiers', { token: admin, body: { key: 'mv' + fx.tag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20), name: 'Silver', priceCents: 5000, interval: 'year', benefits: ['Recognition'] } });
  const ap = await ok('POST', '/v1/spotlight/sponsors/applications', { token: c.user.token, body: { businessId: c.business.id, tierId: tier.id } });
  const pdf = Buffer.from('%PDF-1.4\n% ' + ap.id + '\n%%EOF').toString('base64');
  const ag = await ok('POST', `/v1/sponsorship/applications/${ap.id}/agreement`, { token: admin, body: { title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf } });
  await ok('POST', `/v1/sponsorship/applications/${ap.id}/sign`, { token: c.user.token, body: { fullName: 'Owner Name', title: 'Owner', agreementSha256: ag.sha256, agree: true } });
  await ok('POST', `/v1/sponsorship/applications/${ap.id}/decision`, { token: admin, body: { decision: 'approved', note: 'Approved' } });

  // Before Gamma adds anything, members read the empty line.
  await go('/business/sponsorship');
  await tid('sponsor-vendors').waitFor();
  assert.equal((await tid('sponsor-vendors').innerText()).includes('What each sponsor buys, how to get on its vendor list, and who to call.'), true);
  await tid('sponsor-vendor').filter({ hasText: c.name }).getByTestId('sponsor-vendor-none').waitFor();
  assert.equal(await tid('sponsor-vendor-form').count(), 0, 'only a current sponsor sees the form');

  await page.evaluate(x => sessionStorage.setItem('thenet.session', x), c.user.token);
  await go('/business/sponsorship');
  await tid('sponsor-vendor-form').waitFor();
  await tid('svf-buys').fill(`Printing and catering ${fx.tag}`);
  await tid('svf-steps').fill('Send a capability sheet to purchasing.');
  await tid('svf-name').fill('Gail Grant');
  await tid('svf-title').fill('Purchasing lead');
  await tid('svf-phone').fill('bad phone');
  await tid('svf-save').click();
  await tid('sponsor-vendor-msg').waitFor();
  assert.notEqual((await tid('sponsor-vendor-msg').innerText()).trim(), 'Vendor details saved. Members see them on the Sponsors page.');
  await tid('svf-phone').fill('214-555-0199');
  await tid('svf-url').fill('https://example.org/suppliers');
  await tid('svf-save').click();
  await tid('sponsor-vendor-msg').filter({ hasText: 'Vendor details saved. Members see them on the Sponsors page.' }).waitFor();
  const v = (await ok('GET', `/v1/spotlight/sponsors/vendor-info/${c.business.id}`, { token: c.user.token })).vendor;
  assert.deepEqual([v.buys, v.vendorSteps, v.contactName, v.contactTitle, v.contactPhone, v.programsUrl], [`Printing and catering ${fx.tag}`, 'Send a capability sheet to purchasing.', 'Gail Grant', 'Purchasing lead', '214-555-0199', 'https://example.org/suppliers']);

  await page.evaluate(x => sessionStorage.setItem('thenet.session', x), tk);
  await go('/business/sponsorship');
  const card = tid('sponsor-vendor').filter({ hasText: c.name });
  await card.getByText(`What they buy. Printing and catering ${fx.tag}`).waitFor();
  await card.getByText('How to get on their vendor list. Send a capability sheet to purchasing.').waitFor();
  assert.equal((await card.getByTestId('sponsor-vendor-contact').innerText()).trim(), 'Contact. Gail Grant, Purchasing lead · 214-555-0199');
  await card.getByTestId('sponsor-programs').waitFor();
  await card.getByTestId('sponsor-vendor-profile').click();
  await page.waitForURL(`**/sponsors/${c.business.slug}`);
  await ok('POST', `/v1/sponsorship/applications/${ap.id}/decision`, { token: admin, body: { decision: 'ended', note: 'Term over' } });

  // Member page cards: a podcast clip and event photos from My Profile.
  const b = fx.b.business;
  const yesterday = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() - 864e5));
  await go('/business/profile');
  await tid('page-cards-form').waitFor();
  await tid('page-cards-none').waitFor();
  await tid('pgc-pod-title').fill(`Growing in Dallas ${fx.tag}`);
  await tid('pgc-pod-show').fill('Main Street Talk');
  await tid('pgc-pod-url').fill('https://example.org/episode-12');
  await tid('pgc-pod-min').fill('4');
  await tid('pgc-pod-sec').fill('5');
  await tid('pgc-pod-add').click();
  await tid('page-cards-msg').filter({ hasText: 'Card added. It shows on your member page.' }).waitFor();
  await tid('pgc-ph-title').fill(`Spring mixer ${fx.tag}`);
  await tid('pgc-ph-url').fill('https://example.org/mixer.jpg');
  await tid('pgc-ph-date').fill(yesterday);
  await tid('pgc-ph-add').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="page-card-row"]').length === 2);
  const cards = (await ok('GET', `/v1/businesses/${b.id}/page-cards`, { token: tk }));
  assert.deepEqual([cards.podcasts.map(x => [x.title, x.showName, x.lengthSeconds]), cards.eventPhotos.map(x => [x.title, x.eventDate])], [[[`Growing in Dallas ${fx.tag}`, 'Main Street Talk', 245]], [[`Spring mixer ${fx.tag}`, yesterday]]]);
  await go(`/m/${b.slug}`);
  await tid('podcast-cards').waitFor();
  assert.equal((await tid('podcast-cards').innerText()).includes(`Shows where ${fx.b.name} has been a guest or host.`), true);
  await tid('podcast-card').filter({ hasText: 'Main Street Talk · 4:05' }).waitFor();
  const day = new Date(`${yesterday}T17:00:00Z`).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric' });
  await tid('event-photo-card').filter({ hasText: `Spring mixer ${fx.tag}` }).filter({ hasText: day }).waitFor();
  await go('/business/profile');
  await tid('page-card-row').first().waitFor();
  for (let i = 0; i < 2; i++) { await tid('page-card-remove').first().click(); await page.waitForFunction(n => document.querySelectorAll('[data-testid="page-card-row"]').length === n, 1 - i); }
  await tid('page-cards-none').waitFor();
});

test('Academy categories and Find business relationships on the phone (website RR-179, RR-176): the course list filters by the twenty categories with who teaches each course, and each relationship kind shows the API matches, rule and reasons, or what to fill in', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  await go('/business/classroom');
  await tid('academy-notice').waitFor();
  assert.equal(await tid('classroom').locator('[data-testid^="course-filter-"]').count(), 21);
  for (const k of ['personal_credit', 'wellbeing', 'education']) {
    const api = (await ok('GET', `/v1/classroom/courses?category=${k}`, { token })).courses;
    await tid(`course-filter-${k}`).click();
    if (api.length) {
      await tid('course-row').filter({ hasText: api[0].title }).waitFor();
      await page.waitForFunction(n => document.querySelectorAll('[data-testid="course-row"]').length === n, api.length, { timeout: 15000 });
      const line = api[0].teacher?.kind === 'network' ? 'Presented by THE NET' : api[0].teacher?.line ?? api[0].instructor;
      await tid('course-row').filter({ hasText: api[0].title }).getByTestId('course-teacher').filter({ hasText: line }).waitFor();
    } else await tid('courses-none').filter({ hasText: 'No published courses in this category yet.' }).waitFor();
  }
  await tid('course-filter-personal_credit').click();
  const pc = (await ok('GET', '/v1/classroom/courses?category=personal_credit', { token })).courses;
  assert.ok(pc.length >= 1, 'a starter course in Personal credit');
  await tid('course-filter-all').click();

  const biz = fx.b.business.id;
  await go('/business/networking?tab=find');
  await tid('net-find').getByText('Pick the kind of business relationship you want.', { exact: false }).waitFor();
  const rules = { customers: 'Member businesses that say they are looking for what your business offers.', suppliers: 'Member businesses that offer what your business says it is looking for.',
    subcontracting: 'Member businesses that say they give or take subcontract work, or that are in your industry and list their qualifications.',
    joint_marketing: 'Member businesses in a different industry that sell to the same customers you do.',
    professional_services: 'Member businesses that offer consulting, accounting, legal, insurance or other professional services.',
    purchasing: 'Member businesses with products or services listed that sell to other businesses.' };
  for (const [k, rule] of Object.entries(rules)) {
    await tid(`rel-kind-${k}`).click();
    await tid('rel-rule').filter({ hasText: rule }).waitFor();
    const f = await ok('GET', `/v1/networking/relationships?businessId=${biz}&type=${k}`, { token });
    assert.equal(f.rule, rule);
    if (f.missing) { await tid('rel-missing').filter({ hasText: f.missing }).waitFor(); await tid('rel-open-profile').waitFor(); }
    else if (f.matches.length) {
      await tid('rel-count').filter({ hasText: f.total === 1 ? '1 business fits.' : `${f.total} businesses fit.` }).waitFor();
      assert.equal(await tid('rel-match').count(), f.matches.length);
      const m0 = tid('rel-match').filter({ hasText: f.matches[0].name }).first();
      for (const r of f.matches[0].reasons) await m0.getByTestId('rel-reason').filter({ hasText: r }).first().waitFor();
    } else await tid('rel-none').filter({ hasText: 'No member business fits this yet.' }).waitFor();
  }
  // With nothing written about what it looks for, Suppliers says what to fill in; once it is written the list runs again.
  const before = (await ok('GET', `/v1/businesses/${biz}`, { token })).business ?? {};
  await ok('PATCH', `/v1/businesses/${biz}`, { token, body: { seeksFromMembers: '' } });
  await go('/business/networking?tab=find&type=suppliers');
  await tid('rel-missing').filter({ hasText: 'Add what your business is looking for from members in My Profile so we can find businesses that supply it.' }).waitFor();
  await tid('rel-open-profile').click();
  await page.waitForURL('**/business/profile');
  await ok('PATCH', `/v1/businesses/${biz}`, { token, body: { seeksFromMembers: before.seeksFromMembers || 'Catering trays and printing for events' } });
  await go('/business/networking?tab=find&type=suppliers');
  await tid('rel-rule').waitFor();
  assert.equal(await tid('rel-missing').count(), 0);
});

test('membership change and visibility on the phone (website Settings, Membership tab and My Numbers): the owner cancels at period end and resumes, the products list follows the API, and a logged inquiry shows in the visibility tiles', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const biz = fx.b.business.id;
  const OWNER = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const sql = q => execFileSync('psql', [OWNER, '-qtAX', '-c', q], { encoding: 'utf8' }).trim();
  // A paid period that has not ended, so cancelling takes effect at its end and can be resumed.
  const oldEnd = sql(`select coalesce(current_period_end::text, '') from memberships where business_id = '${biz}'`);
  sql(`update memberships set current_period_end = now() + interval '30 days' where business_id = '${biz}'`);
  try {
    const acc = await ok('GET', `/v1/membership/access?businessId=${biz}`, { token });
    await go('/business/settings');
    await tid('membership-change').waitFor();
    assert.equal(await tid('membership-product').count(), acc.products.length);
    for (const x of acc.products) await tid('membership-product').filter({ hasText: `${x.allowed ? 'Included' : 'Not in your type'} · ${x.label}` }).waitFor();
    assert.equal(await tid('membership-cancel').isDisabled(), true, 'the owner confirms first');
    await tid('membership-cancel-reason').fill('Testing the phone');
    await tid('membership-cancel-sure').click();
    await tid('membership-cancel').click();
    await tid('membership-change-msg').filter({ hasText: 'Canceled. Your membership stays active until the end of the period you paid for, then ends. You can resume before then.' }).waitFor();
    let st = (await ok('GET', `/v1/membership/status?businessId=${biz}`, { token })).membership;
    assert.equal(st.cancelAtPeriodEnd, true); assert.notEqual(st.status, 'canceled');
    await tid('membership-ending').getByText(/^This membership is set to end (after .+|at the close of the current period)\.$/).waitFor();
    await tid('membership-resume').click();
    await tid('membership-change-msg').filter({ hasText: 'Resumed. Your membership continues.' }).waitFor();
    await tid('membership-cancel').waitFor();
    st = (await ok('GET', `/v1/membership/status?businessId=${biz}`, { token })).membership;
    assert.equal(st.cancelAtPeriodEnd, false);
  } finally {
    sql(`update memberships set cancel_at_period_end = false, canceled_at = null, current_period_end = ${oldEnd ? `'${oldEnd}'` : 'null'} where business_id = '${biz}'`);
  }
  // A member who is not the owner reads that only the owner changes the membership.
  const roles = (await ok('GET', '/v1/auth/me', { token })).businesses ?? [];
  if (roles.find(b => b.id === biz)?.role !== 'owner') await tid('membership-owner-only').waitFor();

  await go('/business/numbers');
  await tid('visibility').waitFor();
  await tid('vis-kind-customer').click();
  await tid('vis-who').fill(`Lopez Catering ${fx.tag}`);
  await tid('vis-source').fill('Saw us on a member post');
  await tid('vis-log-save').click();
  await tid('vis-log-msg').filter({ hasText: 'Logged.' }).waitFor();
  await tid('vis-entry').filter({ hasText: `Customer: Lopez Catering ${fx.tag} · Saw us on a member post` }).waitFor();
  const v = (await ok('GET', `/v1/economic/my-numbers?businessId=${biz}`, { token })).visibility;
  assert.ok(v.customersLogged >= 1);
  await tid('vis-inquiries').filter({ hasText: `Inquiries logged · ${v.customersLogged} customers` }).waitFor();
  await tid('vis-posts').filter({ hasText: 'Posts that featured you' }).getByText(String(v.postsFeaturingYou), { exact: true }).waitFor();
  await tid('vis-followers').getByText(String(v.newFollowers), { exact: true }).waitFor();
  if (v.reachByWeek.length) assert.equal(await tid('vis-week').count(), v.reachByWeek.length); else await tid('vis-no-weeks').waitFor();
});

test('storefront showcase on the phone (website RR-181): on-site buttons only, contact details and hours on the member page, a featured fellow member product, and We did business opening the revenue form with that member chosen', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const a = fx.a, b = fx.b;
  // Buy now and Visit website are refused by the API.
  for (const primaryAction of ['buy_now', 'visit_website'])
    assert.equal((await call('POST', '/v1/listings', { token: a.user.token, body: { businessId: a.business.id, kind: 'service', name: `Refused ${fx.tag}`, pricingMode: 'request', primaryAction } })).status, 400);
  const item = `Window cleaning consult ${fx.tag}`;
  const l = await ok('POST', '/v1/listings', { token: a.user.token, body: { businessId: a.business.id, kind: 'consultation', name: item, pricingMode: 'request', primaryAction: 'schedule_consultation' } });
  await ok('POST', `/v1/listings/${l.id}/publish`, { token: a.user.token, body: { publish: true } });

  // Storefront: the four buttons, the new line, and featuring Alpha's item on Beta's page.
  await go('/business/store');
  await tid('page-purpose').filter({ hasText: 'THE NET does not take payments for members or send buyers to outside websites' }).waitFor();
  await tid('store-new-open').click();
  assert.equal(await page.locator('[data-testid^="lact-"]').count(), 4);
  for (const x of ['Request a quote', 'Book a time', 'Schedule a consultation', 'Ask a question']) await page.locator('[data-testid^="lact-"]').filter({ hasText: x }).waitFor();
  await ok('PUT', `/v1/listings/featured-on/${b.business.id}`, { token, body: { listingIds: [] } });
  await go('/business/store');
  await tid('feature-none').filter({ hasText: 'You are not featuring anyone yet.' }).waitFor();
  await tid('feature-q').fill(item);
  await tid('feature-search').click();
  await tid('feature-candidate').filter({ hasText: item }).getByTestId('feature-add').click();
  await tid('feature-picked').filter({ hasText: `${a.name} · Price on request` }).waitFor();
  assert.deepEqual((await ok('GET', `/v1/listings/featured-on/${b.business.id}`, { token })).listings.map(x => x.id), [l.id]);

  // Card settings: business hours for everyone, shown on the member page too.
  await go('/business/card');
  await tid('card-settings').waitFor();
  const hours = `Mon to Fri 8 AM to 5 PM ${fx.tag}`;
  await tid('cds-phone').fill('214-555-0182');
  await tid('cds-phone-public').click();
  await tid('cds-hours').fill(hours);
  await tid('cds-hours-public').click();
  assert.equal(await tid('card-on-page').getAttribute('aria-checked'), 'true');
  await tid('cds-save').click();
  await tid('card-settings-msg').filter({ hasText: 'Saved.' }).waitFor();
  const c = (await ok('GET', `/v1/cards/mine?businessId=${b.business.id}`, { token })).card;
  assert.deepEqual([c.hours, c.hoursLevel, c.phone, c.phoneLevel, c.onPage], [hours, 'public', '214-555-0182', 'public', true]);
  const pc = (await ok('GET', `/v1/cards/page/${b.business.id}`, {})).contact;
  assert.equal(pc.hours, hours);

  // Beta's own page: the contact panel with hours, the featured item from Alpha with its own button, and no request button for the owner.
  await go(`/m/${b.business.slug}`);
  await tid('page-hours').filter({ hasText: hours }).waitFor();
  await tid('page-phone').filter({ hasText: '214-555-0182' }).waitFor();
  const f = tid('featured-members');
  await f.getByText('From fellow members we recommend').waitFor();
  const fi = f.getByTestId('featured-member-item').filter({ hasText: item });
  await fi.getByTestId('featured-member-from').filter({ hasText: `from ${a.name}` }).waitFor();
  await fi.getByTestId('inquiry-open').filter({ hasText: 'Schedule a consultation' }).waitFor();
  assert.equal(await tid('request-booking').count(), 0);
  assert.equal(await tid('story-book').count(), 0);

  // Alpha's page: Request a quote or booking opens the question form on the page; the item button is named by its action.
  await go(`/m/${a.business.slug}`);
  await tid('listing-card').filter({ hasText: item }).getByTestId('inquiry-open').filter({ hasText: 'Schedule a consultation' }).waitFor();
  await tid('storefront-note').filter({ hasText: `Ask ${a.name} here and they answer you on THE NET. Any purchase is arranged directly with ${a.name}.` }).waitFor();
  assert.equal(await tid('ask-business').count(), 1);
  await tid('request-booking').filter({ hasText: 'Request a quote or booking' }).click();
  await tid('ask-business').waitFor();
  assert.equal(await tid('ask-business').count(), 1);
  assert.equal(await tid('request-booking').count(), 0);

  // We did business: Beta's question to Alpha (sent) and Alpha's question to Beta (received) both open the revenue form with the other member chosen.
  const mine = await ok('POST', '/v1/listings', { token, body: { businessId: b.business.id, kind: 'service', name: `Breakfast catering ${fx.tag}`, pricingMode: 'request', primaryAction: 'request_quote' } });
  await ok('POST', `/v1/listings/${mine.id}/publish`, { token, body: { publish: true } });
  await ok('POST', `/v1/ecosystem/listings/${l.id}/inquiries`, { token, body: { kind: 'inquiry', message: `Sent did business ${fx.tag}`, consent: true, fromBusinessId: b.business.id } });
  await ok('POST', `/v1/ecosystem/listings/${mine.id}/inquiries`, { token: a.user.token, body: { kind: 'inquiry', message: `Received did business ${fx.tag}`, consent: true, fromBusinessId: a.business.id } });
  await go('/business/inquiries');
  const rrow = tid('inquiry-row').filter({ hasText: `Received did business ${fx.tag}` });
  await rrow.getByTestId('did-business-note').filter({ hasText: `The deal itself is settled between you and ${a.name}, not through THE NET.` }).waitFor();
  await rrow.getByTestId('did-business').filter({ hasText: 'We did business' }).click();
  await tid('revenue-from').filter({ hasText: a.name }).waitFor();
  await go('/business/inquiries');
  await tid('inq-sent').click();
  await tid('inquiry-row').filter({ hasText: `Sent did business ${fx.tag}` }).getByTestId('did-business').click();
  await tid('revenue-from').filter({ hasText: a.name }).waitFor();
  await ok('PUT', `/v1/listings/featured-on/${b.business.id}`, { token, body: { listingIds: [] } });
});

test('CRM campaign rehearsals on the phone (website RR-182, V30 0051): an owner previews an email campaign to picked contacts, the contact without email permission is left out and named, recording holds the message with 0 sent, and a second preview is canceled', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const biz = fx.b.business.id;
  await ok('PUT', `/v1/crm/${biz}/settings`, { token, body: { senderName: 'THE NET test sender', mailingAddress: '100 Example St, Dallas, TX 75201', timeZone: 'America/Chicago', smsStartHour: 8, smsEndHour: 21 } });
  const mk = async (first, emailOk) => { const r = await ok('POST', `/v1/crm/${biz}/contacts`, { token, body: { firstName: first, lastName: fx.tag, email: `${first.toLowerCase()}-${fx.tag}@example.test`, emailOk } }); return r.id ?? r.contact?.id; };
  const yes = await mk('Rehearsalyes', true); const no = await mk('Rehearsalno', false);
  assert.ok(yes && no);
  await go('/business/crm?tab=marketing');
  const panel = tid('campaign-rehearsals');
  await panel.waitFor();
  await panel.getByText('Rehearsal only', { exact: true }).waitFor();
  await tid('rh-name').fill(`Spring note ${fx.tag}`);
  await tid('rh-seg-selected').click();
  await tid('rh-contact').filter({ hasText: `Rehearsalyes ${fx.tag} · Email allowed` }).click();
  await tid('rh-contact').filter({ hasText: `Rehearsalno ${fx.tag} · No permission yet` }).click();
  await tid('rh-subject').fill('Spring update');
  await tid('rh-body').fill('Our spring hours start Monday.');
  await tid('rh-preview').click();
  const card = tid('rehearsal').filter({ hasText: `Spring note ${fx.tag}` });
  await card.getByTestId('rh-counts').filter({ hasText: 'Email · 2 matched · 1 can receive it · 0 held · 0 sent' }).waitFor();
  await card.getByTestId('rh-excluded').filter({ hasText: 'No permission for this channel: 1' }).waitFor();
  await card.getByTestId('rh-record').click();
  await card.getByTestId('rh-status').filter({ hasText: 'Recorded and held' }).waitFor();
  await card.getByTestId('rh-counts').filter({ hasText: '1 held · 0 sent' }).waitFor();
  let h = (await ok('GET', `/v1/crm/${biz}/marketing/rehearsals`, { token })).rehearsals.find(r => r.name === `Spring note ${fx.tag}`);
  assert.deepEqual([h.status, h.matched, h.eligible, h.held, h.sent], ['recorded', 2, 1, 1, 0]);
  // A second preview to everyone with a tag nobody has is canceled.
  await tid('rh-name').fill(`Tag note ${fx.tag}`);
  await tid('rh-seg-tag').click();
  await tid('rh-tag').fill(`notag${fx.tag}`.toLowerCase());
  await tid('rh-subject').fill('Hello');
  await tid('rh-body').fill('A short note.');
  await tid('rh-preview').click();
  const c2 = tid('rehearsal').filter({ hasText: `Tag note ${fx.tag}` });
  await c2.getByTestId('rh-counts').filter({ hasText: '0 matched · 0 can receive it' }).waitFor();
  assert.equal(await c2.getByTestId('rh-record').count(), 0);
  await c2.getByTestId('rh-cancel').click();
  await c2.getByTestId('rh-status').filter({ hasText: 'Canceled' }).waitFor();
  h = (await ok('GET', `/v1/crm/${biz}/marketing/rehearsals`, { token })).rehearsals.find(r => r.name === `Tag note ${fx.tag}`);
  assert.equal(h.status, 'cancelled');
});

test('member events on the phone (website RR-184): the event page says To attend, contact the host with the host card details and socials, names the co-host, refuses sign-up, and the co-host accepts with the member event wording', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const a = fx.a, b = fx.b, c = fx.c;
  await ok('PUT', '/v1/cards/mine', { token: a.user.token, body: { businessId: a.business.id, personName: a.user.name, personTitle: 'Owner', phone: '214-555-0177', phoneLevel: 'members', email: `alpha-${fx.tag}@example.test`, emailLevel: 'members', nameLevel: 'public', hours: 'Mon to Fri 8 AM to 5 PM', hoursLevel: 'public', onPage: true } });
  await ok('PUT', `/v1/businesses/${a.business.id}/social-handles`, { token: a.user.token, body: { instagram: 'alpharoofing' } });
  const start = new Date(Date.now() + 15 * 864e5);
  const title = `Roofers collab night ${fx.tag}`;
  const ev = await ok('POST', '/v1/events', { token: a.user.token, body: { organizerBusinessId: a.business.id, kind: 'networking', title, startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 2 * 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Alpha Yard', address: '1 Oak St, Dallas, TX' } });
  assert.equal(ev.networkEvent, false);
  await ok('POST', `/v1/events/${ev.id}/publish`, { token: a.user.token });
  // Gamma is invited to co-host and sees the member event wording on its Co-hosting screen.
  await ok('POST', `/v1/event-partners/events/${ev.id}`, { token: a.user.token, body: { businessId: c.business.id } });
  const mineC = (await ok('GET', `/v1/event-partners/mine?businessId=${c.business.id}`, { token: c.user.token })).partners.find(x => x.eventId === ev.id);
  assert.equal(mineC.networkEvent, false);
  await ok('POST', `/v1/event-partners/${mineC.id}`, { token: c.user.token, body: { action: 'approve' } });
  // Sign-up is refused on a member event.
  const reg = await call('POST', `/v1/events/${ev.id}/register`, { token, body: { quantity: 1, policyAccepted: true, idempotencyKey: `m-${ev.id}`.slice(0, 80) } });
  assert.deepEqual([reg.status, reg.json.error], [400, 'contact_host']);
  const d = await ok('GET', `/v1/events/${ev.id}`, { token });
  await go(`/events/${ev.id}`);
  await tid('event-eyebrow').filter({ hasText: `Member event · Hosted by ${a.name} with ${c.name}` }).waitFor();
  const panel = tid('contact-host');
  await panel.getByText('To attend, contact the host.', { exact: true }).waitFor();
  await panel.getByText(`THE NET does not sign anyone up, so reach out to ${a.name} directly.`, { exact: false }).waitFor();
  if (d.host.contact?.phone) await tid('host-phone').filter({ hasText: d.host.contact.phone }).waitFor();
  if (d.host.contact?.email) await tid('host-email').filter({ hasText: d.host.contact.email }).waitFor();
  assert.equal(d.host.contact?.phone, '214-555-0177');
  await tid('host-socials').filter({ hasText: 'Instagram' }).waitFor();
  await tid('cohost').filter({ hasText: c.name }).waitFor();
  for (const x of ['rsvp', 'policy-accept', 'followup-consent']) assert.equal(await tid(x).count(), 0, x);
  await tid('message-host').filter({ hasText: `Message ${a.name}` }).click();
  await tid('member').filter({ hasText: a.name }).waitFor();
  // THE NET's own fixture event keeps sign-up.
  await go(`/events/${fx.eventId}`);
  await tid('event-eyebrow').filter({ hasText: 'THE NET event' }).waitFor();
  assert.equal(await tid('contact-host').count(), 0);
});

test('limited visitor preview on the phone (website RR-185, RR-187): a visitor sees the first 8 members, 5 posts and 6 products with a join invitation, a paying member sees everything, member pages stay open, and an applicant who has not paid is sent to pay the first dues', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const a = fx.a;
  for (let i = 1; i <= 7; i++) {
    const l = await ok('POST', '/v1/listings', { token: a.user.token, body: { businessId: a.business.id, kind: 'service', name: `Preview service ${i} ${fx.tag}`, pricingMode: 'request', primaryAction: 'request_information' } });
    await ok('POST', `/v1/listings/${l.id}/publish`, { token: a.user.token, body: { publish: true } });
  }
  // Website RR-198: the API caps these lists for a caller without a paid membership, so the full lists are read as the paying member.
  const biz = (await ok('GET', '/v1/businesses?limit=30', { token })).businesses;
  const lis = (await ok('GET', '/v1/listings?limit=60', { token })).listings;
  assert.ok(biz.length > 0 && lis.length > 6);
  const capped = await ok('GET', '/v1/listings?limit=60');
  assert.deepEqual([capped.listings.length, capped.preview.more], [6, true]);

  // A visitor with no session.
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  const gid = (id) => g.getByTestId(id);
  try {
    await g.goto(`${APP}/discover`); await g.waitForLoadState('networkidle');
    await gid('directory-row').first().waitFor();
    assert.equal(await gid('directory-row').count(), Math.min(biz.length, 8));
    if (biz.length > 8) { await gid('join-teaser').filter({ hasText: "That's just the first few" }).waitFor(); assert.equal(await gid('directory-more').count(), 0); }
    await g.goto(`${APP}/feed`); await g.waitForLoadState('networkidle');
    await gid('post-card').first().waitFor();
    assert.equal(await gid('post-card').count(), 5);
    await gid('join-teaser').filter({ hasText: "There's a lot more going on in here" }).waitFor();
    assert.equal(await gid('feed-more').count(), 0);
    await g.goto(`${APP}/products`); await g.waitForLoadState('networkidle');
    await gid('listing-card').first().waitFor();
    assert.equal(await gid('listing-card').count(), 6);
    const teaser = gid('join-teaser').filter({ hasText: 'Members see every product and service' });
    await teaser.getByText('Members only past this point').waitFor();
    await teaser.getByTestId('join-apply').filter({ hasText: 'Apply now' }).waitFor();
    // A member's own page stays open to everyone, with no join invitation.
    await g.goto(`${APP}/m/${a.business.slug}`); await g.waitForLoadState('networkidle');
    await g.getByText(a.name).first().waitFor();
    assert.equal(await gid('join-teaser').count(), 0);
    await g.goto(`${APP}/search`); await g.waitForLoadState('networkidle');
    await gid('sr-q').fill('Preview service'); await gid('sr-go').click();
    await gid('sr-listing').first().waitFor();
    assert.equal(await gid('sr-listing').count(), 6);
    await gid('join-teaser').filter({ hasText: 'Members see every result' }).waitFor();
    await gid('join-sign-in').click();
    await g.waitForURL(/\/sign-in$/);
  } finally { await gctx.close(); }

  // A paying member sees everything.
  await go('/feed');
  await tid('post-card').first().waitFor();
  assert.equal(await tid('join-teaser').count(), 0);
  assert.ok(await tid('post-card').count() > 5);
  await go('/products');
  await tid('listing-card').first().waitFor();
  assert.equal(await tid('listing-card').count(), lis.length);
  assert.equal(await tid('join-teaser').count(), 0);

  // An applicant who has not paid: limited preview, and Settings sends them to pay the first dues on the website.
  const u = await ok('POST', '/v1/auth/register', { body: { email: `payfirst-${fx.tag}@example.org`.toLowerCase().replace(/[^a-z0-9@.-]/g, ''), password: PASSWORD, displayName: 'Epsilon Owner', client: 'mobile' } });
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const ind = Number(execFileSync('psql', [DB, '-qtAX', '-c', `select id from industries where slug = 'construction'`]).toString().trim());
  const nb = await ok('POST', '/v1/businesses', { token: u.token, body: { legalName: `Epsilon Paving ${fx.tag} LLC`, displayName: `Epsilon Paving ${fx.tag}`, primaryIndustryId: ind, city: 'Dallas', region: 'TX', servicesText: 'Paving for Dallas businesses' } });
  const ap = await ok('POST', '/v1/membership/applications', { token: u.token, body: { businessId: nb.id, attest: true } });
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), u.token);
  try {
    await go('/feed');
    await tid('join-teaser').waitFor();
    assert.equal(await tid('post-card').count(), 5);
    await go('/business/settings');
    const card = tid('membership');
    await card.getByTestId('mbs-pay').filter({ hasText: 'Pay your first dues' }).waitFor();
    await card.getByTestId('mbs-pay-note').filter({ hasText: 'If you are not approved, your payment is refunded to the same card.' }).waitFor();
    // Website RR-195: until dues are paid, My Business opens only the pages for finishing joining, and member tools say how to finish.
    await go('/business');
    await tid('finish-joining').filter({ hasText: 'Your application is saved. Membership is paid' }).waitFor();
    await tid('finish-joining-pay').filter({ hasText: 'Go to the payment step' }).waitFor();
    const menu = (await page.locator('[data-testid^="menu-"]').evaluateAll(xs => xs.map(x => x.getAttribute('data-testid')))).filter(x => !x.startsWith('menu-group-'));
    assert.deepEqual(menu.sort(), ['menu-incubator', 'menu-notifications', 'menu-payments', 'menu-profile', 'menu-settings', 'menu-sponsorship']);
    for (const s of ['crm', 'store', 'referrals', 'my-posts']) {
      await go(`/business/${s}`);
      await tid('member-tool-closed').getByText('This is for paid members').waitFor();
      await tid('member-tool-closed').getByTestId('finish-joining').waitFor();
    }
    await go('/business/profile');
    await page.waitForTimeout(500);
    assert.equal(await tid('member-tool-closed').count(), 0, 'My Profile stays open');
    const refused = await call('POST', '/v1/offers', { token: u.token, body: { businessId: nb.id, title: 'An offer before paying', details: 'Ten percent off.' } });
    assert.deepEqual([refused.status, refused.json.error, refused.json.message], [403, 'membership_required', 'This is for paid members of THE NET. Finish joining on the payment step to use it.']);
    execFileSync('psql', [DB, '-qtAX', '-c', `update membership_applications set paid_at = '2026-12-19T15:00:00Z' where id = '${ap.applicationId}'`]);
    const st = await ok('GET', `/v1/membership/status?businessId=${nb.id}`, { token: u.token });
    assert.ok(st.applications[0].paidAt);
    await go('/business/settings');
    await tid('mbs-paid').filter({ hasText: 'Payment received on' }).waitFor();
    assert.equal(await tid('mbs-pay').count(), 0);
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }
});

test('Incubator and Tax Credit Workforce on the phone (website RR-188, RR-189): the public pages match the API, a member volunteers and is approved, a new owner applies with the free-dues box, the mentor signs off training and marks attendance, and the graduate sees the certificate and the badge on their page', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const admin = fx.admin.token;
  const start = addDays(centralDay(), -2); const end = addDays(centralDay(), 40);
  const name = `Spring cohort ${fx.tag}`.slice(0, 120);
  const co = await ok('POST', '/v1/incubator/admin/cohorts', { token: admin, body: { name, description: 'Twelve weeks of training for new owners.', startsOn: start, endsOn: end, capacity: 20, attendanceRequired: 75 } });
  await ok('POST', `/v1/incubator/admin/cohorts/${co.id}/status`, { token: admin, body: { status: 'open' } });
  const item = await ok('POST', `/v1/incubator/admin/cohorts/${co.id}/track`, { token: admin, body: { title: 'Price your first service', description: 'Cost, margin and a price sheet.' } });
  const ov = await ok('GET', '/v1/incubator/overview');
  const partners = (await ok('GET', '/v1/workforce/partners')).partners;

  // A visitor with no session.
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  const gid = (id) => g.getByTestId(id);
  try {
    await g.goto(`${APP}/discover`); await g.waitForLoadState('networkidle');
    await gid('discover-incubator').click();
    await g.waitForURL(/\/incubator$/);
    await g.getByText('Start your business with people who already built theirs').waitFor();
    assert.equal(await gid('incubator-step').count(), 3);
    assert.equal(await gid('incubator-cohort').count(), ov.cohorts.length);
    const card = gid('incubator-cohort').filter({ hasText: name });
    await card.filter({ hasText: 'Taking applications' }).waitFor();
    await card.getByTestId('incubator-cohort-dates').filter({ hasText: '20 of 20 seats left' }).waitFor();
    await card.getByTestId('incubator-track').filter({ hasText: '1. Price your first service' }).waitFor();
    await card.getByText('To graduate: every training item signed off and at least 75% of sessions attended.').waitFor();
    await gid('incubator-free').filter({ hasText: "Can't afford membership dues yet" }).waitFor();
    await gid('incubator-apply-btn').filter({ hasText: 'Sign in to apply' }).click();
    await g.waitForURL(/\/sign-in$/);
    await g.goto(`${APP}/discover`); await g.waitForLoadState('networkidle');
    await gid('discover-workforce').click();
    await g.waitForURL(/\/workforce$/);
    await gid('wf-wotc').filter({ hasText: 'covers people who started work on or before December 31, 2025' }).waitFor();
    assert.equal(await gid('wf-rate').count(), 2);
    assert.equal(await gid('wf-paper').count(), 3);
    await gid('wf-law').filter({ hasText: '§ 142.002' }).waitFor();
    await gid('wf-bonding').filter({ hasText: '800-628-5115' }).waitFor();
    await gid(partners.length ? 'wf-partner' : 'wf-partners').first().waitFor();
    assert.equal(await gid('wf-partner').count(), partners.length);
    if (partners.length) await gid('wf-partner').first().getByTestId('wf-partner-checked').filter({ hasText: 'Checked' }).waitFor();
    assert.equal(await g.locator('[data-testid="wf-partner"] a').count(), 0, 'no outbound links');
    assert.equal(await gid('wf-step').count(), 4);
    await gid('wf-sources').filter({ hasText: 'Internal Revenue Code § 51' }).waitFor();
  } finally { await gctx.close(); }

  // Beta volunteers on the phone; the incubator office approves.
  await go('/business');
  await tid('menu-group-events').getByTestId('menu-incubator').click();
  await tid('incubator-portal').waitFor();
  await tid('ip-tab-mentor').click();
  await tid('inc-vol-expertise').fill('Pricing, catering, sales');
  await tid('inc-vol-bio').fill('I have run a catering company in Dallas for twelve years.');
  await tid('inc-vol-avail').fill('Tuesday evenings');
  await tid('inc-vol-send').click();
  await tid('inc-mentor-status').filter({ hasText: 'Waiting for the incubator team' }).waitFor();
  const adm = await ok('GET', '/v1/incubator/admin', { token: admin });
  const mentor = adm.mentors.find(m => m.status === 'applied' && m.bio.startsWith('I have run a catering company'));
  assert.deepEqual(mentor.expertise, ['Pricing', 'catering', 'sales']);
  await ok('POST', `/v1/incubator/admin/mentors/${mentor.id}/decision`, { token: admin, body: { decision: 'approve' } });
  const past = new Date(Date.now() - 26 * 3600e3);
  const sess = await ok('POST', `/v1/incubator/admin/cohorts/${co.id}/sessions`, { token: admin, body: { title: 'Pricing workshop', startsAt: past.toISOString(), endsAt: new Date(past.getTime() + 2 * 3600e3).toISOString(), location: 'Dallas office', trainerMentorId: mentor.id } });

  // A new owner applies on the phone with their business and the free-dues box.
  const u = await ok('POST', '/v1/auth/register', { body: { email: `incub-${fx.tag}@example.org`.toLowerCase().replace(/[^a-z0-9@.-]/g, ''), password: PASSWORD, displayName: 'Zeta Owner', client: 'mobile' } });
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const ind = Number(execFileSync('psql', [DB, '-qtAX', '-c', `select id from industries where slug = 'construction'`]).toString().trim());
  const zb = await ok('POST', '/v1/businesses', { token: u.token, body: { legalName: `Zeta Lawn ${fx.tag} LLC`, displayName: `Zeta Lawn ${fx.tag}`, primaryIndustryId: ind, city: 'Dallas', region: 'TX', servicesText: 'Lawn care for Dallas homes' } });
  let enr = null;
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), u.token);
  try {
    await go('/business/incubator?tab=apply');
    await tid('inc-send').click();
    await tid('ip-msg').filter({ hasText: 'Choose where you are.' }).waitFor();
    await tid('inc-stage-under_one_year').click();
    await tid('inc-cohort').filter({ hasText: name }).click();
    await tid('inc-biz').filter({ hasText: `Zeta Lawn ${fx.tag}` }).click();
    await tid('inc-idea').fill('Lawn care and landscaping for homes in east Dallas.');
    await tid('inc-goals').fill('Learn to price jobs and find steady commercial clients.');
    await tid('inc-needs-free').click();
    await tid('inc-send').click();
    await tid('ip-msg').filter({ hasText: 'Your application is with the incubator team.' }).waitFor();
    await tid('inc-no-enrollment').filter({ hasText: 'With the incubator team' }).waitFor();
    await tid('inc-app-line').filter({ hasText: `In business less than a year · ${name}` }).waitFor();
    const ap = (await ok('GET', '/v1/incubator/admin', { token: admin })).applications.find(a => a.businessIdea.startsWith('Lawn care and landscaping'));
    assert.equal(ap.needsFreeMembership, true);
    assert.equal(ap.cohortId, co.id);
    enr = (await ok('POST', `/v1/incubator/admin/applications/${ap.id}/decision`, { token: admin, body: { decision: 'accept' } })).enrollmentId;
    await ok('POST', `/v1/incubator/admin/enrollments/${enr}/mentor`, { token: admin, body: { mentorId: mentor.id } });
    await go('/business/incubator');
    await tid('inc-enrollment').filter({ hasText: name }).waitFor();
    await tid('inc-progress').filter({ hasText: 'Training: 0 of 1 signed off. Attendance: 0% of 1 sessions so far (you need 75%).' }).waitFor();
    await tid('inc-mentor').filter({ hasText: `Your mentor: Beta` }).waitFor();
    await tid('inc-session').filter({ hasText: 'Pricing workshop' }).getByTestId('inc-session-state').filter({ hasText: 'Not marked yet' }).waitFor();
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }

  // Beta, the mentor and trainer, signs off the item and marks Zeta present.
  await go('/business/incubator?tab=mentor');
  const mentee = tid('inc-mentee').filter({ hasText: 'Zeta Owner' });
  await mentee.getByTestId('inc-mentee-line').filter({ hasText: '0 of 1 signed off' }).waitFor();
  await mentee.getByTestId('inc-sign-off').click();
  await tid('ip-msg').filter({ hasText: 'Saved.' }).waitFor();
  await mentee.getByTestId('inc-reopen').waitFor();
  const sessCard = tid('inc-teach-session').filter({ hasText: 'Pricing workshop' });
  await sessCard.getByTestId('inc-roster').filter({ hasText: 'Zeta Owner · Not marked' }).waitFor();
  await sessCard.getByTestId('inc-present').click();
  await sessCard.getByTestId('inc-roster').filter({ hasText: 'Zeta Owner · Present' }).waitFor();
  const st = (await ok('GET', '/v1/incubator/me', { token: u.token })).enrollment;
  assert.deepEqual([st.itemsDone, st.itemsTotal, st.attendancePct], [1, 1, 100]);
  assert.equal(st.track[0].id, item.id);
  const grad = await ok('POST', `/v1/incubator/admin/enrollments/${enr}/graduate`, { token: admin });

  // Zeta graduated: the certificate opens from the Incubator page and checks out, and the business page shows the badge.
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), u.token);
  try {
    await go('/business/incubator');
    await tid('inc-enrollment').filter({ hasText: 'Graduated' }).waitFor();
    await tid('inc-item').filter({ hasText: 'Signed off' }).filter({ hasText: 'by Beta' }).waitFor();
    await tid('inc-session').getByTestId('inc-session-state').filter({ hasText: 'You were there' }).waitFor();
    await tid('inc-cert-link').click();
    await page.waitForURL(new RegExp(`/incubator/certificate/${grad.certificateCode}$`));
    const cert = tid('incubator-certificate');
    await cert.getByText('Zeta Owner').waitFor();
    await cert.getByText(`Zeta Lawn ${fx.tag}`).waitFor();
    await cert.getByTestId('cert-done').filter({ hasText: `completed THE NET Incubator, ${name}, on` }).waitFor();
    await cert.getByTestId('cert-code').filter({ hasText: `Certificate ${grad.certificateCode}` }).waitFor();
    await go(`/m/${zb.slug}`);
    await tid('incubator-graduate').filter({ hasText: 'THE NET Incubator graduate' }).click();
    await page.waitForURL(/\/incubator$/);
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }
  // A number that does not exist shows nothing.
  await go('/incubator/certificate/ABCDEFGH23');
  await tid('cert-none').waitFor();
  void sess;
});

test('click test pass 1 fixes on the phone (M-01, M-03): signed out, every My Business screen shows Sign in and asks the API nothing for a business; signed in without a business, business screens say so; event rows never start with a dot', async () => {
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const screens = ['crm', 'library', 'numbers', 'profile', 'store', 'bids', 'network', 'networking', 'introductions', 'shares', 'bring-three', 'notifications', 'saved', 'incubator', 'notification-settings', 'launches', 'collaborations'];
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  const bad = []; const crashes = [];
  g.on('request', r => { if (/businessId=(undefined|null)|\/(undefined|null)(\/|\?|$)/.test(r.url())) bad.push(r.url()); });
  g.on('pageerror', e => crashes.push(String(e)));
  try {
    for (const s of screens) {
      await g.goto(`${APP}/business/${s}`); await g.waitForLoadState('networkidle');
      await g.getByTestId('member-gate').waitFor();
      await g.getByTestId('gate-sign-in').filter({ hasText: 'Sign in' }).waitFor();
    }
    // Click test P2-M02: the office inbox asks for sign in too, and never calls the inbox signed out.
    const inbox = []; g.on('request', r => { if (r.url().includes('/v1/admin-messages/inbox')) inbox.push(r.url()); });
    await g.goto(`${APP}/office`); await g.waitForLoadState('networkidle');
    await g.getByTestId('member-gate').waitFor();
    await g.getByTestId('gate-sign-in').filter({ hasText: 'Sign in' }).waitFor();
    assert.deepEqual(inbox, []);
    await g.goto(`${APP}/business/contact/0b6f5a9e-2a3b-4c5d-8e9f-0a1b2c3d4e5f`); await g.waitForLoadState('networkidle');
    await g.getByTestId('member-gate').waitFor();
    await g.getByTestId('gate-sign-in').click();
    await g.waitForURL(/\/sign-in$/);
    // Settings stays open signed out (language and sign in).
    await g.goto(`${APP}/business/settings`); await g.waitForLoadState('networkidle');
    assert.equal(await g.getByTestId('member-gate').count(), 0);
  } finally { await gctx.close(); }
  assert.deepEqual(bad, []);
  assert.deepEqual(crashes, []);

  // Signed in without a business.
  const u = await ok('POST', '/v1/auth/register', { body: { email: `nobiz-${fx.tag}@example.org`.toLowerCase().replace(/[^a-z0-9@.-]/g, ''), password: PASSWORD, displayName: 'Eta Owner', client: 'mobile' } });
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), u.token);
  try {
    for (const s of ['crm', 'store', 'bids', 'shares']) {
      await go(`/business/${s}`);
      await tid('gate-no-business').waitFor();
    }
    await go('/business/notifications');
    assert.equal(await tid('member-gate').count(), 0);
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), token); }

  // Event rows: where, then the host, joined without a leading dot.
  await go('/events');
  await tid('event-row-where').first().waitFor();
  for (const x of await tid('event-row-where').allTextContents()) assert.ok(!/^\s*·/.test(x), `row starts with a dot: ${x}`);
});

test('reworked sponsor program on the phone (website RR-190, RR-192, RR-193): a visitor reads the sponsor page with the office package and asks for a conversation, a member opens to sponsor introductions and answers two, the sponsor sees its manager, sends feedback and the accepted introduction, and the month report shows the program rows', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const admin = fx.admin.token; const a = fx.a; const b = fx.b; const c = fx.c;
  const pkgName = `Program ${fx.tag}`.slice(0, 60);
  await ok('POST', '/v1/spotlight/sponsors/tiers', { token: admin, body: { key: 'mpg' + fx.tag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20), name: pkgName, kind: 'program', fits: 'Companies backing new owners',
    activeLimit: 3, categoryExclusive: true, placements: ['Home page', 'Events'], introsPerQuarter: 4, speakingSeats: 1, spotlightInterviews: 2, benefits: [`Name on the Incubator ${fx.tag}`] } });
  const tiers = (await ok('GET', '/v1/spotlight/sponsors/tiers')).tiers;
  const mine = tiers.find(x => x.name === pkgName);
  const facts = await ok('GET', '/v1/spotlight/sponsors/facts');
  const current = (await ok('GET', '/v1/spotlight/sponsors/current')).sponsors;

  // A visitor with no session: Discover opens the sponsor page, which matches the API, and the conversation request reaches the office.
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage(); const gid = (id) => g.getByTestId(id);
  try {
    await g.goto(`${APP}/discover`); await g.waitForLoadState('networkidle');
    await gid('discover-sponsors').click();
    await gid('sponsors-page').waitFor();
    await g.getByText('Sponsor the network where businesses grow each other').waitFor();
    const shown = [facts.memberBusinesses, facts.industries, facts.networkEvents, facts.spotlightFeatures, facts.reportedCents].filter(n => n > 0).length;
    assert.equal(await gid('sp-fact').count(), shown);
    if (facts.memberBusinesses > 0) { const f0 = (await gid('sp-fact').first().innerText()).split('\n').map(x => x.trim()).filter(Boolean); assert.deepEqual(f0, [String(facts.memberBusinesses), 'member businesses']); }
    assert.equal(await gid('sp-reason').count(), 5);
    await gid('sp-reason').filter({ hasText: 'You have a person, not a portal' }).waitFor();
    assert.equal(await gid('sp-package').count(), tiers.length);
    const card = gid('sp-package').filter({ hasText: pkgName });
    assert.equal(await card.getByTestId('sp-price').innerText(), 'Price on request');
    await card.getByText('Fits: Companies backing new owners').waitFor();
    assert.deepEqual(await card.getByTestId('sp-line').allInnerTexts(), ['• One sponsor per business category', '• 2 Spotlight interviews a year', '• One speaking or panel seat a year',
      '• Up to 4 introductions a quarter with members who said yes to them', '• Shown in: Home page, Events', `• Name on the Incubator ${fx.tag}`, '• Monthly sponsor report']);
    assert.equal(await card.getByTestId('sp-spots').innerText(), mine.spotsLeft == null ? 'Open' : mine.spotsLeft === 1 ? '1 spot open' : `${mine.spotsLeft} spots open`);
    assert.equal(mine.spotsLeft, 3);
    assert.equal(await gid('sp-report-line').count(), 10);
    await gid('sp-report-sample').getByText('Every number comes from records on THE NET. Nothing is estimated.', { exact: false }).waitFor();
    assert.equal(await gid('sp-current-row').count(), current.length);
    if (!current.length) await gid('sp-founding').waitFor();
    assert.equal(await gid('sp-step').count(), 5);
    assert.equal(await gid('sp-send').isDisabled(), true);
    await gid('sp-company').fill(`Acme Lending ${fx.tag}`);
    await gid('sp-name').fill('Dana Reyes');
    await gid('sp-email').fill('dana@example.com');
    await gid('sp-interest').filter({ hasText: pkgName }).click();
    await gid('sp-message').fill('Backing the Incubator next year.');
    await gid('sp-send').click();
    await gid('sp-sent').filter({ hasText: 'Thanks. The sponsorship office has your request and will reach out.' }).waitFor();
    const inq = (await ok('GET', '/v1/spotlight/sponsors/inquiries', { token: admin })).inquiries.find(x => x.company === `Acme Lending ${fx.tag}`);
    assert.deepEqual([inq.contactName, inq.email, inq.interest, inq.message, inq.stage], ['Dana Reyes', 'dana@example.com', pkgName, 'Backing the Incubator next year.', 'inquiry']);
    await gid('sp-start').click();
    await g.waitForURL(/sign-in/);
  } finally { await gctx.close(); }

  // Gamma becomes an active sponsor: an agreement on its approved application, accepted by its owner and activated by the office.
  const gApp = await ok('POST', '/v1/spotlight/sponsors/applications', { token: c.user.token, body: { businessId: c.business.id, tierId: mine.id } });
  const gPdf = Buffer.from('%PDF-1.4\n% ' + gApp.id + '\n%%EOF').toString('base64');
  const gDoc = await ok('POST', `/v1/sponsorship/applications/${gApp.id}/agreement`, { token: admin, body: { title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: gPdf } });
  await ok('POST', `/v1/sponsorship/applications/${gApp.id}/sign`, { token: c.user.token, body: { fullName: 'Owner Name', title: 'Owner', agreementSha256: gDoc.sha256, agree: true } });
  await ok('POST', `/v1/sponsorship/applications/${gApp.id}/decision`, { token: admin, body: { decision: 'approved', note: 'Approved' } });
  const cday = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d);
  const gAg = await ok('POST', '/v1/spotlight/sponsors/agreements', { token: admin, body: { applicationId: gApp.id, startsOn: cday(new Date()), endsOn: cday(new Date(Date.now() + 60 * 864e5)), amountCents: 0, slot: 'home', exclusive: false, terms: `Program sponsorship ${fx.tag}.`, deliverables: ['Name on the Incubator page'] } });
  await ok('POST', `/v1/spotlight/sponsors/agreements/${gAg.id}/respond`, { token: c.user.token, body: { decision: 'accept', attest: true } });
  await ok('POST', `/v1/spotlight/sponsors/agreements/${gAg.id}/activate`, { token: admin, body: { confirmed: true } });
  try {
  // Alpha says yes to sponsor introductions on the phone, accepts one from Gamma and declines a second with a note.
  const prefs = async () => ok('GET', `/v1/spotlight/sponsors/intro-prefs?businessId=${a.business.id}`, { token: a.user.token });
  await page.evaluate(x => sessionStorage.setItem('thenet.session', x), a.user.token);
  try {
    await go('/business/sponsorship');
    await tid('sp-intros').waitFor();
    assert.equal(await tid('sp-intros-status').innerText(), (await prefs()).open ? 'You are open to sponsor introductions.' : 'You are not taking sponsor introductions.');
    if (!(await prefs()).open) {
      await tid('sp-intros-toggle').filter({ hasText: 'Yes, introduce me to sponsors' }).click();
      await tid('sp-intros-status').filter({ hasText: 'You are open to sponsor introductions.' }).waitFor();
    }
    assert.equal((await prefs()).open, true);
    const one = await ok('POST', '/v1/spotlight/sponsors/introductions', { token: admin, body: { sponsorBusinessId: c.business.id, memberBusinessId: a.business.id, purpose: `Gamma insures member events ${fx.tag}` } });
    await go('/business/sponsorship');
    const row = tid('sp-intro-for-you').filter({ hasText: `Gamma insures member events ${fx.tag}` });
    await row.filter({ hasText: c.name }).waitFor();
    await row.getByTestId('sp-intro-accept').click();
    await row.getByTestId('sp-intro-state').filter({ hasText: 'Accepted' }).waitFor();
    const two = await ok('POST', '/v1/spotlight/sponsors/introductions', { token: admin, body: { sponsorBusinessId: c.business.id, memberBusinessId: a.business.id, purpose: `Second idea for the two ${fx.tag}` } });
    await go('/business/sponsorship');
    const row2 = tid('sp-intro-for-you').filter({ hasText: `Second idea for the two ${fx.tag}` });
    await row2.getByTestId('sp-intro-note').fill('Not this quarter');
    await row2.getByTestId('sp-intro-decline').click();
    await row2.getByTestId('sp-intro-state').filter({ hasText: 'Declined' }).waitFor();
    await row2.getByText('Your note: Not this quarter').waitFor();
    const list = (await prefs()).introductions;
    assert.deepEqual([list.find(x => x.id === one.id).status, list.find(x => x.id === two.id).status, list.find(x => x.id === two.id).declineNote], ['accepted', 'declined', 'Not this quarter']);
  } finally { await page.evaluate(x => sessionStorage.setItem('thenet.session', x), token); }

  // Gamma, the active sponsor: its manager, the half-year feedback form and the introduction Alpha accepted.
  const rel = () => ok('GET', `/v1/spotlight/sponsors/my-relationship?businessId=${c.business.id}`, { token: c.user.token });
  assert.equal((await rel()).active, true);
  await ok('PUT', `/v1/spotlight/sponsors/${c.business.id}/manager`, { token: admin, body: { managerId: fx.admin.id } });
  const r1 = await rel();
  await page.evaluate(x => sessionStorage.setItem('thenet.session', x), c.user.token);
  try {
  await go('/business/sponsorship');
  await tid('sp-mine').waitFor();
  assert.equal(await tid('sp-mine-manager').innerText(), `Your sponsor manager is ${r1.manager}. Reach them through the network office.`);
  const [y, h] = r1.period.split('-H');
  const half = `${h === '1' ? 'January to June' : 'July to December'} ${y}`;
  if (r1.feedbackDue) {
    await tid('sp-feedback').getByText(`How is the sponsorship going? (${half})`).waitFor();
    assert.equal(await tid('sp-feedback-send').isDisabled(), true);
    await tid('sp-goals-partly').click();
    await tid('sp-most').fill('The Spotlight interview');
    await tid('sp-feedback-send').click();
    await tid('sp-mine-msg').filter({ hasText: 'Thank you. Your feedback went to your sponsor manager.' }).waitFor();
  }
  await tid('sp-feedback-done').filter({ hasText: `Feedback sent for ${half}. Thank you.` }).waitFor();
  const r2 = await rel();
  assert.equal(r2.feedbackDue, false);
  assert.equal(r2.feedback[0].goalsMet, 'partly');
  assert.equal(await tid('sp-mine-intro').count(), r2.introductions.length);
  await tid('sp-mine-intro').filter({ hasText: `${a.name} · Gamma insures member events ${fx.tag}` }).waitFor();
  assert.equal(await tid('sp-mine-intro').filter({ hasText: `Second idea for the two ${fx.tag}` }).count(), 0, 'a declined introduction is not shown to the sponsor');

  // The monthly sponsor report on Governance, Ads: the program rows for this month, last month and the year to date, as the API gives them.
    const rep = await ok('GET', `/v1/governance/ads/report?businessId=${c.business.id}`, { token: c.user.token });
    assert.ok(rep.program && rep.priorMonth && rep.yearToDate);
    await go('/business/governance?tab=ads');
    const P = tid('sponsor-program-results');
    await P.waitFor();
    const mon = (m) => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const cols = [rep, rep.priorMonth, rep.yearToDate]; const heads = [mon(rep.month), mon(rep.priorMonth.month), 'Year to date'];
    const val = { Seen: x => x.totals.impressions, Clicks: x => x.totals.clicks, 'Questions from placements': x => x.totals.inquiries, 'Sponsor page visits': x => x.totals.sponsorPageVisits,
      'Member offers claimed': x => x.program.offersClaimed, 'THE NET events that named you': x => x.program.sponsoredEvents, 'Sign-ups at those events': x => x.program.eventRegistrations,
      'Check-ins at those events': x => x.program.eventCheckIns, 'Introductions proposed': x => x.program.introductionsProposed, 'Introductions members accepted': x => x.program.acceptedIntroductions,
      'Business members reported doing with you': x => x.program.memberReportedCents == null ? 'Shown once 3 members report' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: x.program.memberReportedCents % 100 === 0 ? 0 : 2 }).format(x.program.memberReportedCents / 100),
      'Package deliverables done': x => `${x.program.deliverablesDone} of ${x.program.deliverablesTotal}` };
    const rows = await P.getByTestId('spr-row').all();
    assert.equal(rows.length, 12);
    for (const [i, l] of Object.keys(val).entries()) {
      assert.equal(await rows[i].locator('div').first().innerText(), l);
      assert.equal(await rows[i].getByTestId('spr-values').innerText(), cols.map((x, k) => `${heads[k]}: ${val[l](x)}`).join(' · '));
    }
  } finally { await page.evaluate(x => sessionStorage.setItem('thenet.session', x), token); }
  } finally {
    await call('POST', `/v1/spotlight/sponsors/agreements/${gAg.id}/end`, { token: admin, body: { reason: 'End of the phone test' } });
    await call('POST', `/v1/sponsorship/applications/${gApp.id}/decision`, { token: admin, body: { decision: 'ended', note: 'Term over' } });
  }
});

test('click test fixes from the website on the phone (website RR-194, click test M-04, M-05, M-07): the members-only events line for visitors, the event place without blanks, the Academy catalog with For members, the calendar line, Not offered on THE NET in the automations catalog, and the ticket line that says Free', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const a = fx.a;
  // A members-only event with a street address and no venue name.
  const start = new Date(Date.now() + 9 * 864e5); const end = new Date(start.getTime() + 2 * 3600e3);
  const title = `Members breakfast ${fx.tag}`;
  const ev = await ok('POST', '/v1/events', { token: a.user.token, body: { organizerBusinessId: a.business.id, kind: 'networking', title, description: 'Members meet before work.',
    startsAt: start.toISOString(), endsAt: end.toISOString(), timeZone: 'America/Chicago', address: '200 Elm St, Dallas, TX', visibility: 'members', guestEligibility: 'members_only' } });
  await ok('POST', `/v1/events/${ev.id}/publish`, { token: a.user.token });
  const r = await call('POST', `/v1/events/${ev.id}/review`, { token: fx.admin.token, body: { decision: 'approve', reason: 'Approved for the mobile test run' } });
  assert.ok(r.status < 300 || r.status === 409 || r.status === 400, `review ${r.status}`);
  const count = (await ok('GET', '/v1/events/members-only-count')).count;
  assert.ok(count >= 1);
  const catalog = (await ok('GET', '/v1/classroom/catalog')).courses;
  const shortCat = (await ok('GET', '/v1/crm/workflow-catalog', { token })).triggers.filter(x => x.status === 'not_offered');
  // Website RR-202 marks every trigger tied to members' own sales Not offered on THE NET, the two order triggers among them.
  assert.ok(['payment.order', 'payment.order_form'].every(k => shortCat.some(x => x.key === k)));

  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage(); const gid = (id) => g.getByTestId(id);
  try {
    // Events: the visitor reads the members-only count, never the title.
    await g.goto(`${APP}/events`); await g.waitForLoadState('networkidle');
    const line = count === 1 ? 'One more event coming up is open to members only. Members see it on the Events page after signing in.'
      : `${count} more events coming up are open to members only. Members see them on the Events page after signing in.`;
    assert.equal((await gid('members-only-events').innerText()).trim(), line);
    assert.equal(await g.getByText(title).count(), 0);
    await gid('members-only-join').filter({ hasText: 'Join THE NET' }).waitFor();
    await g.goto(`${APP}/`); await g.waitForLoadState('networkidle');
    assert.equal((await gid('members-only-events').innerText()).trim(), line);
    // Community: the calendar line.
    await g.goto(`${APP}/community`); await g.waitForLoadState('networkidle');
    await gid('cy-feature').filter({ hasText: 'THE NET events you can sign up for, and member events you can co-host or reach the host about.' }).waitFor();
    assert.equal(await g.getByText('one-tap RSVP', { exact: false }).count(), 0);
    // Academy: every published course, members-only ones marked For members with the sign-in line, free ones Take this course.
    await g.goto(`${APP}/academy`); await g.waitForLoadState('networkidle');
    assert.equal(await gid('ac-course').count(), catalog.length);
    assert.equal(await gid('course-members').count(), catalog.filter(c => c.access !== 'free').length);
    for (const c of catalog.slice(0, 6)) {
      const card = gid('ac-course').filter({ hasText: c.title }).first();
      assert.equal(await card.getByTestId('ac-course-take').innerText(), c.access === 'free' ? 'Take this course' : 'Members sign in to take it');
      assert.ok((await card.getByTestId('ac-course-teacher').innerText()).endsWith(c.lessons === 1 ? ' · 1 lesson' : ` · ${c.lessons} lessons`));
    }
  } finally { await gctx.close(); }

  // Signed in: no members-only line, and the new event's row reads the street address, then the host, with no blank between dots.
  await go('/events');
  await tid('event-card').filter({ hasText: title }).getByTestId('event-row-where').filter({ hasText: `200 Elm St, Dallas, TX · ${a.name}` }).waitFor();
  assert.equal(await tid('members-only-events').count(), 0);
  // M-07: THE NET event's ticket line says Free and the seats left, as the API gives them.
  const d = await ok('GET', `/v1/events/${fx.eventId}`, { token });
  await go(`/events/${fx.eventId}`);
  assert.deepEqual(await tid('ticket-type').allInnerTexts(), d.tickets.map(x => [x.name, x.priceCents ? `$${x.priceCents / 100}` : 'Free', x.remaining != null ? `${x.remaining} left` : '', x.membersOnly ? 'Members only' : ''].filter(Boolean).join(' · ')));
  assert.equal(await tid('ticket-type').filter({ hasText: ' · 0' }).count(), 0);
  // M-05: the automations catalog names each trigger the API marks not offered Not offered on THE NET, with the API's note.
  await go('/business/workflows');
  await tid('wf-cat-triggers-row').filter({ hasText: 'Not offered on THE NET' }).first().waitFor();
  assert.equal(await tid('wf-cat-triggers-row').filter({ hasText: 'Not offered on THE NET' }).count(), shortCat.length);
  for (const x of shortCat) await tid('wf-cat-triggers-row').filter({ hasText: `${x.ghl}` }).filter({ hasText: x.note }).first().waitFor();
  // Sponsor terms: the status line follows the applications and terms the API gives (Beta's sponsorship ends earlier in a full run).
  const apps = (await ok('GET', `/v1/spotlight/sponsors/applications?businessId=${fx.b.business.id}`, { token })).applications;
  await go('/business/sponsorship');
  await tid('sx-how').or(tid('sx-application')).first().waitFor();
  if (!apps.some(x => x.status === 'approved' || x.status === 'ended')) assert.equal(await tid('sponsor-live-status').count(), 0);
  else {
    const terms = (await ok('GET', `/v1/spotlight/sponsors/agreements?businessId=${fx.b.business.id}`, { token })).agreements;
    const live = apps.some(x => x.status === 'approved');
    await tid('sponsor-live-status').filter({ hasText: live && terms.length && !terms.some(g => g.status === 'active') ? 'Your sponsorship is not showing publicly right now: your latest terms are not active.'
      : live ? 'Your sponsorship is live on the Sponsors page.' : 'Your sponsorship is not showing publicly right now.' }).waitFor();
  }
});

test('program underwriting and save messages on the phone (website RR-196, RR-197): the Incubator, the Workforce page and an Academy category name the underwriter while a term runs, the sponsor reads Programs you underwrite with the term report, and a refused field is named', async () => {
  const c = fx.c; const admin = fx.admin.token;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const ends = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  const long = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(ends + 'T12:00:00Z'));
  const cat = (await ok('GET', '/v1/classroom/catalog')).courses[0].category;
  const terms = [];
  try {
    for (const program of ['incubator', 'workforce', 'academy']) {
      const r = await ok('POST', '/v1/spotlight/sponsors/underwritings', { token: admin, body: { businessId: c.business.id, program, ...(program === 'academy' ? { academyCategory: cat } : {}), startsOn: today, endsOn: ends } });
      terms.push(r.underwriting.id);
    }
    const pub = (await ok('GET', '/v1/spotlight/sponsors/underwriters')).underwriters;
    assert.equal(pub.filter(u => u.name === c.name).length, 3);
    // A visitor reads the line on each program page; the name opens the sponsor's member page.
    const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
    const g = await gctx.newPage();
    try {
      const line = async (path, what) => {
        await g.goto(APP + path); await g.waitForLoadState('networkidle');
        const l = g.getByTestId('program-underwriter').filter({ hasText: c.name });
        await l.waitFor();
        assert.equal((await l.innerText()).trim(), `${what} is underwritten by ${c.name} through ${long}.`);
        return l;
      };
      await line('/incubator', 'The Incubator');
      await line('/workforce', 'The Tax Credit Workforce program');
      await g.goto(APP + '/academy'); await g.waitForLoadState('networkidle');
      const al = g.getByTestId('program-underwriter').filter({ hasText: c.name });
      await al.waitFor();
      assert.match((await al.innerText()).trim(), new RegExp(`^The .+ category is underwritten by ${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} through ${long}\\.$`));
      assert.equal(await g.getByTestId('program-underwriter').count(), 1);
      await al.getByTestId('program-underwriter-name').click();
      await g.waitForURL(new RegExp(`/m/${c.business.slug}$`));
    } finally { await gctx.close(); }
    // Gamma's owner reads Programs you underwrite, each term with its report counted from THE NET records.
    const back = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
    await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), c.user.token);
    try {
      await go('/business/sponsorship');
      await tid('uw-mine').getByText('Programs you underwrite').waitFor();
      await tid('uw-mine').getByText('The program page names you while each term runs. Here is what the program did, counted from THE NET records.').waitFor();
      assert.equal(await tid('uw-term').count(), 3);
      const inc = tid('uw-term').filter({ hasText: 'Incubator ·' });
      await inc.getByText(/ · Active$/).waitFor();
      const rep = (await ok('GET', `/v1/spotlight/sponsors/underwritings/${terms[0]}/report`, { token: c.user.token })).report;
      await inc.getByTestId('uw-report').getByText(/^So far this term \(.+\), counted from THE NET records:$/).waitFor();
      assert.equal(await inc.getByTestId('uw-measure').count(), Object.keys(rep.measures).length);
      await inc.getByTestId('uw-measure').filter({ hasText: `Incubator applications: ${rep.measures.applications}` }).waitFor();
      await tid('uw-term').filter({ hasText: 'Tax Credit Workforce ·' }).getByTestId('uw-measure').filter({ hasText: 'Hiring partner organizations listed now:' }).waitFor();
      await tid('uw-term').filter({ hasText: 'Academy: ' }).getByTestId('uw-measure').filter({ hasText: 'Published courses in the category:' }).waitFor();
    } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), back); }
    // The signed-in member, whose business has no term, sees no panel.
    await go('/business/sponsorship');
    await tid('sponsorship').waitFor();
    assert.equal(await tid('uw-mine').count(), 0);
    // A field the API refuses is named in words.
    await go('/business/crm');
    await tid('crm-add-open').click();
    await tid('contact-first').fill('Field check');
    await tid('contact-email').fill('not an email');
    await tid('contact-save').click();
    await tid('crm-result').getByText('Some fields are missing or invalid. Check these: email.').waitFor();
  } finally {
    for (const id of terms) await call('POST', `/v1/spotlight/sponsors/underwritings/${id}/withdraw`, { token: admin });
  }
});

test('CRM conversation inbox on the phone (website RR-203): from a conversation the member links it to a CRM contact, reads the conversation as a participant, keeps a private team note, changes the status, and finds the link again from the contact page', async () => {
  const b = fx.b, a = fx.a;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const first = `Inbox ${fx.tag.slice(0, 12)}`;
  const ct = (await ok('POST', `/v1/crm/${b.business.id}/contacts`, { token: me, body: { firstName: first, lastName: 'Peer', allowDuplicate: true } })).contact;
  const conv = (await ok('POST', '/v1/messages/conversations', { token: me, body: { memberIds: [a.user.id] } })).id;
  const said = `Can we talk about the spring event ${fx.tag}`;
  await ok('POST', `/v1/messages/conversations/${conv}/messages`, { token: a.user.token, body: { body: said } });
  // From the conversation, the link opens the inbox for this conversation.
  await go(`/conversation/${conv}`);
  await tid('link-to-crm').getByText('Link this conversation to a CRM contact and keep team notes').click();
  await page.waitForURL(/\/business\/crm\?tab=inbox&conversation=/);
  await tid('crm-inbox').getByText('Link a member conversation you are in to one of your CRM contacts, then keep private team notes on it. Only the people in the conversation can read or send its messages. Team notes stay inside your CRM and are never sent to anyone.').waitFor();
  await tid('ib-search').fill(first);
  await tid('ib-search-go').click();
  await tid('ib-option').filter({ hasText: `${first} Peer` }).click();
  assert.equal(await tid('ib-link').isDisabled(), true);
  await tid('ib-confirm').getByText('This is the right contact. I understand my team sees my notes, not the messages.').click();
  await tid('ib-link').click();
  await tid('ib-result').getByText('Conversation linked.').waitFor();
  const threads = (await ok('GET', `/v1/crm/${b.business.id}/inbox?contactId=${ct.id}`, { token: me })).threads;
  assert.equal(threads.length, 1);
  assert.equal(threads[0].conversationId, conv);
  const th = threads[0].id;
  // The member is in the conversation, so it shows with Them for the other person.
  await tid('inbox-detail').getByText(`${first} Peer`).first().waitFor();
  await tid('ib-message').filter({ hasText: `Them: ${said}` }).waitFor();
  // A private team note: saved in the CRM, never in the conversation.
  const noteText = `Wants a co-host slot ${fx.tag}`;
  await tid('ib-note-body').fill(noteText);
  await tid('ib-save-note').click();
  await tid('ib-result').getByText('Team note saved.').waitFor();
  await tid('ib-note').filter({ hasText: noteText }).getByText(/^You · /).waitFor();
  const det = await ok('GET', `/v1/crm/${b.business.id}/inbox/${th}`, { token: me });
  assert.deepEqual(det.notes.map(n => n.body), [noteText]);
  const msgs = (await ok('GET', `/v1/messages/conversations/${conv}/messages?limit=100`, { token: a.user.token })).messages;
  assert.ok(!msgs.some(m => (m.body ?? '').includes(noteText)));
  // Status: Waiting, then Archived, which closes the note box.
  await tid('ib-status-pending').click();
  await tid('ib-save-status').click();
  await tid('ib-result').getByText('Saved.').waitFor();
  await tid('inbox-thread').filter({ hasText: `${first} Peer` }).getByText(/1 team note · .+ · Waiting$/).waitFor();
  assert.equal((await ok('GET', `/v1/crm/${b.business.id}/inbox/${th}`, { token: me })).thread.status, 'pending');
  await tid('ib-status-archived').click();
  await tid('ib-save-status').click();
  await tid('ib-archived').getByText('This conversation is archived. Set the status back to Open to add notes.').waitFor();
  assert.equal(await tid('ib-note-body').count(), 0);
  // From the contact page, the link shows this contact's linked conversations.
  await go(`/business/contact/${ct.id}`);
  await tid('contact-inbox').getByText('Linked conversations and team notes').click();
  await page.waitForURL(/\/business\/crm\?tab=inbox&inboxContact=/);
  await tid('inbox-thread').first().waitFor();
  assert.equal(await tid('inbox-thread').count(), 1);
  await tid('ib-filter-archived').click();
  await tid('inbox-thread').filter({ hasText: 'Archived' }).waitFor();
});

test('testimonial requests on the phone (website RR-204): from a CRM contact the member makes a one-time link, the person opens it on THE NET, writes a testimonial with consent, the link then says thank you, and the contact shows it under review', async () => {
  const b = fx.b;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const first = `Rae ${fx.tag.slice(0, 10)}`;
  const ct = (await ok('POST', `/v1/crm/${b.business.id}/contacts`, { token: me, body: { firstName: first, lastName: 'Customer', allowDuplicate: true } })).contact;
  await go(`/business/contact/${ct.id}`);
  const box = tid('testimonial-request');
  await box.getByText(`Make a one-time link to a THE NET page where ${first} Customer can write a few words about your business and agree to show them. The link works for 30 days. THE NET reviews every testimonial before it appears on your page.`).waitFor();
  assert.equal(await box.getByTestId('testimonial-request-row').count(), 0);
  await tid('tq-make').click();
  const shown = await tid('testimonial-link').innerText();
  assert.match(shown, new RegExp(`^Send this link to ${first} Customer, by your own email or text: https?://\\S+/testimonial/[A-Za-z0-9_-]{24,64}\\nIt is shown only now. Make a new one if you lose it.$`));
  const link = shown.match(/https?:\/\/\S+\/testimonial\/([A-Za-z0-9_-]{24,64})/);
  const token = link[1];
  await box.getByTestId('testimonial-request-row').filter({ hasText: 'Waiting for them' }).waitFor();
  const reqs = (await ok('GET', `/v1/crm/${b.business.id}/contacts/${ct.id}/testimonial-requests`, { token: me })).requests;
  assert.deepEqual(reqs.map(r => r.status), ['waiting']);
  // The person opens the link on THE NET with no account.
  const gctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  const g = await gctx.newPage();
  const gt = (id) => g.getByTestId(id);
  try {
    await g.goto(`${APP}/testimonial/${token}`); await g.waitForLoadState('networkidle');
    await g.getByText(`Share a few words about ${b.name}`).waitFor();
    await g.getByText('What you write here can appear on their page on THE NET, with the name you give. THE NET reads every testimonial before it shows.').waitFor();
    assert.deepEqual((await g.locator('[data-testid^="tq-rel-"]').allInnerTexts()).map(x => x.trim()), ['I am a customer', 'I am a client', 'We work together as partners', 'Something else']);
    await gt('tq-name').fill('Rae C.');
    await gt('tq-rel-customer').click();
    await gt('tq-body').fill(`They fixed our books in a week ${fx.tag}`);
    assert.equal(await gt('tq-submit').isDisabled(), true);
    await gt('tq-consent').getByText(`${b.name} and THE NET may show what I wrote, with my name, on ${b.name}'s page on THE NET.`).click();
    await gt('tq-submit').click();
    await gt('tq-thanks').getByText(`${b.name} will see your words once THE NET has reviewed them.`).waitFor();
    // The link is used now: opening it again says thank you, and a made-up link is not available.
    await g.goto(`${APP}/testimonial/${token}`); await g.waitForLoadState('networkidle');
    await gt('tq-thanks').waitFor();
    await g.goto(`${APP}/testimonial/${'x'.repeat(30)}`); await g.waitForLoadState('networkidle');
    await gt('tq-unavailable').waitFor();
  } finally { await gctx.close(); }
  // The testimonial waits for THE NET's review, and the contact shows it.
  await go(`/business/contact/${ct.id}`);
  await tid('testimonial-request').getByTestId('testimonial-request-row').filter({ hasText: 'Received, THE NET is reviewing it' }).waitFor();
  assert.deepEqual((await ok('GET', `/v1/crm/${b.business.id}/contacts/${ct.id}/testimonial-requests`, { token: me })).requests.map(r => r.status), ['in_review']);
});

test('meeting board for an event on the phone (website RR-206): the host starts the private board, a registered guest sends an offer with consent, the note lands in Offers with the guest name, the host turns it into a CRM follow-up for a lead with a Central due time, completes it, and archives the board', async () => {
  const a = fx.a;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const start = new Date(Date.now() + 9 * 864e5);
  const ev = (await ok('POST', '/v1/events', { token: a.user.token, body: { organizerBusinessId: a.business.id, kind: 'networking', title: `Board night ${fx.tag}`, startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Alpha Yard', address: '1 Oak St, Dallas, TX' } }));
  await asNet(ev.id, 20);
  await ok('POST', `/v1/events/${ev.id}/publish`, { token: a.user.token });
  // Beta registers. With no board yet there is nothing to send.
  await go(`/events/${ev.id}`);
  await tid('rsvp').waitFor(); if (await tid('policy-accept').count()) await tid('policy-accept').click();
  await tid('rsvp').click();
  await tid('rsvp-status').waitFor();
  assert.equal(await tid('meeting-contribute').count(), 0);
  // Alpha, the host, starts the board from the host screen.
  const info = await ok('GET', `/v1/ecosystem/whiteboards/event/${ev.id}`, { token: a.user.token });
  assert.equal(info.host, true, JSON.stringify(info));
  let boardId;
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    await go(`/business/host/${ev.id}`);
    await tid('meeting-board').getByText('A private board for your team to plan this event and capture what came out of it. Registered guests can send you an offer, a need or an idea, and it lands here. Turn any note into a follow-up task in your CRM.').waitFor();
    await tid('meeting-board-start').click();
    await page.waitForURL(/\/business\/whiteboard\?id=/);
    boardId = new URL(page.url()).searchParams.get('id');
    await tid('wb-col-offers').waitFor(); await tid('wb-col-needs').waitFor();
    await go(`/business/host/${ev.id}`);
    await tid('meeting-board-open').waitFor();
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me); }
  // Beta sends an offer; Send stays off until the consent is ticked.
  await go(`/events/${ev.id}`);
  const mc = tid('meeting-contribute');
  await mc.getByText("The host sees your note and your name on their private meeting board. You won't see the board or anyone else's notes.").waitFor();
  const offer = `We can bring the sound system ${fx.tag}`;
  await tid('mc-kind-offers').click();
  await tid('mc-body').fill(offer);
  assert.equal(await tid('mc-send').isDisabled(), true);
  await tid('mc-share').getByText('Share this note and my name with the host').click();
  await tid('mc-send').click();
  await tid('mc-result').getByText('Sent. The host sees your note on their meeting board.').waitFor();
  assert.equal((await call('GET', `/v1/ecosystem/whiteboards/${boardId}`, { token: me })).status >= 400, true, 'the guest cannot open the board');
  // Alpha reads the offer with Beta's name and turns it into a CRM follow-up.
  const due = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + 3 * 864e5));
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    await go(`/business/whiteboard?id=${boardId}`);
    const st = tid('wb-col-offers').getByTestId('wb-sticky').filter({ hasText: offer });
    await st.filter({ hasText: fx.b.user.name }).waitFor();
    await st.getByTestId('wb-fu-open').click();
    assert.equal(await st.getByTestId('wb-fu-title').inputValue(), offer);
    await st.getByTestId('wb-fu-lead').filter({ hasText: a.user.name }).click();
    await st.getByTestId('wb-fu-date').fill(due);
    await st.getByTestId('wb-fu-time').fill('10:30');
    await st.getByTestId('wb-fu-assign').click();
    await tid('wb-msg').getByText('Follow-up assigned. The lead gets a notice.').waitFor();
    const doing = tid('wb-col-doing').getByTestId('wb-sticky').filter({ hasText: offer });
    await doing.getByTestId('note-followup-status').getByText('CRM follow-up: Open').waitFor();
    await doing.getByTestId('note-followup-status').getByText(new RegExp(`^Lead: ${a.user.name} · Due .+10:30`)).waitFor();
    assert.equal(await doing.getByTestId('wb-move').count(), 0);
    const b = (await ok('GET', `/v1/ecosystem/whiteboards/${boardId}`, { token: a.user.token }));
    const fu = b.notes.find(n => n.body === offer).followup;
    const task = (await ok('GET', `/v1/crm/${a.business.id}/tasks?status=open`, { token: a.user.token })).tasks.find(x => x.id === fu.id);
    assert.equal(task.title, offer);
    assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(task.dueAt)).replace(',', ''), `${due} 10:30`);
    await doing.getByTestId('wb-fu-complete').click();
    // Completing the CRM task moves the note to Done.
    await tid('wb-col-done').getByTestId('wb-sticky').filter({ hasText: offer }).getByTestId('note-followup-status').getByText('CRM follow-up: Done').waitFor();
    assert.equal(await tid('wb-col-done').getByTestId('wb-fu-complete').count(), 0);
    // Original event link, then archive closes contributions.
    await tid('wb-event').getByText('Original event').waitFor();
    await tid('wb-archive').getByText('Archive board and close contributions').click();
    await tid('wb-archived').getByText('This board is archived. Existing CRM follow-ups remain available.').waitFor();
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me); }
  await go(`/events/${ev.id}`);
  await tid('rsvp-status').waitFor();
  assert.equal(await tid('meeting-contribute').count(), 0);
});

test('collaboration invitations on the phone (website RR-208): a member business invites another to work on something with a role and a Central deadline, the other suggests changes, the first accepts, and either can end it', async () => {
  const a = fx.a;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const central = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d);
  const long = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const due = central(new Date(Date.now() + 6 * 864e5)), due2 = central(new Date(Date.now() + 9 * 864e5));
  const work = `Joint pricing workshop ${fx.tag}`;
  await go('/business');
  await tid('menu-collaborations').getByText('Invite a member business to work with you on something').click();
  await page.waitForURL(/\/business\/collaborations/);
  await tid('clb-line').getByText('Ask another member business to work with you on something: a joint workshop, a shared offer, a project. Say what the work is, the role you want them to play and a deadline. They can accept, decline or suggest changes.').waitFor();
  await tid('clb-private').getByText('Only your two businesses see this. Their owners and managers get a notice. Either business can end it later.').waitFor();
  await tid('clb-biz-search').fill(a.name);
  await tid('clb-biz-search-go').click();
  await tid('clb-biz-pick').filter({ hasText: a.name }).first().click();
  await tid('clb-purpose').fill(work);
  await tid('clb-role').fill('Co-presenter');
  await tid('clb-date').fill(due);
  await tid('clb-time').fill('17:00');
  await tid('clb-send').click();
  await tid('clb-msg').getByText('Invitation sent. Their owners and managers get a notice.').waitFor();
  const mine = tid('connection').filter({ hasText: work });
  await mine.getByText('Waiting for an answer').waitFor();
  await mine.getByTestId('connection-role').getByText('Role you asked them to play: Co-presenter').waitFor();
  await mine.getByTestId('connection-deadline').getByText(`Deadline: ${long(due)}, 5:00 PM Central`).waitFor();
  await mine.getByTestId('connection-waiting').getByText(`Waiting for ${a.name} to answer.`).waitFor();
  assert.equal(await mine.getByTestId('connection-accept').count(), 0);
  const list = (await ok('GET', `/v1/connections/${fx.b.business.id}`, { token: me })).connections;
  const c = list.find(x => x.purpose === work);
  assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(c.deadline)).replace(',', ''), `${due} 17:00`);
  // Alpha reads the invitation and suggests a new role and deadline.
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    await go('/business/collaborations');
    const theirs = tid('connection').filter({ hasText: work });
    await theirs.getByTestId('connection-role').getByText('Role they asked you to play: Co-presenter').waitFor();
    // Website RR-213: Withdraw is only for the side whose proposal is waiting.
    assert.equal(await theirs.getByTestId('connection-revoke').count(), 0);
    await theirs.getByTestId('connection-counter').click();
    await theirs.getByTestId('counter-role').fill('Host and co-presenter');
    await theirs.getByTestId('counter-date').fill(due2);
    await theirs.getByTestId('counter-time').fill('09:30');
    await theirs.getByTestId('counter-send').click();
    await tid('clb-msg').getByText('Your changes were sent. They decide next.').waitFor();
    await theirs.getByTestId('connection-waiting').getByText(`Waiting for ${fx.b.name} to answer.`).waitFor();
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me); }
  // Beta accepts the changes, then ends the collaboration.
  await go('/business/collaborations');
  await mine.getByTestId('connection-deadline').getByText(`Deadline: ${long(due2)}, 9:30 AM Central`).waitFor();
  await mine.getByTestId('connection-role').getByText('Role you asked them to play: Host and co-presenter').waitFor();
  await mine.getByTestId('connection-accept').click();
  await tid('clb-msg').getByText('Accepted. You are now working together on this.').waitFor();
  await mine.getByText('Working together').waitFor();
  await mine.getByTestId('connection-next').getByText(`Next, message ${a.name} or open a collaboration room to plan it together.`).waitFor();
  await mine.getByTestId('connection-room').getByText('open a collaboration room').click();
  await page.waitForURL(/\/business\/rooms/);
  await go('/business/collaborations');
  await mine.getByTestId('connection-message').getByText(`message ${a.name}`).click();
  await page.waitForURL(/\/conversation\//);
  await go('/business/collaborations');
  await mine.getByTestId('connection-revoke').getByText('End this collaboration').click();
  await mine.getByText('Ended').waitFor();
  assert.equal(await mine.getByTestId('connection-revoke').count(), 0);
  await tid('clb-empty').getByText('No open invitations yet.').waitFor();
});

test('business launches on the phone (website RR-207): the member requests an anniversary with a package and a Central window, THE NET team schedules it with an ambassador, the member makes the linked member event draft, the ambassador accepts, and the member cancels with a reason', async () => {
  const a = fx.a;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + 12 * 864e5));
  const title = `Ten years of Beta ${fx.tag}`;
  await go('/business');
  await tid('menu-launches').getByText('Request a grand opening, ribbon cutting or anniversary').click();
  await page.waitForURL(/\/business\/launches/);
  await tid('lch-line').getByText('Request a grand opening, ribbon cutting or anniversary. THE NET team will review the requested package and confirm availability. A request is not a booking or purchase.').waitFor();
  await tid('lch-pkg-line').getByText('Network launch: Request an event listing, ambassador participation and member promotion review.').waitFor();
  await tid('lch-kind-anniversary').getByText('Anniversary').click();
  await tid('lch-pkg-showcase').click();
  await tid('lch-title').fill(title);
  await tid('lch-address').fill('2 Elm St, Dallas, TX');
  await tid('lch-date').fill(day);
  await tid('lch-start').fill('10:00');
  await tid('lch-end').fill('12:00');
  await tid('lch-details').fill('Ribbon and a short welcome.');
  await tid('lch-submit').click();
  await tid('lch-msg').getByText('Launch request sent. THE NET team will review it and confirm availability.').waitFor();
  const card = tid('launch-request').filter({ hasText: title });
  await card.getByText('Submitted').waitFor();
  await card.getByText(`${fx.b.name} · Anniversary · Business showcase`).waitFor();
  await card.getByTestId('launch-requested').getByText(/^Requested: .+10:00 AM Central to .+12:00 PM Central$/).waitFor();
  const r = (await ok('GET', '/v1/events/launches', { token: me })).requests.find(x => x.title === title);
  assert.equal(r.kind, 'anniversary'); assert.equal(r.packageKey, 'showcase');
  // THE NET team schedules it on the website office with Alpha as ambassador.
  await ok('POST', `/v1/events/launches/${r.id}/action`, { token: fx.admin.token, body: { action: 'schedule', revision: r.revision, scheduledStart: r.preferredStart, scheduledEnd: r.preferredEnd, ambassadorId: a.user.id, note: 'Team confirmed.' } });
  await go('/business/launches');
  await card.getByText('Scheduled').waitFor();
  await card.getByTestId('launch-staff').getByText(/^Staff calendar: .+10:00 AM Central to .+12:00 PM Central$/).waitFor();
  await card.getByTestId('launch-ambassador').getByText(`Ambassador: ${a.user.name} (Pending)`).waitFor();
  await card.getByTestId('launch-coordinator').waitFor();
  assert.equal(await card.getByTestId('launch-amb-accept').count(), 0);
  await card.getByTestId('launch-create-event').getByText('Create linked event draft').click();
  await tid('lch-msg').getByText('Linked event draft created.').waitFor();
  await card.getByText('The draft is a member event: post it, invite members and add co-hosts in Events. Guests contact you to attend.').waitFor();
  const r2 = (await ok('GET', '/v1/events/launches', { token: me })).requests.find(x => x.id === r.id);
  const ev = await ok('GET', `/v1/events/${r2.eventId}`, { token: me });
  assert.equal((ev.event ?? ev).kind, 'anniversary');
  // Alpha, the ambassador, accepts the assignment.
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    await go('/business/launches');
    const amb = tid('launch-request').filter({ hasText: title });
    await amb.getByTestId('launch-amb-accept').getByText('Accept assignment').click();
    await tid('lch-msg').getByText('Assignment accepted.').waitFor();
    await amb.getByTestId('launch-ambassador').getByText(`Ambassador: ${a.user.name} (Accepted)`).waitFor();
    assert.equal(await amb.getByTestId('launch-cancel').count(), 0);
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me); }
  // Beta opens the linked draft, then cancels with a reason.
  await go('/business/launches');
  await card.getByTestId('launch-event').click();
  await page.waitForURL(new RegExp(`/business/host/${r2.eventId}`));
  await go('/business/launches');
  await card.getByTestId('launch-cancel').click();
  await card.getByTestId('launch-cancel-reason').fill('Moving the date to spring.');
  await card.getByTestId('launch-cancel-send').click();
  await tid('lch-msg').getByText('Launch request canceled.').waitFor();
  await card.getByText('Canceled').waitFor();
  await card.getByTestId('launch-note').getByText('Moving the date to spring.').waitFor();
  // The member event kind list on Post an event now has Anniversary.
  await go('/business/hosting');
  await tid('host-open').click();
  await tid('host-kind-anniversary').getByText('Anniversary').waitFor();
});

test('event recap on the phone (website RR-210): after the event ends the host adds a photo from the business media library with a caption and the rights box, a member sees it on the event page, a visitor does not, and the host withdraws it with a reason', async () => {
  const a = fx.a;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const OWN = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const start = new Date(Date.now() + 4 * 864e5);
  const ev = await ok('POST', '/v1/events', { token: a.user.token, body: { organizerBusinessId: a.business.id, kind: 'workshop', title: `Recap night ${fx.tag}`, startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Alpha Yard', address: '1 Oak St, Dallas, TX' } });
  await ok('POST', `/v1/events/${ev.id}/publish`, { token: a.user.token });
  const file = `team-photo-${fx.tag.toLowerCase().replace(/[^a-z0-9]/g, '')}.png`;
  execFileSync('psql', [OWN, '-qtAX', '-c', `insert into media_assets (uploaded_by, business_id, kind, mime_type, byte_size, storage_key, status, visibility, original_name)
    values ('${a.user.id}', '${a.business.id}', 'image', 'image/png', 10, 'test/${file}', 'ready', 'members', '${file}'); update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id = '${ev.id}'`]);
  const caption = `Our team at the workshop ${fx.tag}`;
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    await go(`/business/host/${ev.id}`);
    const rc = tid('event-recap');
    await rc.getByText('Event recap').waitFor();
    await tid('recap-empty').getByText('No recap photos or videos yet.').waitFor();
    await tid('recap-add-line').getByText('Only files in your business media library that are ready and have the same audience as this event (members only) are listed.').waitFor();
    await tid('recap-file').filter({ hasText: file }).click();
    await tid('recap-caption-field').fill(caption);
    assert.equal(await tid('recap-add-go').isDisabled(), true);
    await tid('recap-rights').getByText('I have the rights and the permission of the people shown to share this with the event audience.').click();
    await tid('recap-add-go').getByText('Add photo').click();
    await tid('recap-msg').getByText('Added to the event recap.').waitFor();
    await tid('recap-item').filter({ hasText: caption }).waitFor();
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me); }
  const rec = await ok('GET', `/v1/events/${ev.id}/recap`, { token: me });
  assert.deepEqual(rec.assets.map(x => [x.caption, x.state, x.confirmed]), [[caption, 'visible', true]]);
  // Beta, a member, sees the recap on the event page without the add box.
  await go(`/events/${ev.id}`);
  await tid('event-recap').getByTestId('recap-item').filter({ hasText: caption }).waitFor();
  assert.equal(await tid('recap-add').count(), 0);
  assert.equal(await tid('recap-withdraw').count(), 0);
  // A visitor does not see a members-only recap.
  const vctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  try {
    const v = await vctx.newPage();
    await v.goto(`${APP}/events/${ev.id}`); await v.waitForLoadState('networkidle');
    assert.equal(await v.getByTestId('event-recap').count(), 0);
  } finally { await vctx.close(); }
  // Alpha withdraws it with a reason; the host sees the state and reason, members no longer see the recap.
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    await go(`/business/host/${ev.id}`);
    const item = tid('recap-item').filter({ hasText: caption });
    await item.getByTestId('recap-withdraw').click();
    await item.getByTestId('recap-withdraw-reason').fill('Wrong photo for this event.');
    await item.getByTestId('recap-withdraw-send').click();
    await tid('recap-msg').getByText('Withdrawn from the event recap.').waitFor();
    await item.getByText('Withdrawn by the host').waitFor();
    await item.getByTestId('recap-reason').getByText('Reason: Wrong photo for this event.').waitFor();
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me); }
  await go(`/events/${ev.id}`);
  await page.getByText(`Recap night ${fx.tag}`).first().waitFor();
  assert.equal(await tid('event-recap').count(), 0);
});

test('verification center on the phone (website RR-211): the owner asks for an identity check by sighting, THE NET checks it and the company registration, the owner asks to verify the business with the attestation and can withdraw the request', async () => {
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const adm = fx.admin.token; const b = fx.b.business;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const msg = (text) => tid('gov-msg').filter({ hasText: text }).waitFor();
  await go('/business/governance?tab=credentials');
  const bv = tid('business-verification');
  await bv.getByText('Business verification').waitFor();
  await tid('bv-first').getByText('First get your identity and your company registration checked. Then you can ask to verify the business.').waitFor();
  const idf = tid('identity-form');
  await idf.getByText('Someone at THE NET outside your business will see you and your ID in person or on a video call. Nothing about your ID is stored here.').waitFor();
  await tid('id-issuer').fill(`Texas DPS ${fx.tag}`);
  await tid('id-jurisdiction').fill('Texas');
  await tid('id-scope').fill('Owner');
  await tid('id-send').getByText('Ask for an identity check').click();
  await msg('Saved.');
  const idc = tid('credential').filter({ hasText: `Texas DPS ${fx.tag}` });
  await idc.filter({ hasText: 'Representative identity' }).filter({ hasText: 'Waiting for review' }).waitFor();
  assert.equal(await idc.getByTestId('credential-number').count(), 0);
  const list = (await ok('GET', `/v1/governance/credentials?businessId=${b.id}`, { token: me })).credentials;
  const id = list.find(c => c.issuer === `Texas DPS ${fx.tag}`);
  assert.deepEqual([id.kind, id.numberLast4, id.verifyUrl, id.showOnProfile, id.hasEvidence], ['Representative identity', null, null, false, false]);
  // The office refuses a document review for an identity, then checks it by sighting, and checks a company registration.
  const bad = await call('POST', `/v1/governance/credentials/${id.id}/review`, { token: adm, body: { decision: 'verified', method: 'document_review', note: 'Looked at the document.' } });
  assert.equal(bad.status >= 400, true);
  await ok('POST', `/v1/governance/credentials/${id.id}/review`, { token: adm, body: { decision: 'verified', method: 'identity_sighting', note: 'Saw the owner and the ID on a video call.' } });
  const reg = await ok('POST', '/v1/governance/credentials', { token: me, body: { businessId: b.id, kind: 'Company registration', issuer: `Texas Secretary of State ${fx.tag}`, jurisdiction: 'Texas', scope: 'Limited liability company', showOnProfile: false } });
  await ok('POST', `/v1/governance/credentials/${reg.id}/review`, { token: adm, body: { decision: 'verified', method: 'issuer_lookup', note: 'Found the filing on the state lookup.' } });
  await go('/business/governance?tab=credentials');
  await idc.getByTestId('credential-method').getByText('How it was checked: Seen in person or on a video call').waitFor();
  await tid('bv-identity').filter({ hasText: `Texas DPS ${fx.tag}, through ` }).click();
  await tid('bv-registration').filter({ hasText: `Texas Secretary of State ${fx.tag}, through ` }).click();
  assert.equal(await tid('bv-send').isDisabled(), true);
  await tid('bv-attest').getByText('The legal name on file and my authority to act for the business are correct.').click();
  await tid('bv-send').getByText('Ask to verify the business').click();
  await msg('Saved.');
  const rq = tid('business-verification-request');
  await rq.getByText('Waiting for review').first().waitFor();
  await rq.getByText(`Representative identity: current. Texas DPS ${fx.tag}. Seen in person or on a video call`).waitFor();
  await rq.getByText(`Company registration: current. Texas Secretary of State ${fx.tag}, Texas`).waitFor();
  assert.equal(await tid('bv-send').count(), 0);
  const v = await ok('GET', `/v1/governance/business-verification?businessId=${b.id}`, { token: me });
  assert.deepEqual([v.business.status, v.requests[0].status], ['pending', 'submitted']);
  await tid('bv-withdraw').getByText('Withdraw the request').click();
  await msg('Saved.');
  await rq.getByText('Withdrawn').first().waitFor();
  await bv.getByText('Not verified').first().waitFor();
  // Website RR-221 (click test P3-W06): once THE NET verifies the business, the request is hidden until the last 30 days of the check.
  await tid('bv-identity').filter({ hasText: `Texas DPS ${fx.tag}, through ` }).click();
  await tid('bv-registration').filter({ hasText: `Texas Secretary of State ${fx.tag}, through ` }).click();
  await tid('bv-attest').click();
  await tid('bv-send').click();
  await msg('Saved.');
  const again = (await ok('GET', `/v1/governance/business-verification?businessId=${b.id}`, { token: me })).requests.find(r => r.status === 'submitted');
  await ok('POST', `/v1/governance/business-verification/${again.id}/review`, { token: adm, body: { decision: 'verified', note: 'Checked both records against the state lookup.' } });
  const vv = await ok('GET', `/v1/governance/business-verification?businessId=${b.id}`, { token: me });
  assert.equal(vv.business.status, 'verified'); assert.equal(vv.business.canAsk, false);
  await go('/business/governance?tab=credentials');
  await tid('verification-renew-later').getByText(`You can ask to renew the check from ${vv.business.renewFrom}, 30 days before it ends.`).waitFor();
  assert.equal(await tid('bv-send').count(), 0);
  assert.equal(await tid('bv-first').count(), 0);
  assert.equal((await call('POST', '/v1/governance/business-verification', { token: me, body: { businessId: b.id, identityCredentialId: id.id, registrationCredentialId: reg.id, attest: true } })).json.error, 'already_verified');
  // Leave no checked credentials behind for later tests.
  for (const c of [id.id, reg.id]) await ok('POST', `/v1/governance/credentials/${c}/withdraw`, { token: me, body: {} });
});

test('click test pass 2 fixes on the phone (website RR-213, RR-214): ended events say so and close invites, edits and new co-hosts; a visitor opening a members-only post is asked to sign in or join; an approved testimonial shows on a member page without a showcase page', async () => {
  const a = fx.a, c = fx.c;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const OWN = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const mk = async (title) => {
    const start = new Date(Date.now() + 5 * 864e5);
    const ev = await ok('POST', '/v1/events', { token: a.user.token, body: { organizerBusinessId: a.business.id, kind: 'networking', title, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Alpha Yard', address: '1 Oak St, Dallas, TX' } });
    return ev.id;
  };
  const member = await mk(`Ended member night ${fx.tag}`);
  const net = await mk(`Ended network night ${fx.tag}`); await asNet(net, 20);
  for (const id of [member, net]) await ok('POST', `/v1/events/${id}/publish`, { token: a.user.token });
  execFileSync('psql', [OWN, '-qtAX', '-c', `update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id in ('${member}', '${net}')`]);
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    await go(`/business/host/${member}`);
    await tid('event-status').getByText('Ended. This event is over. You can add photos and videos from it below.').waitFor();
    await page.getByText('Ended. It stays on the events calendar and your page as a past event.').first().waitFor();
    await page.getByText('Invites are closed because the event has ended.').first().waitFor();
    await page.getByText('No co-hosts on this event.').first().waitFor();
    await tid('invite-closed').getByText('This event has ended, so invites are closed.').waitFor();
    for (const x of ['host-invites', 'ep-invite', 'edit-details']) assert.equal(await tid(x).count(), 0, x);
    await go(`/business/host/${net}`);
    await tid('event-status').getByText('Ended. Sign-up and invites are closed. Add photos and videos and follow up below.').waitFor();
    await page.getByText('Ended. Sign-up is closed.').first().waitFor();
    await page.getByText('Invites are closed because the event has ended.').first().waitFor();
    await page.getByText('No partner businesses on this event.').first().waitFor();
    assert.equal(await tid('host-invites').count(), 0);
    assert.equal(await tid('ep-invite').count(), 0);
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me); }
  // A members-only post, opened by a visitor.
  const text = `Members only note ${fx.tag}`;
  const post = await ok('POST', '/v1/social/posts', { token: c.user.token, body: { kind: 'announcement', body: text, visibility: 'members', businessId: c.business.id, action: 'publish' } });
  const vctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  try {
    const v = await vctx.newPage();
    await v.goto(`${APP}/social/p/${post.id}`); await v.waitForLoadState('networkidle');
    const box = v.getByTestId('post-members-only');
    await box.getByText('This post is for members').waitFor();
    await box.getByText('Posts in THE NET Social that a member shared with members only are open to signed-in members.').waitFor();
    await v.getByTestId('post-join').getByText('Join THE NET').waitFor();
    assert.ok(!(await v.content()).includes(text));
    await v.getByTestId('post-sign-in').getByText('Sign in').click();
    await v.waitForURL(/\/sign-in$/);
  } finally { await vctx.close(); }
  await go(`/social/p/${post.id}`);
  await page.getByText(text).first().waitFor();
  assert.equal(await tid('post-members-only').count(), 0);
  // Gamma's approved testimonial shows on its member page even with no showcase page.
  const words = `Gamma fixed our walk-in cooler the same day ${fx.tag}`;
  const tm = await ok('POST', `/v1/pages/${c.business.id}/testimonials`, { token: c.user.token, body: { giverName: `Lee Park ${fx.tag}`, relationship: 'customer', body: words, consentEvidence: 'Email from the customer saying we may share it.', receivedAt: '2026-12-10' } });
  await go(`/m/${c.business.slug}`);
  await page.getByText(c.name).first().waitFor();
  assert.equal(await tid('story-testimonial').filter({ hasText: words }).count(), 0, 'pending testimonials stay off the page');
  await ok('POST', `/v1/pages/testimonials/${tm.id}/review`, { token: fx.admin.token, body: { decision: 'approved' } });
  await go(`/m/${c.business.slug}`);
  await tid('story-testimonial').filter({ hasText: words }).filter({ hasText: `Lee Park ${fx.tag}, customer` }).waitFor();
});

test('waiting messages on the phone CRM marketing tab (website RR-216): the business sees its waiting messages and why, with the line that nothing has gone out; another business cannot read them', async () => {
  const a = fx.a;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const OWN = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const tag = fx.tag.toLowerCase().replace(/[^a-z0-9]/g, '');
  const ct = await ok('POST', `/v1/crm/${a.business.id}/contacts`, { token: a.user.token, body: { firstName: 'Rae', lastName: `Waiting ${fx.tag}`, email: `rae-${tag}@example.org`, allowDuplicate: true } });
  execFileSync('psql', [OWN, '-qtAX', '-c', `insert into outbound_messages(business_id, crm_contact_id, channel, to_address, template_key, body_text, dedupe_key) values ('${a.business.id}', '${ct.contact.id}', 'email', 'rae-${tag}@example.org', 'crm_campaign', 'Hello', 'phone-readiness-${tag}')`]);
  const api = await ok('GET', `/v1/crm/${a.business.id}/marketing/delivery-readiness`, { token: a.user.token });
  assert.equal(api.externalDeliveryEnabled, false);
  assert.ok(api.counts.length >= 1);
  const words = { ready_for_provider: 'Ready', blocked: 'Stopped', deferred: 'Waiting', not_checked: 'Not checked yet' };
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    await go('/business/crm?tab=marketing');
    const panel = tid('message-readiness');
    await panel.getByText('Waiting messages').waitFor();
    await panel.getByText('THE NET is not connected to an email or text sending service yet, so nothing here has gone out. This shows what would happen to each waiting message once one is connected.').waitFor();
    const rows = panel.getByTestId('readiness-row');
    assert.equal(await rows.count(), api.counts.length);
    for (const c of api.counts) await rows.filter({ hasText: `${words[c.disposition]} · Messages: ${c.total}` }).first().waitFor();
    assert.ok(!(await panel.innerText()).includes('_'), 'no reason codes shown');
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me); }
  assert.equal((await call('GET', `/v1/crm/${a.business.id}/marketing/delivery-readiness`, { token: me })).status, 403);
});

test('click test P2-M03 on the phone: an ended THE NET event shows no Register button, no follow-up box and no invite answer buttons, and (website RR-228) no calendar file or tickets, says whether the member was registered or checked in, and links to the events calendar', async () => {
  const a = fx.a, b = fx.b;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const OWN = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const start = new Date(Date.now() + 6 * 864e5);
  const ev = await ok('POST', '/v1/events', { token: a.user.token, body: { organizerBusinessId: a.business.id, kind: 'networking', title: `Ended mixer ${fx.tag}`, description: 'Used by the P2-M03 test.',
    startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 2 * 3600e3).toISOString(), timeZone: 'America/Chicago', venueName: 'Alpha Yard', address: '1 Oak St, Dallas, TX' } });
  await asNet(ev.id, 30);
  await ok('POST', `/v1/events/${ev.id}/publish`, { token: a.user.token });
  await ok('POST', `/v1/events/${ev.id}/invites`, { token: a.user.token, body: { audience: 'selected', userIds: [b.user.id] } });
  // Before it ends, the member sees the sign-up block and the invite.
  await go(`/events/${ev.id}`);
  await tid('rsvp').waitFor();
  await tid('followup-consent').first().waitFor();
  await tid('event-invite').waitFor();
  assert.equal(await tid('event-ended').count(), 0);
  await tid('add-calendar').waitFor();
  execFileSync('psql', [OWN, '-qtAX', '-c', `update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id = '${ev.id}'`]);
  await go(`/events/${ev.id}`);
  await tid('event-ended').getByText('The event has ended.').waitFor();
  for (const x of ['rsvp', 'followup-consent', 'policy-accept', 'cancel-policy', 'event-invite', 'event-invite-going', 'invite-followup', 'add-calendar', 'ticket-type']) assert.equal(await tid(x).count(), 0, x);
  await page.getByText(`Ended mixer ${fx.tag}`).first().waitFor();
  // Website RR-228 (full audit A-W02): the notice tells a registered member what they did and points to the events calendar.
  assert.equal((await tid('event-ended').textContent()).trim(), "The event has ended. See what's coming up on the events calendar.");
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  execFileSync('psql', [OWN, '-qtAX', '-c', `update events set starts_at = now() + interval '1 day', ends_at = now() + interval '1 day 2 hours' where id = '${ev.id}'`]);
  await ok('POST', `/v1/events/${ev.id}/register`, { token, body: { quantity: 1, policyAccepted: true } });
  execFileSync('psql', [OWN, '-qtAX', '-c', `update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id = '${ev.id}'`]);
  await go(`/events/${ev.id}`);
  await tid('event-ended').waitFor();
  assert.equal((await tid('event-ended').textContent()).trim(), "The event has ended. You were registered. See what's coming up on the events calendar.");
  assert.equal(await tid('rsvp-status').count(), 0, 'the registered line is in the ended notice');
  execFileSync('psql', [OWN, '-qtAX', '-c', `update event_registrations set checked_in_at = now() - interval '2 hours' where event_id = '${ev.id}' and user_id = '${b.user.id}'`]);
  await go(`/events/${ev.id}`);
  await tid('event-ended').getByText('You were checked in.', { exact: false }).waitFor();
  await tid('event-ended-calendar').click();
  await page.waitForURL(/\/events(\?|$)/);
});

test('Spotlight wording on the phone (website RR-217): the owner reads the headline and story before it runs, approves the exact wording after the interview consent, and can take the approval back', async () => {
  const b = fx.b;
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 3 + Math.floor(Math.random() * 20)); const month = d.toISOString().slice(0, 7);
  const iv = (await ok('POST', '/v1/spotlight/interviews', { token, body: { businessId: b.business.id, preferredMonth: month, topics: `Our story ${fx.tag}` } })).id;
  await ok('POST', `/v1/spotlight/interviews/${iv}`, { token: fx.admin.token, body: { action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' } });
  await ok('POST', `/v1/spotlight/interviews/${iv}`, { token: fx.admin.token, body: { action: 'recorded' } });
  const headline = `Beta keeps Dallas building ${fx.tag}`; const story = `A family business that has served Dallas homes for years ${fx.tag}.`;
  const f = (await ok('POST', '/v1/spotlight/features', { token: fx.admin.token, body: { month, businessId: b.business.id, interviewId: iv, headline, story, allowMultiple: true } })).id;
  await go('/business/interviews');
  const item = tid('my-spotlight-item').filter({ hasText: headline });
  await tid('my-spotlight').getByText('Read the headline and story THE NET wrote about your business.', { exact: false }).waitFor();
  await item.getByText(story).waitFor();
  assert.match(await item.textContent(), /Being written/);
  await item.getByTestId('spw-approve').click();
  await tid('iv-msg').getByText('Approve the recorded interview first.').waitFor();
  await ok('POST', `/v1/spotlight/interviews/${iv}`, { token, body: { action: 'consent' } });
  assert.equal((await call('POST', `/v1/spotlight/features/${f}/status`, { token: fx.admin.token, body: { action: 'approve' } })).json.error, 'wording_approval_required');
  await item.getByTestId('spw-approve').click();
  await tid('iv-msg').getByText('Approved. THE NET can now schedule your Spotlight with this wording.').waitFor();
  await item.getByTestId('spw-take-back').waitFor();
  assert.match(await item.textContent(), /Approved by you, waiting for THE NET to schedule it/);
  const mine = await ok('GET', `/v1/spotlight/features/mine?businessId=${b.business.id}`, { token });
  assert.equal(mine.features.find(x => x.id === f).wordingApproved, true);
  await item.getByTestId('spw-take-back').click();
  await tid('iv-msg').getByText('Approval taken back. Your Spotlight will not run until you approve its wording again.').waitFor();
  await item.getByTestId('spw-approve').waitFor();
  assert.equal((await ok('GET', `/v1/spotlight/features/mine?businessId=${b.business.id}`, { token })).features.find(x => x.id === f).wordingApproved, false);
  // A business that is not the featured one cannot read it.
  assert.equal((await call('GET', `/v1/spotlight/features/mine?businessId=${b.business.id}`, { token: fx.c.user.token })).status, 403);
  // Website RR-221 (click test P3-M01): sent for approval, it waits for the owner, not for THE NET.
  await ok('POST', `/v1/spotlight/features/${f}/status`, { token: fx.admin.token, body: { action: 'submit' } });
  await go('/business/interviews');
  assert.match(await tid('my-spotlight-item').filter({ hasText: headline }).textContent(), /Waiting for your approval/);
  await ok('POST', `/v1/spotlight/features/${f}/status`, { token: fx.admin.token, body: { action: 'withdraw' } });
});

test('member business link on a phone CRM contact (website RR-218): an owner links a contact to a member business by hand, never by name or email, and can remove only that hand-made link', async () => {
  const b = fx.b, c = fx.c;
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const base = `/v1/crm/${b.business.id}`;
  const ct = (await ok('POST', `${base}/contacts`, { token, body: { firstName: 'Linda', lastName: `Link ${fx.tag}`, email: `linda-${fx.tag}@example.org`, allowDuplicate: true } })).contact;
  assert.equal(ct.manualMemberLink, false);
  await go(`/business/contact/${ct.id}`);
  const box = tid('contact-member-link');
  await box.getByText('If this person runs or works for a member business, link the contact to it. THE NET never guesses this from a name or email.').waitFor();
  await box.getByTestId('mlk-q').fill(`zzz-no-member-${fx.tag}`); await box.getByTestId('mlk-find').click();
  await box.getByTestId('mlk-none').getByText('No member business matches that name.').waitFor();
  await box.getByTestId('mlk-q').fill(b.name); await box.getByTestId('mlk-find').click();
  await page.waitForTimeout(800);
  assert.equal(await box.getByTestId('member-link-option').filter({ hasText: b.name }).count(), 0, 'own business is not offered');
  await box.getByTestId('mlk-q').fill(c.name); await box.getByTestId('mlk-find').click();
  await box.getByTestId('member-link-option').filter({ hasText: c.name }).first().getByTestId('mlk-link').click();
  await box.getByTestId('mlk-msg').getByText('Linked to the member business.').waitFor();
  await box.getByTestId('mlk-business').getByText(c.name).waitFor();
  assert.match(await box.getByTestId('mlk-with').textContent(), new RegExp(`This contact is with ${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\. Your team linked it by hand\\.`));
  let got = (await ok('GET', `${base}/contacts/${ct.id}`, { token })).contact;
  assert.equal(got.linkedBusinessId, c.business.id); assert.equal(got.manualMemberLink, true);
  assert.equal((await call('PUT', `${base}/contacts/${ct.id}/member-link`, { token, body: { memberBusinessId: fx.a.business.id } })).json.error, 'member_link_exists');
  await box.getByTestId('mlk-remove').click();
  await box.getByTestId('mlk-msg').getByText('Link removed.').waitFor();
  await box.getByTestId('mlk-q').waitFor();
  got = (await ok('GET', `${base}/contacts/${ct.id}`, { token })).contact;
  assert.equal(got.linkedBusinessId, null); assert.equal(got.manualMemberLink, false);
  assert.equal((await call('PUT', `${base}/contacts/${ct.id}/member-link`, { token, body: { memberBusinessId: b.business.id } })).json.error, 'own_business');
});

test('local rooms on the phone (website RR-219): a member sees local rooms for their own city first, finds a city, and opens a local room that needs a city', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const name = `Local owners ${fx.tag}`;
  await go('/business/rooms');
  await tid('rooms').getByText('Industry rooms, local rooms for your city and project rooms for members working together, plus your monthly pairings.').waitFor();
  // An earlier test can give the member's businesses other cities, so the expected line comes from the API's myCities.
  const cities = (await call('GET', '/v1/spotlight/rooms', { token })).json.myCities;
  assert.ok(cities.length, 'the fixture business has a city'); const city = cities[0];
  await tid('local-rooms-line').getByText(`Rooms for business owners in one city. Your businesses are in ${cities.join(', ')}.`).waitFor();
  await tid('local-city').fill(`Nowhere ${fx.tag}`); await tid('local-city-show').click();
  await tid('local-rooms-none').getByText(`No local room for Nowhere ${fx.tag} yet. Open one below.`).waitFor();
  await tid('local-city-all').click();
  await tid('local-city-all').waitFor({ state: 'detached' });
  await tid('room-name').fill(name); await tid('room-kind-local').click();
  await tid('room-form').getByText('Any member can join (leave unchecked for a private room you invite members into)').waitFor();
  await tid('room-create').click();
  await tid('rooms-msg').getByText('Name the city for a local room.').waitFor();
  await tid('room-city').fill(city); await tid('room-create').click();
  await page.waitForURL(/\/business\/room\//);
  const list = (await call('GET', `/v1/spotlight/rooms?city=${encodeURIComponent(city.toLowerCase())}`, { token })).json;
  const room = list.rooms.find(r => r.name === name);
  assert.ok(room, 'the city filter lists the new room'); assert.equal(room.kind, 'local'); assert.equal(room.city, city); assert.equal(room.nearMe, true);
  assert.equal(room.openToJoin, false, 'click test P3-M02: a room is private unless the member chooses Any member can join');
  assert.equal((await call('POST', '/v1/spotlight/rooms', { token, body: { name: `No city ${fx.tag}`, kind: 'local' } })).json.error, 'city_required');
  await go('/business/rooms');
  const row = tid('local-room').filter({ hasText: name });
  await row.getByText(`${city} · 1 member`).waitFor();
  assert.match(await row.textContent(), /Your city/i);
  await tid('local-city').fill(city.toLowerCase()); await tid('local-city-show').click();
  await tid('local-city-all').waitFor();
  await tid('local-room').filter({ hasText: name }).waitFor();
  // The filtered list loads after Show, so wait for it before counting.
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="room-row"]')].every(e => !/Project/.test(e.textContent ?? '')), null, { timeout: 15000 }).catch(() => {});
  assert.equal(await tid('room-row').filter({ hasText: 'Project' }).count(), 0, 'the city filter lists only local rooms');
});

test('completed collaborations on the phone (website RR-222): an accepted collaboration is marked done with what came of it, both businesses see it as done, and the completed count goes up', async () => {
  const a = fx.a;
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const pad = n => String(n).padStart(2, '0'); const d = new Date(Date.now() + 15 * 864e5);
  const deadline = new Date(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T17:00:00Z`).toISOString();
  const work = `Shared booth at the expo ${fx.tag}`;
  const made = await ok('POST', `/v1/connections/${fx.b.business.id}`, { token: me, body: { recipientId: a.business.id, purpose: work, role: 'Booth partner', deadline } });
  const id = made.id ?? made.connection?.id ?? (await ok('GET', `/v1/connections/${fx.b.business.id}`, { token: me })).connections.find(x => x.purpose === work).id;
  const rev = (await ok('GET', `/v1/connections/${a.business.id}`, { token: a.user.token })).connections.find(x => x.id === id).revision;
  await ok('POST', `/v1/connections/${a.business.id}/${id}`, { token: a.user.token, body: { revision: rev, action: 'accept' } });
  const before = (await ok('GET', `/v1/connections/${fx.b.business.id}`, { token: me })).completed;
  const countLine = n => n === 1 ? '1 collaboration done with other members.' : `${n} collaborations done with other members.`;
  const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
  await go('/business/collaborations');
  await tid('collab-completed-count').getByText(countLine(before)).waitFor();
  const card = tid('connection').filter({ hasText: work });
  await card.getByText('Working together').waitFor();
  await card.getByTestId('connection-complete-open').getByText('Mark this collaboration done').click();
  await card.getByTestId('connection-outcome').fill('Three new customers from the booth');
  await card.getByTestId('connection-complete-send').getByText('Mark done').click();
  await tid('clb-msg').getByText('Marked done. It counts as a completed collaboration for both businesses.').waitFor();
  await tid('collab-completed-count').getByText(countLine(before + 1)).waitFor();
  await card.getByText('Done', { exact: true }).waitFor();
  await card.getByTestId('connection-done').getByText(`You marked it done on ${today}. What came of it: Three new customers from the booth`).waitFor();
  assert.equal(await card.getByTestId('connection-complete-open').count(), 0);
  const row = (await ok('GET', `/v1/connections/${fx.b.business.id}`, { token: me })).connections.find(x => x.id === id);
  assert.deepEqual([row.status, row.outcome, row.completedByMe], ['completed', 'Three new customers from the booth', true]);
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    await go('/business/collaborations');
    await tid('connection').filter({ hasText: work }).getByTestId('connection-done').getByText(`${fx.b.name} marked it done on ${today}. What came of it: Three new customers from the booth`).waitFor();
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me); }
});

test('sponsorship includes membership on the phone (website RR-223): a company that has not paid dues is pointed to sponsoring, opens the sponsor screen and applies, an active sponsorship shows the membership it includes with no dues, cancel or level controls (website RR-226), and the public sponsor page says the package includes membership', async () => {
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const DB = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const tierName = `Sponsor Pack ${fx.tag}`;
  const tier = await ok('POST', '/v1/spotlight/sponsors/tiers', { token: fx.admin.token, body: { key: 'mspm' + fx.tag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20), name: tierName, priceCents: 90000, interval: 'year', benefits: ['Logo on the home page'] } });
  const u = await ok('POST', '/v1/auth/register', { body: { email: `sponsorco-${fx.tag}@example.org`.toLowerCase().replace(/[^a-z0-9@.-]/g, ''), password: PASSWORD, displayName: 'Theta Owner', client: 'mobile' } });
  const ind = Number(execFileSync('psql', [DB, '-qtAX', '-c', `select id from industries where slug = 'construction'`]).toString().trim());
  const nb = await ok('POST', '/v1/businesses', { token: u.token, body: { legalName: `Theta Builders ${fx.tag} LLC`, displayName: `Theta Builders ${fx.tag}`, primaryIndustryId: ind, city: 'Dallas', region: 'TX', servicesText: 'Building for Dallas businesses' } });
  await ok('POST', '/v1/membership/applications', { token: u.token, body: { businessId: nb.id, attest: true } });
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), u.token);
  let ag = null;
  try {
    await go('/business');
    await tid('pay-sponsor-instead').getByText('Joining as a sponsor? Every sponsor package includes membership, so you can skip this step and apply to sponsor instead.').waitFor();
    await tid('menu-sponsorship').waitFor();
    await tid('pay-sponsor-go').click();
    await page.waitForURL(/\/business\/sponsorship/);
    assert.equal(await tid('member-tool-closed').count(), 0);
    await tid('sx-membership-included').getByText('Every sponsor package includes a paid membership for your business, for as long as the sponsorship runs.').waitFor();
    await tid('sx-tier-pick').filter({ hasText: tierName }).click();
    await tid('sx-apply-send').click();
    await page.getByText('Your application was sent to the network office.').first().waitFor();
    const apps = (await ok('GET', `/v1/spotlight/sponsors/applications?businessId=${nb.id}`, { token: u.token })).applications.filter(x => x.tier === tierName);
    assert.equal(apps.length, 1, 'the unpaid company applied to sponsor');
    // Website RR-226 (click P4-M03): once the sponsorship is active, Settings says the membership comes with it and offers no dues, cancel or level controls.
    const cday = dt => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(dt);
    const endsOn = cday(new Date(Date.now() + 90 * 864e5));
    const pdf = Buffer.from('%PDF-1.4\n% ' + apps[0].id + '\n%%EOF').toString('base64');
    const doc = await ok('POST', `/v1/sponsorship/applications/${apps[0].id}/agreement`, { token: fx.admin.token, body: { title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf } });
    await ok('POST', `/v1/sponsorship/applications/${apps[0].id}/sign`, { token: u.token, body: { fullName: 'Theta Owner', title: 'Owner', agreementSha256: doc.sha256, agree: true } });
    await ok('POST', `/v1/sponsorship/applications/${apps[0].id}/decision`, { token: fx.admin.token, body: { decision: 'approved', note: 'Approved' } });
    ag = await ok('POST', '/v1/spotlight/sponsors/agreements', { token: fx.admin.token, body: { applicationId: apps[0].id, startsOn: cday(new Date()), endsOn, amountCents: 0, slot: 'newsletter', exclusive: false, terms: `Newsletter recognition ${fx.tag}.`, deliverables: ['Name in the newsletter'] } });
    await ok('POST', `/v1/spotlight/sponsors/agreements/${ag.id}/respond`, { token: u.token, body: { decision: 'accept', attest: true } });
    await ok('POST', `/v1/spotlight/sponsors/agreements/${ag.id}/activate`, { token: fx.admin.token, body: { confirmed: true } });
    const st = (await ok('GET', `/v1/membership/status?businessId=${nb.id}`, { token: u.token })).membership;
    assert.deepEqual(st.sponsorship, { tier: tierName, endsOn });
    const long = new Date(endsOn + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    await go('/business/settings');
    await tid('membership-sponsored').getByText(`Membership: Included with your ${tierName} sponsorship through ${long}`).waitFor();
    await tid('membership-sponsored-change').getByText('This membership comes with your sponsorship and ends with it. No dues are charged. To change or end it, talk with your sponsor manager or the membership office.').waitFor();
    for (const id of ['membership-cancel', 'membership-resume', 'membership-type', 'level-change-office', 'dues-renewal']) assert.equal(await tid(id).count(), 0, id);
  } finally {
    if (ag) await call('POST', `/v1/spotlight/sponsors/agreements/${ag.id}/end`, { token: fx.admin.token, body: { reason: 'End of the phone test' } });
    await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me);
  }
  const vctx = await browser.newContext({ ...devices['iPhone 14'], locale: 'en-US' });
  try {
    const v = await vctx.newPage();
    await v.goto(`${APP}/sponsors`); await v.waitForLoadState('networkidle');
    await v.getByTestId('sp-join').getByText('Not a member yet: sign up your business').waitFor();
    await v.getByText('Sign up your business, skip the dues step (every sponsor package includes membership), choose a sponsor package in the member portal and send the application. Questions first? Use the form to talk with the sponsorship office.').waitFor();
    await v.getByTestId('sp-membership-included').getByText('Every sponsor package includes a paid membership for your business, so a company does not need to join first. Sign up your business, skip the dues step, and apply to sponsor in the portal. The membership runs as long as the sponsorship.').waitFor();
  } finally { await vctx.close(); }
});

test('monthly dues on the phone (website RR-224): a card subscription shows that dues renew on the card, canceling says it stops the renewal and refuses without card payments turned on, the type chooser is hidden, an ended membership has no Resume, a level shows who it is for, and first dues with the application are labeled in payment history', async () => {
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const biz = fx.b.business.id;
  const OWNER = process.env.OWNER_DATABASE_URL ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';
  const sql = q => execFileSync('psql', [OWNER, '-qtAX', '-c', q], { encoding: 'utf8' }).trim();
  const key = 'mdues' + fx.tag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20);
  const oldEnd = sql(`select coalesce(current_period_end::text, '') from memberships where business_id = '${biz}'`);
  const oldStatus = sql(`select status from memberships where business_id = '${biz}'`);
  let appPay = null;
  // A test-mode subscription id stands in for a card subscription; no Stripe keys are set here, so Stripe is never called.
  sql(`update memberships set stripe_subscription_id = 'sub_test_${key}', current_period_end = now() + interval '30 days' where business_id = '${biz}'`);
  const levelName = `Level Small ${fx.tag}`;
  const plan = sql(`insert into membership_plans(association_id, key, name_en, name_es, price_cents, billing_interval, active, tier_rank, who_for) select association_id, '${key}', '${levelName}', '${levelName}', 4500, 'month', true, 8, 'businesses with 1 to 5 employees' from businesses where id = '${biz}' returning id`).split('\n')[0];
  try {
    const st = (await ok('GET', `/v1/membership/status?businessId=${biz}`, { token })).membership;
    assert.deepEqual([st.onCardSubscription, st.autoRenew], [true, true]);
    const types = (await ok('GET', '/v1/membership/program', { token })).types;
    assert.equal(types.find(x => x.id === plan)?.whoFor, 'businesses with 1 to 5 employees');
    await go('/business/settings');
    await tid('dues-renewal').getByText(st.plan?.interval === 'year' ? 'Renewal: Renews automatically on your card each year' : 'Renewal: Renews automatically on your card each month').waitFor();
    await tid('membership-change').getByText('Canceling stops the automatic renewal on your card. Your membership runs to the end of the period you paid for, and your records stay available to export.').waitFor();
    // Card subscriptions change type through the card, so the chooser is hidden (the API answers subscription_in_place).
    assert.equal(await tid('membership-type').count(), 0, 'no type chooser on a card subscription');
    await tid('level-change-office').getByText('Your card renews at your current level. To move to another level, contact the membership office and they will change it for you.').waitFor();
    await tid('membership-cancel-sure').click();
    await tid('membership-cancel').click();
    await tid('membership-change-msg').getByText('Card payments are not turned on here, so the renewal cannot be changed right now.').waitFor();
    assert.equal((await ok('GET', `/v1/membership/status?businessId=${biz}`, { token })).membership.cancelAtPeriodEnd, false);
    // With the renewal stopped (as the office or Stripe would record it), the card line says so and Resume explains it turns renewal back on.
    sql(`update memberships set cancel_at_period_end = true where business_id = '${biz}'`);
    await go('/business/settings');
    await tid('dues-renewal').getByText('Renewal: Renewal stopped. No more charges after the current period.').waitFor();
    await tid('membership-change').getByText('Resume to turn the automatic renewal back on and keep your listing, story page and records active.').waitFor();
    await tid('membership-ending').getByText(/^This membership is set to end (after|at the close)/).waitFor();
    // Website RR-225: once the period is over the membership is canceled; there is nothing to resume.
    sql(`update memberships set status = 'canceled' where business_id = '${biz}'`);
    await go('/business/settings');
    await tid('membership-ended').getByText('Your membership has ended. Your records stay available to download. To come back, pay your dues again.').waitFor();
    assert.equal(await tid('membership-resume').count(), 0, 'no Resume after the membership ended');
    assert.equal(await tid('membership-ending').count(), 0, 'no set to end line after it ended');
    // Without a card subscription the chooser is back and a level shows who it is for.
    sql(`update memberships set status = '${oldStatus}', stripe_subscription_id = null, cancel_at_period_end = false where business_id = '${biz}'`);
    await go('/business/settings');
    await tid('membership-type').filter({ hasText: levelName }).click();
    await tid('membership-type-for').getByText('For businesses with 1 to 5 employees').waitFor();
    // Click test P4-M02: first dues paid with the application read as such in payment history.
    appPay = sql(`insert into payments(association_id, business_id, user_id, purpose, reference_id, description, amount_cents, status, created_at, paid_at)
      select association_id, id, '${fx.b.user.id}', 'application', id, 'Application dues ${fx.tag}', 4500, 'paid', now(), now() from businesses where id = '${biz}' returning id`).split('\n')[0];
    await go('/business/payments');
    await tid('payment').filter({ hasText: `First dues with your application: Application dues ${fx.tag}` }).filter({ hasText: 'Paid · test' }).waitFor();
  } finally {
    if (appPay) sql(`delete from payments where id = '${appPay}'`);
    sql(`update memberships set status = '${oldStatus}', stripe_subscription_id = null, cancel_at_period_end = false, canceled_at = null, current_period_end = ${oldEnd ? `'${oldEnd}'` : 'null'} where business_id = '${biz}'`);
    sql(`delete from membership_plans where id = '${plan}'`);
  }
  await go('/business/settings');
  await tid('membership-change').waitFor();
  assert.equal(await tid('dues-renewal').count(), 0, 'no card subscription, no renewal line');
});

test('Spotlight results on the phone (website RR-227): showing a Spotlight story counts a visit, and the featured business reads its visits, questions and deals won on the Interviews screen as the API reports them', async () => {
  const ok = async (m, path, o) => { const r = await call(m, path, o); assert.ok(r.status < 300, `${m} ${path} ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  const me = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const a = fx.a;
  // The page member (not on Alpha's team) opens the Spotlight stories; the phone posts one Spotlight visit for Alpha's story.
  const sent = page.waitForRequest(r => r.url().includes('/v1/pages/views') && r.method() === 'POST' && (r.postData() ?? '').includes('"spotlight"') && (r.postData() ?? '').includes(fx.spotApp));
  await go('/spotlight');
  await tid('spotlight-feature').filter({ hasText: `Alpha Roofing ${fx.tag} keeps Dallas dry` }).first().waitFor();
  const req = await sent;
  assert.deepEqual(JSON.parse(req.postData()), { kind: 'spotlight', featureId: fx.spotApp });
  const resp = await req.response();
  assert.ok(resp && resp.status() < 300, `view answered ${resp?.status()}`);
  const feats = (await ok('GET', `/v1/spotlight/features/results?businessId=${a.business.id}`, { token: a.user.token })).features;
  const f = feats.find(x => x.id === fx.spotApp);
  assert.ok(f, 'the Spotlight that ran is in the results');
  assert.ok(f.results.views >= 1 && f.results.views7 >= 1, 'the visit was counted');
  const n = (k, one, many) => k === 1 ? one : many.replace('{n}', String(k));
  const line = [`${n(f.results.views, '1 visit', '{n} visits')} (${f.results.views7} in the last 7 days)`, n(f.results.questions, '1 question', '{n} questions'),
    n(f.results.wonDeals, '1 deal won', '{n} deals won') + (f.results.wonDeals ? ` worth $${(f.results.wonValueCents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '')].join(' · ');
  // A visitor that is not on the team does not see another business's results.
  const denied = await call('GET', `/v1/spotlight/features/results?businessId=${a.business.id}`, { token: me });
  assert.equal(denied.status, 403);
  await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), a.user.token);
  try {
    await go('/business/interviews');
    await tid('spotlight-results').getByText('Visits count each visitor once a day on the website and the phone app. Your own team is not counted.', { exact: false }).waitFor();
    assert.equal(await tid('spotlight-result').count(), feats.length);
    const row = tid('spotlight-result').filter({ hasText: `${f.headline}` });
    await row.getByTestId('spotlight-result-figures').getByText(line, { exact: true }).waitFor();
    await row.getByTestId('spotlight-result-questions').click();
    await page.waitForURL(/\/business\/inquiries/);
    await tid('inq-pages').waitFor();
  } finally { await page.evaluate(tk => sessionStorage.setItem('thenet.session', tk), me); }
  // A business with no Spotlight that ran shows no results panel.
  await go('/business/interviews');
  await tid('iv-form').waitFor();
  assert.equal(await tid('spotlight-results').count(), 0);
});

test('report and block: a post, a comment and a business page are reported to the moderators, and blocking hides the member', async () => {
  // Runs last: blocking Alpha would change what the earlier screens show.
  const a = fx.a, me = fx.b;
  await go('/');
  const token = await page.evaluate(() => sessionStorage.getItem('thenet.session'));
  const post = (await call('POST', '/v1/social/posts', { token: a.user.token, body: { kind: 'text', body: `Report check post ${fx.tag}`, businessId: a.business.id, visibility: 'public' } })).json;
  const comment = (await call('POST', `/v1/social/posts/${post.id}/comments`, { token: a.user.token, body: { body: `Report check comment ${fx.tag}` } })).json;
  const queue = async () => (await call('GET', '/v1/moderation/queue', { token: fx.admin.token })).json.items;
  try {
    // Own posts carry no Report button.
    const mine = (await call('POST', '/v1/social/posts', { token, body: { kind: 'text', body: `My own post ${fx.tag}`, businessId: me.business.id, visibility: 'public' } })).json;
    await go(`/social/p/${mine.id}`);
    await tid('post-card').first().waitFor();
    assert.equal(await tid('post-report').count(), 0);

    await go(`/social/p/${post.id}`);
    await tid('post-report').click();
    await tid('report').waitFor();
    assert.equal(await tid('report-send').isDisabled(), true, 'a reason is required');
    await tid('reason-spam').click();
    await tid('report-detail').fill('Posted the same offer many times.');
    await tid('report-send').click();
    await tid('report-sent').waitFor();
    await shot('30-report');
    let item = (await queue()).find(i => i.targetType === 'post' && i.targetId === post.id);
    assert.ok(item, 'post report reached the moderation queue');
    assert.deepEqual(item.reasons, ['spam']);

    await go(`/social/p/${post.id}`);
    await tid('comment-report').first().click();
    await tid('reason-harassment').click();
    await tid('report-send').click();
    await tid('report-sent').waitFor();
    item = (await queue()).find(i => i.targetType === 'comment' && i.targetId === comment.id);
    assert.ok(item, 'comment report reached the moderation queue');
    assert.deepEqual(item.reasons, ['harassment']);

    await go(`/m/${fx.c.business.slug}`);
    await tid('member-report').click();
    await tid('reason-impersonation').click();
    await tid('report-send').click();
    await tid('report-sent').waitFor();
    assert.equal(await tid('block-start').count(), 0, 'a business page report has no member to block');
    assert.ok((await queue()).find(i => i.targetType === 'business' && i.targetId === fx.c.business.id));

    // Block Alpha from the post's report screen.
    await go(`/social/p/${post.id}`);
    await tid('post-report').click();
    await tid('block-start').click();
    await tid('block-confirm').click();
    await tid('block-done').waitFor();
    await shot('31-blocked');
    assert.equal((await call('GET', `/v1/social/posts/${post.id}`, { token })).status, 404, 'the blocked member\'s post is hidden');
    const feed = (await call('GET', '/v1/social/feed?limit=50', { token })).json.posts;
    assert.equal(feed.filter(p => p.author.id === a.user.id).length, 0, 'no posts by the blocked member in the feed');
    await go('/feed');
    await page.waitForTimeout(800);
    assert.equal(await tid('post-card').filter({ hasText: `Report check post ${fx.tag}` }).count(), 0);
    const msg = await call('POST', '/v1/network/message-business', { token, body: { businessId: a.business.id } });
    assert.equal(msg.status, 403, 'messages are stopped between blocked members');
    // Settings lists the blocked member; Unblock restores the post.
    await go('/business/settings');
    const row = tid('blocked-row').filter({ hasText: a.user.name });
    await row.waitFor();
    await row.getByTestId('unblock').click();
    await tid('blocks-empty').waitFor();
    assert.equal((await call('GET', '/v1/social/blocks', { token })).json.blocks.length, 0);
    assert.equal((await call('GET', `/v1/social/posts/${post.id}`, { token })).status, 200, 'unblocked: the post shows again');
  } finally {
    await call('POST', '/v1/social/block', { token, body: { userId: a.user.id, block: false } });
  }
});
