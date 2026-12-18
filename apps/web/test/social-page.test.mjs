// RR-157 (S25-0202): the public website has a dedicated page titled THE NET Social at /social, linked from the footer and the homepage.
// Older /feed addresses, with their search, tag and paging, land on it. Visitors need no account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('THE NET Social is its own public page and old feed links go to it', async () => {
  const r = await fetch(WEB + '/feed?tag=dallas&q=roof', { redirect: 'manual' });
  assert.equal(r.status, 308);
  const to = new URL(r.headers.get('location'), WEB);
  assert.equal(to.pathname, '/social'); assert.equal(to.searchParams.get('tag'), 'dallas'); assert.equal(to.searchParams.get('q'), 'roof');
  const plain = await fetch(WEB + '/feed', { redirect: 'manual' });
  assert.equal(new URL(plain.headers.get('location'), WEB).pathname, '/social');
  assert.match(await (await fetch(WEB + '/sitemap.xml')).text(), /\/social</);
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + '/social');
    assert.equal(await p.getByRole('heading', { level: 1 }).innerText(), 'THE NET Social');
    assert.match(await p.title(), /^THE NET Social/);
    const more = p.getByTestId('social-more');
    for (const [name, href] of [['Events', '/events'], ['Event Gallery', '/media'], ['Member showcases', '/products'], ['Spotlight', '/spotlight']])
      assert.equal(await more.getByRole('link', { name, exact: true }).getAttribute('href'), href);
    const posts = p.getByTestId('public-post');
    if (await posts.count()) assert.match(await posts.first().locator('a[href^="/social/p/"]').getAttribute('href'), /^\/social\/p\/[0-9a-f-]{36}$/);
    const tags = p.getByTestId('post-tag');
    if (await tags.count()) assert.match(await tags.first().getAttribute('href'), /^\/social\?tag=/);
    assert.equal(await p.locator('footer').getByRole('link', { name: 'THE NET Social', exact: true }).getAttribute('href'), '/social');
    await p.goto(WEB + '/feed?q=zz-nothing-matches-this');
    await p.waitForURL(/\/social\?q=zz-nothing-matches-this$/);
    await p.getByText('No posts match that search').waitFor();
  } finally { await b.close(); }
});
