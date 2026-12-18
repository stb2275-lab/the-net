// RR-125 (S25-0205, S25-0206): every public page has its own title, description, canonical address, Open Graph tags and a social card
// with the THE NET sharing picture; member, sponsor, event and post pages describe their own item; each public post keeps its own
// permanent address /social/p/<id>.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const H = { 'x-thenet-association': 'the-net' };
const dec = (s) => s.replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');
function tags(html) {
  const m = {};
  for (const t of html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)"\/?>/g)) if (!(t[1] in m)) m[t[1]] = dec(t[2]);
  const c = html.match(/<link rel="canonical" href="([^"]+)"/); if (c) m.canonical = c[1];
  const ti = html.match(/<title>([^<]*)<\/title>/); if (ti) m.title = dec(ti[1]);
  return m;
}
async function page(path) { const r = await fetch(WEB + path); assert.equal(r.status, 200, path); return tags(await r.text()); }
function full(m, path, label) {
  for (const k of ['description', 'og:title', 'og:description', 'og:url', 'og:site_name', 'og:image', 'og:type', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'canonical'])
    assert.ok(m[k], `${label}: ${k} missing`);
  assert.equal(new URL(m.canonical).pathname.replace(/\/$/, '') || '/', path, `${label}: canonical`);
  assert.equal(new URL(m['og:url']).pathname.replace(/\/$/, '') || '/', path, `${label}: og:url`);
  assert.equal(m['og:site_name'], 'THE NET');
  assert.equal(m['twitter:card'], 'summary_large_image');
  assert.match(m['og:image'], /\/opengraph-image$/);
  assert.equal(m['og:description'], m.description);
  assert.ok(m.description.length <= 200, `${label}: description length`);
}

test('public pages carry their own sharing tags', async () => {
  const titles = new Set(); const descs = new Set();
  const paths = ['/', '/about', '/members', '/events', '/spotlight', '/media', '/sponsors', '/scoreboard', '/community', '/communities', '/social',
    '/government-bids', '/grant-opportunities', '/academy', '/exchange', '/products', '/impact', '/join', '/contact', '/like-this'];
  for (const p of paths) {
    const m = await page(p);
    full(m, p, p);
    assert.ok(!titles.has(m['og:title']), `${p}: title repeats another page`); titles.add(m['og:title']);
    assert.ok(!descs.has(m.description), `${p}: description repeats another page`); descs.add(m.description);
    assert.match(m.title, /THE NET/, `${p}: browser title names THE NET`);
  }
});

test('the sharing picture is a 1200 by 630 PNG', async () => {
  for (const p of ['/opengraph-image', '/twitter-image']) {
    const r = await fetch(WEB + p);
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png');
    const b = Buffer.from(await r.arrayBuffer());
    assert.equal(b.readUInt32BE(16), 1200); assert.equal(b.readUInt32BE(20), 630);
  }
});

test('member, event and post pages describe their own item', async () => {
  const biz = (await (await fetch(API + '/v1/businesses?limit=5', { headers: H })).json()).businesses.find(b => b.slug);
  assert.ok(biz, 'needs a listed member business');
  const one = (await (await fetch(API + `/v1/businesses/by-slug/${biz.slug}`, { headers: H })).json()).business;
  const m = await page(`/m/${biz.slug}`);
  full(m, `/m/${biz.slug}`, 'member page');
  assert.equal(m['og:title'], one.name);
  if (one.summary) assert.ok(one.summary.startsWith(m.description.replace(/\.\.\.$/, '')), 'member description comes from the business summary');

  const ev = (await (await fetch(API + '/v1/events?limit=20', { headers: H })).json()).events?.[0];
  if (ev) { const e = await page(`/events/${ev.id}`); full(e, `/events/${ev.id}`, 'event page'); assert.equal(e['og:title'], ev.title); }

  const post = (await (await fetch(API + '/v1/social/feed?limit=10', { headers: H })).json()).posts?.[0];
  assert.ok(post, 'needs a public post');
  const feed = await (await fetch(WEB + '/feed')).text();
  assert.ok(feed.includes(`href="/social/p/${post.id}"`), 'the feed links the post to its permanent address');
  const s = await page(`/social/p/${post.id}`);
  full(s, `/social/p/${post.id}`, 'post page');
  assert.equal(s['og:type'], 'article');
  assert.match(s['og:title'], / on THE NET$/);
  const again = await fetch(WEB + `/social/p/${post.id}`); assert.equal(again.status, 200, 'the address keeps working');
});
