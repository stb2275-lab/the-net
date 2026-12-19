// RR-186 (Steven, 19 December 2026 03:29 UTC, relayed: the front page must sound like a person wrote it, not corny and not like AI):
// the home page headings, steps and empty-state lines are in plain words, and the old stiff phrases are gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

test('the home page uses the plain wording', async () => {
  const html = (await (await fetch(WEB + '/')).text()).replace(/<!-- -->/g, '');
  for (const s of ['DFW business owners who', 'What members have made from each other', 'How joining works', 'Apply and pay', 'Tell us what it made you'])
    assert.ok(html.includes(s), `shows: ${s}`);
  for (const s of ['Membership, by design', 'Everything a member uses, in one place', 'seen, referred', 'Measure what it brings', 'Bring three. Share audiences. Get seen.'])
    assert.ok(!html.includes(s), `no longer shows: ${s}`);
});
