// B-09 Portfolio and completed projects: a member adds a project on My Profile, it shows on the public member page with the client named only
// with consent, a private project stays off the public page, and the member removes both. Needs ADMIN_CRED (the preview member's business).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a member adds a portfolio project that shows on the public page; private projects stay private', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses.find(b => ['active', 'past_due', 'grace'].includes(b.membershipStatus));
  assert.ok(biz, 'the preview member has a business in standing');
  // Publish the page for this test if it is not live, and put it back afterwards.
  const wasLive = (await fetch(API + `/v1/pages/by-slug/${biz.slug}`, { headers: { 'x-thenet-association': 'the-net' } })).status === 200;
  let addedSection = false;
  if (!wasLive) {
    const ed = await (await fetch(API + `/v1/pages/${biz.id}/edit`, { headers: h })).json();
    if (!(ed.sections ?? []).some(x => (x.body ?? '').trim())) {
      assert.ok((await fetch(API + `/v1/pages/${biz.id}/sections/who_i_am`, { method: 'PUT', headers: h, body: JSON.stringify({ locale: 'en', body: 'Preview Studio builds websites for members of THE NET.', visibility: 'public' }) })).status < 300);
      addedSection = true;
    }
    assert.ok((await fetch(API + `/v1/pages/${biz.id}/publish`, { method: 'POST', headers: h, body: JSON.stringify({ publish: true }) })).status < 300, 'page published for the test');
  }
  const stamp = Date.now(); const pubTitle = `Church roof ${stamp}`; const privTitle = `Pending bid ${stamp}`;
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]);
    const p = await c.newPage();
    await p.goto(WEB + '/portal/profile#portfolio');
    const add = p.locator('form:has(h2:text("Add a project"))');
    await add.locator('input[name=title]').fill(pubTitle);
    await add.locator('textarea[name=summary]').fill('Replaced a 12,000 square foot church roof in Oak Cliff.');
    await add.locator('input[name=city]').fill('Dallas');
    await add.locator('input[name=clientName]').fill('First Church');
    await add.locator('input[name="clientConsent:b"]').check();
    await add.getByRole('button', { name: 'Add project' }).click();
    await p.waitForURL(/ok=1/);
    await p.getByText(pubTitle).first().waitFor();
    await p.goto(WEB + '/portal/profile#portfolio');
    const add2 = p.locator('form:has(h2:text("Add a project"))');
    await add2.locator('input[name=title]').fill(privTitle);
    await add2.locator('textarea[name=summary]').fill('Internal note about a bid we are still pricing.');
    await add2.locator('select[name=visibility]').selectOption('private');
    await add2.getByRole('button', { name: 'Add project' }).click();
    await p.waitForURL(/ok=1/);

    const pub = await (await fetch(WEB + `/m/${biz.slug}`)).text();
    assert.ok(pub.includes('Portfolio and completed projects'));
    assert.ok(pub.includes(pubTitle), 'public project shown');
    assert.ok(pub.includes('First Church'), 'client named with consent');
    assert.ok(!pub.includes(privTitle), 'private project not shown');

    // Remove both projects from the portal.
    for (const title of [pubTitle, privTitle]) {
      await p.goto(WEB + '/portal/profile#portfolio');
      const row = p.locator(`details:has(summary:has-text("${title}"))`);
      await row.locator('summary').click();
      await row.getByRole('button', { name: 'Remove project' }).click();
      await p.waitForURL(/ok=1/);
    }
    const after = await (await fetch(WEB + `/m/${biz.slug}`)).text();
    assert.ok(!after.includes(pubTitle), 'removed');
  } finally {
    await b.close();
    if (!wasLive) await fetch(API + `/v1/pages/${biz.id}/publish`, { method: 'POST', headers: h, body: JSON.stringify({ publish: false }) });
    if (addedSection) await fetch(API + `/v1/pages/${biz.id}/sections/who_i_am`, { method: 'PUT', headers: h, body: JSON.stringify({ locale: 'en', body: '', visibility: 'public' }) });
    const left = (await (await fetch(API + `/v1/pages/${biz.id}/projects`, { headers: h })).json()).projects ?? [];
    for (const x of left.filter(x => x.title.includes(String(stamp)))) await fetch(API + `/v1/pages/${biz.id}/projects/${x.id}`, { method: 'DELETE', headers: { 'x-thenet-association': 'the-net', authorization: h.authorization } });
  }
});
