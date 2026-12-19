// RR-173 (LP-0024): the owner adds a podcast clip card and an event photos card on My Profile; the member page shows the show name and
// length, and the event name and date; Remove takes them off. Needs ADMIN_CRED (an owner of a listed business).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('podcast clip and event photo cards on the member page', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0];
  const tag = Date.now().toString(36);
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + '/portal/profile');
    const pod = p.locator('form', { has: p.getByRole('heading', { name: 'Add a podcast clip' }) });
    await pod.getByLabel('Episode title').fill(`Growing in Dallas ${tag}`);
    await pod.getByLabel('Show name').fill('North Texas Business Hour');
    await pod.getByLabel('Clip link (https)').fill('https://example.org/clip');
    await pod.getByLabel('Minutes').fill('3');
    await pod.getByLabel('Seconds').fill('5');
    await pod.getByRole('button', { name: 'Add podcast clip' }).click();
    await p.waitForURL(/okm=cardAdded/);
    assert.match(await p.locator('.flash.ok').innerText(), /Card added/);
    const ph = p.locator('form', { has: p.getByRole('heading', { name: 'Add event photos' }) });
    await ph.getByLabel('Event name').fill(`Spring mixer ${tag}`);
    await ph.getByLabel('Photo link (https)').fill('https://example.org/mixer.jpg');
    await ph.getByLabel('Event date').fill('2026-04-18');
    await ph.getByRole('button', { name: 'Add event photos' }).click();
    await p.waitForURL(/okm=cardAdded/);

    const anon = await (await b.newContext()).newPage();
    await anon.goto(WEB + `/m/${biz.slug}`);
    const card = anon.getByTestId('podcast-card').filter({ hasText: `Growing in Dallas ${tag}` });
    assert.match(await card.innerText(), /North Texas Business Hour · 3:05/);
    assert.equal(await card.getByRole('link', { name: 'Listen' }).getAttribute('href'), 'https://example.org/clip');
    const photo = anon.getByTestId('event-photo-card').filter({ hasText: `Spring mixer ${tag}` });
    assert.match(await photo.innerText(), /April 18, 2026/);
    assert.equal(await photo.locator('img').getAttribute('src'), 'https://example.org/mixer.jpg');

    for (const t of [`Growing in Dallas ${tag}`, `Spring mixer ${tag}`]) {
      await p.goto(WEB + '/portal/profile');
      await p.getByTestId('page-card-row').filter({ hasText: t }).getByRole('button', { name: 'Remove' }).click();
      await p.waitForLoadState('networkidle');
    }
    await anon.goto(WEB + `/m/${biz.slug}`);
    assert.equal(await anon.getByText(`Growing in Dallas ${tag}`).count(), 0);
    assert.equal(await anon.getByText(`Spring mixer ${tag}`).count(), 0);
  } finally { await b.close(); }
});
