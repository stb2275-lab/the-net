// RR-190 (Steven, 19 December 2026: "In our sponsor section, you need to come up with why companies want to sponsor with us, what they would gain...
// It needs to be very compelling and it needs to be very marketable... create that in our SR system and our site to reflect it.")
// In the browser: the public sponsor page shows why companies sponsor, the packages with their spots left, and what the monthly report holds;
// an outside company sends the inquiry form without an account; the office sees it in its inquiries panel, moves it on, and closes it with a reason.
// Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('the sponsor page explains the value and the packages, takes an inquiry, and the office works it', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const name = `Growth Partner ${stamp}`;
  const r = await fetch(API + '/v1/spotlight/sponsors/tiers', { method: 'POST', headers: h, body: JSON.stringify({ key: `g${stamp}`.slice(0, 20), name, rank: 5, kind: 'annual',
    fits: 'Banks, insurers and firms that serve owners', activeLimit: 2, categoryExclusive: true, placements: ['Home page', 'Events'], introsPerQuarter: 4, speakingSeats: 1,
    spotlightInterviews: 1, deliverablesTemplate: ['Logo on the home page sponsor strip'] }) });
  assert.equal(r.status, 201, await r.clone().text());
  const company = `Inquiry Co ${stamp}`;
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + '/sponsors');
    assert.ok(await p.getByRole('heading', { name: 'Why companies sponsor THE NET' }).isVisible());
    assert.equal(await p.getByTestId('sp-reason').count(), 5);
    const pkg = p.getByTestId('sp-package').filter({ hasText: name });
    await pkg.waitFor();
    const text = await pkg.innerText();
    for (const s of ['Fits: Banks, insurers', 'One sponsor per business category', 'One Spotlight interview a year', 'One speaking or panel seat a year',
      'Up to 4 introductions a quarter', 'Shown in: Home page, Events', 'Monthly sponsor report', '2 spots open']) assert.ok(text.includes(s), `package shows ${s}`);
    assert.ok((await p.getByTestId('sp-report-sample').innerText()).length > 50);
    // Facts show only numbers above zero.
    for (const f of await p.getByTestId('sp-fact').allInnerTexts()) assert.ok(!/^\s*(0|\$0)\b/.test(f), `no zero fact: ${f}`);

    await p.fill('[data-testid=sp-inquiry] input[name=company]', company);
    await p.fill('[data-testid=sp-inquiry] input[name=contactName]', 'Dana Partner');
    await p.fill('[data-testid=sp-inquiry] input[name=email]', `dana-${stamp}@example.org`);
    await p.selectOption('[data-testid=sp-inquiry] select[name=interest]', name);
    await p.fill('[data-testid=sp-inquiry] textarea[name=message]', 'We want to reach owners in Dallas');
    await Promise.all([p.waitForURL(/sent=1/), p.getByRole('button', { name: 'Ask for a conversation' }).click()]);
    await p.getByTestId('sp-sent').waitFor();

    const oc = await b.newContext(); await oc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const o = await oc.newPage();
    await o.goto(WEB + '/portal/sponsors?view=office');
    const row = () => o.getByTestId('sp-inquiry-row').filter({ hasText: company });
    await row().waitFor();
    assert.match(await row().innerText(), /Inquiry/i);
    assert.match(await row().innerText(), new RegExp(`interested in ${name}`));
    await Promise.all([o.waitForURL(/[?&](ok|err)=/), row().getByRole('button', { name: 'Start the conversation' }).click()]);
    await o.goto(WEB + '/portal/sponsors?view=office');
    assert.match(await row().innerText(), /Conversation/i);
    await row().locator('input[name=closeReason]').fill('Budget opens next year');
    await Promise.all([o.waitForURL(/[?&](ok|err)=/), row().getByRole('button', { name: 'Close' }).click()]);
    await o.goto(WEB + '/portal/sponsors?view=office');
    assert.match(await row().innerText(), /Closed: Budget opens next year/);
    assert.equal(await row().getByRole('button').count(), 0);
  } finally { await b.close(); }
  // A visitor cannot read the inquiries.
  const anon = await fetch(API + '/v1/spotlight/sponsors/inquiries', { headers: { 'x-thenet-association': 'the-net' } });
  assert.ok(anon.status === 401 || anon.status === 403, String(anon.status));
});
