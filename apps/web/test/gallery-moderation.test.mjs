// Event Gallery: clips post right away; an administrator can take one down or stop a business posting clips, each with a reason.
// Needs ADMIN_CRED (see admin-login.mjs). The clip this test posts is taken down at the end so it does not stay in the public gallery.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a posted clip is in the gallery at once and the Moderation page can take it down and stop the business posting', async () => {
  const { h, cookie } = await adminSession();
  // The administrator's own listed business: the first business in the directory can be one another test file is creating at the same moment.
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses.find(b => ['active', 'past_due', 'grace'].includes(b.membershipStatus));
  assert.ok(biz, 'the administrator has a business in standing');
  const made = await fetch(API + '/v1/spotlight/library', { method: 'POST', headers: h, body: JSON.stringify({ businessId: biz.id, kind: 'clip', title: 'Gallery moderation check', url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' }) });
  assert.equal(made.status, 201, await made.clone().text());
  const id = (await made.json()).id;
  const pub = await (await fetch(API + '/v1/spotlight/clips', { headers: h })).json();
  assert.ok(pub.clips.some(c => c.id === id), 'clip shows in the gallery with no approval');

  const page = await (await fetch(WEB + '/portal/moderation', { headers: { cookie } })).text();
  assert.match(page, /Event Gallery/);
  assert.match(page, /Clips post right away with no approval/);
  assert.match(page, /Gallery moderation check/);
  assert.match(page, /Take down/);
  assert.match(page, /Stop this business posting clips/);

  const down = await fetch(API + `/v1/spotlight/gallery/clips/${id}/take-down`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Automated check of the take down button' }) });
  assert.equal(down.status, 200, await down.clone().text());
  const after = await (await fetch(API + '/v1/spotlight/clips', { headers: h })).json();
  assert.ok(!after.clips.some(c => c.id === id), 'taken down clip is gone from the gallery');
  const page2 = await (await fetch(WEB + '/portal/moderation', { headers: { cookie } })).text();
  assert.match(page2, /Restore/);
  const lib = await (await fetch(WEB + '/portal/library', { headers: { cookie } })).text();
  assert.match(lib, /Clips go into the Event Gallery as soon as they are posted/);
});
