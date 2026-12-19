// Steven, 19 December 2026 (03:07 UTC): visitors can look around but only a little, enough to want to come inside. 03:42 UTC: a member's own
// page stays open to everyone. Needs ADMIN_CRED (see admin-login.mjs); the dev site has more than 8 members and 5 posts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const count = (html, re) => (html.match(re) ?? []).length;

test('a visitor sees a short preview with a join invitation, a member sees everything, and member pages stay open', async () => {
  const members = await (await fetch(WEB + '/members')).text();
  assert.match(members, /data-testid="join-teaser"/);
  assert.match(members, /That&#x27;s just the first few|That's just the first few/);
  const visitorCards = count(members, /class="card member"/g);
  assert.ok(visitorCards > 0 && visitorCards <= 8, `visitor saw ${visitorCards} member cards`);

  const social = await (await fetch(WEB + '/social')).text();
  assert.match(social, /data-testid="join-teaser"/);

  const slug = (members.match(/href="\/m\/([a-z0-9-]+)"/) ?? [])[1];
  assert.ok(slug, 'a member page link');
  const page = await fetch(WEB + '/m/' + slug);
  assert.equal(page.status, 200);
  assert.doesNotMatch(await page.text(), /data-testid="join-teaser"/);

  const { cookie } = await adminSession();
  const full = await (await fetch(WEB + '/members', { headers: { cookie } })).text();
  assert.doesNotMatch(full, /data-testid="join-teaser"/);
  assert.ok(count(full, /class="card member"/g) > visitorCards, 'a member sees more than the preview');
  const fullSocial = await (await fetch(WEB + '/social', { headers: { cookie } })).text();
  assert.doesNotMatch(fullSocial, /data-testid="join-teaser"/);
});
