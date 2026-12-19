// W-39 (Steven, 16 December 2026, on the twelve How it works step pictures: "Forget number seven altogether").
// The home page How it works section is complete as text: four numbered steps on cards that read on the dark section,
// with no picture slots, no image paths and an apply button. Before this change the cards took the workflow editor's
// ivory .step background, so the ivory text ran on an ivory card and the step numbers were empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('How it works shows four numbered text steps with readable colors and no picture slots', async () => {
  const html = await (await fetch(WEB + '/')).text();
  assert.ok(!html.includes('/img/steps/'), 'no step picture paths');
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
    await p.goto(WEB + '/', { waitUntil: 'domcontentloaded' });
    const sec = p.locator('section', { has: p.locator('.eyebrow', { hasText: 'How it works' }) });
    assert.equal(await sec.count(), 1, 'one How it works section');
    assert.equal(await sec.locator('img').count(), 0, 'no images in the section');
    const steps = await sec.locator('li').evaluateAll(els => els.map(e => {
      const p = e.querySelector('p'); const n = e.querySelector('.num');
      return { num: n?.textContent?.trim(), title: e.querySelector('h3')?.textContent?.trim(), text: p?.textContent?.trim(),
        bg: getComputedStyle(e).backgroundColor, color: getComputedStyle(p).color };
    }));
    assert.deepEqual(steps.map(s => s.num), ['1', '2', '3', '4']);
    assert.deepEqual(steps.map(s => s.title), ['Apply and pay', 'Set up your page', 'Bring three, get three', 'Tell us what it made you']);
    const lum = (c) => { const [r, g, bl] = c.match(/[\d.]+/g).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * bl) / 255; };
    for (const s of steps) {
      assert.ok(s.text.length > 40, 'step has its description');
      const alpha = Number((s.bg.match(/rgba\([^)]*,\s*([\d.]+)\)/) ?? [])[1] ?? 1);
      assert.ok(alpha < 0.2 || lum(s.bg) < 0.3, `card stays dark (${s.bg})`);
      assert.ok(lum(s.color) > 0.7, `description is light text (${s.color})`);
    }
    const apply = sec.locator('a[href="/join"]');
    assert.equal(await apply.count(), 1, 'apply button in the section');
  } finally { await b.close(); }
});
