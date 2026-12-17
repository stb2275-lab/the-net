// RR-77 (S25-0430): a contact search by tag and source is saved as a segment from the CRM page, reopened from its chip with
// the matching contacts only, and deleted. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a contact search is saved as a segment, reopened and deleted', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const crm = API + `/v1/crm/${biz}`; const tag = `seg${stamp}`; const name = `Segment ${stamp}`;
  for (const [first, source] of [['Evelyn', 'event'], ['Rory', 'referral']])
    await fetch(crm + '/contacts', { method: 'POST', headers: h, body: JSON.stringify({ firstName: first, lastName: String(stamp), tags: [tag], source }) });
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/crm');
    await p.getByLabel('Tag', { exact: true }).fill(tag);
    await p.locator('select[name=source]').selectOption('event');
    await p.getByRole('button', { name: 'Search' }).click();
    await p.waitForURL(new RegExp(`tag=${tag}`));
    assert.deepEqual(await p.getByTestId('contact-link').allInnerTexts(), [`Evelyn ${stamp}`]);
    await p.getByLabel('Segment name').fill(name);
    await p.getByRole('button', { name: 'Save this search as a segment' }).click();
    const chip = p.getByTestId('segment-chip').filter({ hasText: name });
    await chip.waitFor();
    assert.match(await chip.innerText(), /\(1\)/);
    await p.goto(WEB + '/portal/crm');
    await p.getByTestId('segment-chip').filter({ hasText: name }).click();
    await p.getByTestId('segment-active').filter({ hasText: name }).waitFor();
    assert.match(await p.getByTestId('segment-active').innerText(), new RegExp(`tag ${tag}, source event`));
    assert.deepEqual(await p.getByTestId('contact-link').allInnerTexts(), [`Evelyn ${stamp}`]);
    await p.getByRole('button', { name: 'Delete segment' }).click();
    await p.getByTestId('segment-chip').filter({ hasText: name }).waitFor({ state: 'detached' });
    const segs = (await (await fetch(crm + '/segments', { headers: h })).json()).segments;
    assert.equal(segs.some(x => x.name === name), false);
  } finally { await b.close(); }
});
