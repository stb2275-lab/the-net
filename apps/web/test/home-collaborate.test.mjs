// RR-183 (Steven, 19 December 2026 02:43 UTC: "Even on the front page, people need to know that this is the core theme of the net"):
// the home page leads with collaboration. A fixed section right under the hero, before every section the office can hide or move,
// shows the ways members work together, each linking to the page where it happens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('the home page shows collaboration as the core of THE NET right under the hero', async () => {
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + '/');
    const s = p.getByTestId('home-collaborate');
    await s.waitFor();
    const html = await p.content();
    assert.ok(html.indexOf('data-testid="home-collaborate"') < html.indexOf('data-testid="revenue-tally"'), 'the collaboration section comes before the movable sections');
    const links = await s.locator('a.card').evaluateAll(as => as.map(a => new URL(a.href).pathname));
    for (const href of ['/events', '/spotlight', '/products', '/scoreboard', '/members', '/community']) assert.ok(links.includes(href), `links to ${href}`);
    assert.match(await s.innerText(), /co-host/i);
  } finally { await b.close(); }
});
