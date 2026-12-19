// RR-163 (LP-0042): a member sets the four social handles on My Profile; the public member page shows them as Tag us links, and another
// member's Share Kit shows the tags for that business and copies them with the caption. Leaving a box empty removes that handle.
// Needs ADMIN_CRED (the preview member shares; a test business sets its handles).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('handles set on My Profile show on the member page and in the Share Kit caption', async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Handle Co ${stamp}`; const email = `handles-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Handle Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Handles test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Social handles website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  const fh = { ...base, authorization: `Bearer ${login.token}` };
  const slug = (await (await fetch(API + `/v1/businesses/${ap.business.id}`, { headers: fh })).json()).business.slug;
  const title = `Handles graphic ${stamp}`;
  assert.equal((await fetch(API + '/v1/spotlight/library', { method: 'POST', headers: fh, body: JSON.stringify({ businessId: ap.business.id, kind: 'graphic', title, url: `https://img.example.com/handles-${stamp}.png`, caption: `Meet ${name}.` }) })).status, 201);
  const b = await chromium.launch();
  try {
    const oc = await b.newContext(); await oc.addCookies([{ name: 'thenet_session', value: login.token, url: WEB }]); const o = await oc.newPage();
    await o.goto(WEB + '/portal/profile');
    const form = o.locator('form:has([data-testid="social-handles-form"])');
    await form.locator('input[name="instagram"]').fill('@handleco');
    await form.locator('input[name="linkedin"]').fill('company/handle-co');
    await form.locator('input[name="tiktok"]').fill('handleco');
    await form.getByRole('button', { name: 'Save handles' }).click();
    await o.waitForURL(/ok=/);
    assert.equal(await o.locator('form:has([data-testid="social-handles-form"]) input[name="instagram"]').inputValue(), 'handleco');

    const pub = await (await b.newContext()).newPage();
    await pub.goto(WEB + `/m/${slug}`);
    const line = pub.getByTestId('social-handles');
    assert.match(await line.innerText(), /Tag us: Instagram @handleco · LinkedIn handle-co · TikTok @handleco/);
    assert.equal(await line.getByRole('link', { name: 'Instagram @handleco' }).getAttribute('href'), 'https://www.instagram.com/handleco');
    assert.equal(await line.getByRole('link', { name: 'LinkedIn handle-co' }).getAttribute('href'), 'https://www.linkedin.com/company/handle-co');

    const pc = await b.newContext({ permissions: ['clipboard-read', 'clipboard-write'] }); await pc.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await pc.newPage();
    await p.goto(WEB + '/portal/share');
    const card = p.locator(`.panel:has(h2:text("${title}"))`);
    assert.match(await card.getByTestId('tag-handles').innerText(), /Instagram @handleco · LinkedIn handle-co · TikTok @handleco/);
    await card.getByRole('button', { name: 'Copy caption' }).click();
    await card.getByText('Caption copied with your link.').waitFor();
    assert.ok((await p.evaluate(() => navigator.clipboard.readText())).includes('Instagram @handleco · LinkedIn handle-co · TikTok @handleco'));

    // Emptying a box removes that handle.
    await o.goto(WEB + '/portal/profile');
    await o.locator('form:has([data-testid="social-handles-form"]) input[name="tiktok"]').fill('');
    await o.locator('form:has([data-testid="social-handles-form"])').getByRole('button', { name: 'Save handles' }).click();
    await o.waitForURL(/ok=/);
    await pub.goto(WEB + `/m/${slug}`);
    assert.doesNotMatch(await pub.getByTestId('social-handles').innerText(), /TikTok/);
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
