// RR-123 (S25-0100, S25-0101, S25-0211): a member page offers Connect With This Business, Refer My Business and Share My Business.
// Guests go through sign-in to the filled-in form; a signed-in member lands on it directly; a business's own people do not see Connect or
// Refer on their own page; Share copies the page link where the browser has no share sheet. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('connect, refer and share from a member page', async () => {
  const { h, cookie } = await adminSession();
  const mine = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0];
  const list = (await (await fetch(API + '/v1/businesses?limit=50', { headers: { 'x-thenet-association': 'the-net' } })).json()).businesses;
  const other = list.find(x => x.id !== mine.id && x.slug);
  assert.ok(other, 'needs another listed member business');
  const b = await chromium.launch();
  try {
    const guest = await (await b.newContext()).newPage();
    await guest.goto(WEB + `/m/${other.slug}`);
    assert.equal(await guest.getByTestId('connect-business').getAttribute('href'), `/login?next=${encodeURIComponent(`/portal/introductions?tab=ask&to=${other.id}`)}`);
    assert.equal(await guest.getByTestId('refer-business').getAttribute('href'), `/login?next=${encodeURIComponent(`/portal/referrals?tab=new&to=${other.id}`)}`);
    assert.match(await guest.getByTestId('connect-business').innerText(), /Connect With This Business/i);
    assert.match(await guest.getByTestId('refer-business').innerText(), /Refer My Business/i);

    const c = await b.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
    await p.goto(WEB + `/m/${other.slug}`);
    await p.getByTestId('share-business').click();
    await p.getByTestId('share-business-note').waitFor();
    assert.match(await p.evaluate(() => navigator.clipboard.readText()), new RegExp(`^https?://[^/]+/m/${other.slug}$`));
    await p.getByTestId('refer-business').click();
    await p.waitForURL(/\/portal\/referrals\?tab=new/);
    assert.equal(await p.locator('select[name="toBusinessId"]').inputValue(), other.id);
    await p.goto(WEB + `/m/${other.slug}`);
    await p.getByTestId('connect-business').click();
    await p.waitForURL(/\/portal\/introductions\?tab=ask/);
    assert.equal(await p.locator('select[name="targetBusinessId"]').inputValue(), other.id);

    if (mine.slug) {
      const own = await p.goto(WEB + `/m/${mine.slug}`);
      if (own && own.status() === 200) {
        assert.equal(await p.getByTestId('connect-business').count(), 0);
        assert.equal(await p.getByTestId('refer-business').count(), 0);
        assert.equal(await p.getByTestId('share-business').count(), 1);
      }
    }
  } finally {
    await b.close();
  }
});
