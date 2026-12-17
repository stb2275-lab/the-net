// RR-66: THE NET installs as a web app. The manifest, icons and service worker are served, the service worker registers,
// and with the network off a page shows the offline notice instead of a browser error. Private pages are never served from a cache.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('manifest, icons, service worker and offline page', async () => {
  const m = await fetch(WEB + '/manifest.webmanifest');
  assert.equal(m.status, 200);
  const j = await m.json();
  assert.equal(j.start_url, '/portal'); assert.equal(j.display, 'standalone'); assert.equal(j.name, 'THE NET');
  for (const i of j.icons) {
    const r = await fetch(WEB + i.src);
    assert.equal(r.status, 200, i.src); assert.equal(r.headers.get('content-type'), 'image/png');
  }
  const sw = await fetch(WEB + '/sw.js');
  assert.equal(sw.status, 200); assert.match(sw.headers.get('content-type'), /javascript/);
  assert.match(await (await fetch(WEB + '/offline.html')).text(), /You are offline/);
  const home = await (await fetch(WEB + '/')).text();
  assert.match(home, /rel="manifest" href="\/manifest.webmanifest"/);
});

test('the service worker registers and shows the offline page when the network is off, without caching pages', async () => {
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); const p = await c.newPage();
    await p.goto(WEB + '/about');
    await p.waitForFunction(() => navigator.serviceWorker.ready.then(r => !!r.active), null, { timeout: 15000 });
    const keys = await p.evaluate(async () => { const out = []; for (const k of await caches.keys()) out.push(k, ...(await (await caches.open(k)).keys()).map(r => new URL(r.url).pathname)); return out; });
    assert.deepEqual(keys, ['thenet-offline-v1', '/offline.html'], 'only the offline page is stored');
    await p.reload();
    await c.setOffline(true);
    await p.goto(WEB + '/about?offline=1');
    assert.match(await p.locator('body').innerText(), /You are offline/);
    await p.goto(WEB + '/portal');
    assert.match(await p.locator('body').innerText(), /You are offline/, 'a private page is never served from a cache');
  } finally { await b.close(); }
});
