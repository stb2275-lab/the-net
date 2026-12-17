// R-06 Bring Three follow-ups in the browser: the sponsor sets the follow-up timing, marks an invitation as invited, records a reply (a CRM task
// to answer it appears and follow-ups stop), records an opt-out, and the same contact cannot be invited again. Timing and restart safety are
// covered by apps/api/test/bring-three-followups.test.ts. Needs ADMIN_CRED (the preview member is the sponsor).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a sponsor manages Bring Three follow-ups: timing, reply, opt-out and suppression', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0];
  const stamp = Date.now(); const replyName = `Reply Plumbing ${stamp}`; const optName = `Optout Glass ${stamp}`; const optEmail = `owner-${stamp}@optout.example`;
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    const url = WEB + '/portal/referrals?tab=three';
    await p.goto(url);
    const timing = p.locator('form:has(input[name="firstDays:n"])');
    await timing.locator('input[name="firstDays:n"]').fill('2');
    await timing.locator('input[name="finalDays:n"]').fill('6');
    await timing.getByRole('button', { name: 'Save timing' }).click();
    await p.waitForURL(/ok=1/);
    assert.equal(await p.locator('input[name="firstDays:n"]').inputValue(), '2');

    for (const [name, email] of [[replyName, null], [optName, optEmail]]) {
      await p.goto(url);
      const add = p.locator('form:has(h2:text("Invite a business"))');
      await add.locator('input[name=businessName]').fill(name);
      if (email) await add.locator('input[name=contactEmail]').fill(email);
      await add.getByRole('button', { name: 'Add to my list' }).click();
      await p.waitForURL(/ok=1/);
      await p.goto(url);
      await p.locator(`.row:has-text("${name}")`).getByRole('button', { name: 'Mark invited' }).click();
      await p.waitForURL(/ok=1/);
      await p.goto(url);
      await p.locator(`.row:has-text("${name}")`).getByText('Follow-up tasks are on.').waitFor();
    }

    await p.locator(`.row:has-text("${replyName}")`).getByRole('button', { name: 'They replied' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(url);
    await p.locator(`.row:has-text("${replyName}")`).getByText('Replied. Follow-ups stopped.').waitFor();
    await p.getByText(`Answer the reply from ${replyName}`).first().waitFor();

    await p.locator(`.row:has-text("${optName}")`).getByRole('button', { name: 'Asked not to be contacted' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(url);
    await p.locator(`.row:has-text("${optName}")`).getByText('Asked not to be contacted. Follow-ups stopped.').waitFor();
    const add = p.locator('form:has(h2:text("Invite a business"))');
    await add.locator('input[name=businessName]').fill(`${optName} again`);
    await add.locator('input[name=contactEmail]').fill(optEmail.toUpperCase());
    await add.getByRole('button', { name: 'Add to my list' }).click();
    await p.waitForURL(/err=/);
    assert.ok(decodeURIComponent(p.url()).includes('asked not to receive invitations'));
  } finally {
    await b.close();
    // Close the test invitations so the sponsor's open list does not fill up, and put the timing back.
    const list = (await (await fetch(API + `/v1/referrals/bring-three/${biz.id}`, { headers: h })).json()).invites ?? [];
    for (const i of list.filter(x => [replyName, optName].includes(x.businessName))) await fetch(API + `/v1/referrals/bring-three/${biz.id}/${i.id}/status`, { method: 'POST', headers: h, body: JSON.stringify({ status: 'declined', note: 'Website test finished' }) });
    await fetch(API + `/v1/referrals/bring-three/${biz.id}/settings`, { method: 'PUT', headers: h, body: JSON.stringify({ firstDays: 3, finalDays: 7 }) });
  }
});
