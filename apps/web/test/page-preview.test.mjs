// RR-158 (S25-0093): a member previews their public page at desktop and phone width, in English and Spanish, before publishing it.
// Visitors never see the preview: ?preview=1 from anyone else is the ordinary public page. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('a member previews the unpublished page at desktop and phone width; visitors cannot', async () => {
  const { h } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Preview Bakery ${stamp}`; const email = `page-preview-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'Page Preview', business: name, city: 'Dallas', industry: String(ind), services: 'Bread', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Page preview website test' }) })).status < 300);
  const login = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(login.status, 200, await login.clone().text());
  const tok = (await login.json()).token; const u = { ...base, authorization: `Bearer ${tok}` };
  const biz = ap.business.id;
  const slug = (await (await fetch(API + '/v1/auth/me', { headers: u })).json()).businesses[0].slug;
  const en = `We bake sourdough every morning ${stamp}`; const es = `Horneamos pan cada mañana ${stamp}`;
  for (const [locale, body] of [['en', en], ['es', es]])
    assert.ok((await fetch(API + `/v1/pages/${biz}/sections/who_i_am`, { method: 'PUT', headers: u, body: JSON.stringify({ locale, body }) })).status < 300);
  const pv = await fetch(WEB + `/m/${slug}?preview=1`, { redirect: 'manual' });
  assert.equal(pv.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal((await fetch(WEB + `/m/${slug}`)).headers.get('x-frame-options'), 'DENY');
  assert.ok(!(await pv.text()).includes(en), 'a visitor sees no draft text');
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } }); await ctx.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/profile');
    await p.getByTestId('preview-page').click();
    await p.waitForURL(/\/portal\/profile\/preview/);
    assert.equal(await p.getByTestId('preview-frame').getAttribute('data-width'), '1280');
    let f = p.frameLocator('[data-testid="preview-frame"]');
    await f.getByText(en).waitFor();
    assert.match(await f.getByTestId('page-preview-banner').innerText(), /not published yet/);
    await p.getByTestId('preview-phone').click();
    await p.waitForURL(/view=phone/);
    assert.equal(await p.getByTestId('preview-frame').getAttribute('data-width'), '390');
    await p.frameLocator('[data-testid="preview-frame"]').getByText(en).waitFor();
    const inner = await (await p.getByTestId('preview-frame').elementHandle()).contentFrame();
    assert.equal(await inner.evaluate(() => window.innerWidth), 390);
    await p.getByRole('link', { name: 'Spanish', exact: true }).click();
    await p.waitForURL(/view=phone&lang=es/);
    await p.frameLocator('[data-testid="preview-frame"]').getByText(es).waitFor();
    assert.ok((await fetch(API + `/v1/pages/${biz}/publish`, { method: 'POST', headers: u, body: JSON.stringify({ publish: true }) })).status < 300);
    await p.reload();
    f = p.frameLocator('[data-testid="preview-frame"]');
    await f.getByText(es).waitFor();
    assert.doesNotMatch(await f.getByTestId('page-preview-banner').innerText(), /not published/);
  } finally {
    await b.close();
    await fetch(API + `/v1/admin/membership/complimentary/${biz}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) }).catch(() => {});
  }
});
