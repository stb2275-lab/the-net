// RR-135 (C21-0160 brand asset storage; matching member app R-135) in the browser: a new member business owner opens Brand Kit from the
// sidebar, saves a tagline, colors (stored uppercase, default labels), fonts, voice and notes, adds a PNG (title from the file name),
// is refused a file whose content does not match its type, downloads the PNG with the same bytes, and deletes a file only after confirming.
// Another member business (the preview member, ADMIN_CRED) sees its own kit and gets 403 for this one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function memberBusiness(h) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Brand Kit Co ${stamp}`; const email = `brand-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Brand Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Brand kit test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  // Click test W-01 (RR-195): member tools need a paid membership; the office lets this test business in for free.
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Website test business' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}

test('a business keeps its brand kit: colors, fonts, voice, checked files, download and confirmed delete; other members cannot see it', async () => {
  const { h, cookie } = await adminSession();
  const owner = await memberBusiness(h);
  const dir = mkdtempSync(join(tmpdir(), 'brandkit-'));
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`logo ${Date.now()}`)]);
  writeFileSync(join(dir, 'logo.png'), png);
  writeFileSync(join(dir, 'fake.png'), 'this is plain text, not a picture');
  writeFileSync(join(dir, 'mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"/></svg>');
  const b = await chromium.launch();
  try {
    const oc = await b.newContext({ acceptDownloads: true }); await oc.addCookies([{ name: 'thenet_session', value: owner.token, url: WEB }]); const o = await oc.newPage();
    await o.goto(WEB + '/portal');
    await o.getByRole('link', { name: 'Brand Kit' }).first().click();
    await o.waitForURL(/\/portal\/brand-kit/);
    assert.match(await o.getByTestId('brand-files').textContent(), /No logo yet\. Upload your logo so your posts, card and page use it\./);

    const form = o.getByTestId('brand-kit-form');
    await form.locator('input[name=tagline]').fill('Built to last in Dallas');
    await form.locator('input[name=label0]').fill('Emerald'); await form.locator('input[name=hex0]').fill('0b6e4f');
    await form.locator('input[name=hex1]').fill('#c9a227');
    await form.locator('input[name=fonts]').fill('Playfair Display, Inter');
    await form.locator('textarea[name=voice]').fill('Plain, warm and direct');
    await form.locator('textarea[name=usageNotes]').fill('Logo on light backgrounds only');
    await form.getByRole('button', { name: 'Save brand kit' }).click();
    await o.waitForURL(/ok=1/);
    const view = await o.getByTestId('brand-kit-view').textContent();
    for (const s of ['Built to last in Dallas', 'Emerald', '#0B6E4F', 'Color 2', '#C9A227', 'Playfair Display, Inter', 'Plain, warm and direct', 'Logo on light backgrounds only']) assert.ok(view.includes(s), s);
    assert.equal(await o.getByTestId('brand-color').count(), 2);

    const up = o.locator('form[action="/api/brand-kit/upload"]');
    await up.locator('input[type=file]').setInputFiles(join(dir, 'logo.png'));
    await up.getByRole('button', { name: 'Add file' }).click();
    await o.waitForURL(/ok=1/);
    await up.locator('input[name=title]').fill('Brand mark');
    await up.locator('input[type=file]').setInputFiles(join(dir, 'mark.svg'));
    await up.getByRole('button', { name: 'Add file' }).click();
    await o.waitForURL(/ok=1/);
    await up.locator('input[type=file]').setInputFiles(join(dir, 'fake.png'));
    await up.getByRole('button', { name: 'Add file' }).click();
    await o.waitForURL(/err=/);
    assert.match(await o.locator('.flash.bad').textContent(), /does not match its type/);
    const rows = o.getByTestId('brand-file');
    assert.equal(await rows.count(), 2);
    assert.match(await rows.nth(0).textContent(), /logo\.png.*PNG/);
    assert.match(await rows.nth(1).textContent(), /Brand mark.*SVG/);
    assert.match(await o.getByTestId('brand-files').textContent(), /Brand files \(2 of 20\)/);

    const dl = o.waitForEvent('download'); await rows.nth(0).getByRole('link', { name: 'Download' }).click();
    const d = await dl; assert.equal(d.suggestedFilename(), 'logo.png');
    assert.equal(Buffer.compare(readFileSync(await d.path()), png), 0, 'downloaded bytes match the upload');

    await rows.nth(1).getByRole('link', { name: 'Delete' }).click();
    await o.waitForURL(/\?id=/);
    assert.match(await o.getByTestId('brand-delete-confirm').textContent(), /Delete Brand mark\?/);
    assert.equal(await o.getByTestId('brand-file').count(), 2, 'nothing deleted before confirming');
    await o.getByRole('link', { name: 'Keep it' }).click();
    await o.waitForURL(/\/portal\/brand-kit$/);
    assert.equal(await o.getByTestId('brand-file').count(), 2);
    await o.getByTestId('brand-file').nth(1).getByRole('link', { name: 'Delete' }).click();
    await o.getByRole('button', { name: 'Yes, delete it' }).click();
    await o.waitForURL(/ok=1/);
    assert.equal(await o.getByTestId('brand-file').count(), 1);
    assert.match(await o.getByTestId('brand-files').textContent(), /logo\.png/);

    // Another member business: its own page works, this kit and its files are refused.
    const ac = await b.newContext(); await ac.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const a = await ac.newPage();
    await a.goto(WEB + '/portal/brand-kit');
    assert.ok(!(await a.locator('.main').textContent()).includes('Built to last in Dallas'));
    const kit = await fetch(API + `/v1/brand-kit/${owner.businessId}`, { headers: h });
    assert.equal(kit.status, 403);
    const own = await (await fetch(API + `/v1/brand-kit/${owner.businessId}`, { headers: { ...base, authorization: `Bearer ${owner.token}` } })).json();
    assert.equal(own.files.length, 1);
    assert.equal((await fetch(API + `/v1/brand-kit/${owner.businessId}/files/${own.files[0].id}`, { headers: h })).status, 403);
  } finally { await b.close(); }
});
