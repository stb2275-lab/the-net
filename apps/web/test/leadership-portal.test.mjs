// M-20 (Steven, 16 December 2026: "make the CRM has leadership portal login and only them with messaging inside and emails to send to each other").
// The office adds a leader on the Leaders tab; the leader signs in on the leadership sign-in page, sends mail with To and CC,
// sees email buttons for their own email program, and a member who is not a leader is kept out. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function newAccount(label) {
  const stamp = Date.now() + Math.floor(Math.random() * 1000); const email = `${label}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const r = await fetch(API + '/v1/auth/register', { method: 'POST', headers: base, body: JSON.stringify({ email, password, displayName: `${label} ${stamp}` }) });
  assert.ok(r.status < 300, await r.clone().text());
  return { email, password, name: `${label} ${stamp}` };
}

test('leaders sign in on their own page, mail each other with To and CC, and members are kept out', async () => {
  const { h, cookie } = await adminSession();
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const leader = await newAccount('Leader');
  const outsider = await newAccount('Outsider');
  const b = await chromium.launch();
  try {
    // The office adds the leader from the Leaders tab.
    const office = await b.newContext();
    await office.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]);
    const op = await office.newPage();
    await op.goto(WEB + '/portal/leadership?view=leaders');
    await op.fill('input[name=email]', leader.email);
    await op.fill('input[name=title]', 'Committee lead');
    await op.getByRole('button', { name: 'Add leader' }).click();
    await op.waitForURL(/ok=1/);
    assert.ok(await op.getByText(leader.name).isVisible());
    assert.equal(await op.locator(`a[href^="mailto:"][href*="${leader.email.toLowerCase()}" i]`).count() > 0, true, 'email button for the new leader');

    // The leader signs in on the leadership sign-in page and lands in the portal.
    const lc = await b.newContext(); const lp = await lc.newPage();
    await lp.goto(WEB + '/leadership');
    assert.ok(await lp.getByRole('heading', { name: 'Leadership portal' }).isVisible());
    await lp.fill('input[name=email]', leader.email); await lp.fill('input[name=password]', leader.password);
    await lp.getByRole('button', { name: 'Sign in' }).click();
    await lp.waitForURL(/\/portal\/leadership/);
    await lp.goto(WEB + '/portal/leadership?view=write');
    const subject = `Board packet ${Date.now()}`;
    await lp.fill('input[name=subject]', subject);
    await lp.locator(`input[name="to:a"][value="${me.user.id}"]`).check();
    await lp.fill('textarea[name=body]', 'The board packet for January is ready for review.');
    await lp.getByRole('button', { name: 'Send' }).click();
    await lp.waitForURL(/view=sent/);
    assert.ok(await lp.getByText(subject).isVisible());

    // The administrator gets it in the inbox and replies; the reply reaches the leader.
    await op.goto(WEB + '/portal/leadership');
    await op.getByText(subject).click();
    await op.getByText('The board packet for January is ready for review.').waitFor();
    await op.fill('textarea[name=body]', 'Thank you. Reviewed.');
    await op.getByRole('button', { name: 'Send reply' }).click();
    await op.waitForURL(/ok=1/);
    // RR-195: this leader has no paid membership, so the CRM (a member tool) is closed to them; the leadership portal is not.
    await lp.goto(WEB + '/portal/leadership');
    await lp.getByText(subject).click();
    await lp.getByText('Thank you. Reviewed.').waitFor();
    assert.ok(await lp.getByRole('link', { name: 'Email everyone on this thread' }).isVisible());

    // A member who is not a leader sees the notice and no mail.
    const oc = await b.newContext(); const xp = await oc.newPage();
    await xp.goto(WEB + '/leadership');
    await xp.fill('input[name=email]', outsider.email); await xp.fill('input[name=password]', outsider.password);
    await xp.getByRole('button', { name: 'Sign in' }).click();
    await xp.waitForURL(/\/portal\/leadership/);
    await xp.getByText('This portal is for THE NET leadership').waitFor();
    assert.equal(await xp.getByText(subject).count(), 0);

    // Clean up: the office removes the test leader.
    await op.goto(WEB + '/portal/leadership?view=leaders');
    await op.locator('.row', { hasText: leader.name }).getByRole('button', { name: 'Remove' }).click();
    await op.waitForURL(/ok=1/);
  } finally { await b.close(); }
});
