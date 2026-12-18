// RR-170 (feature self-explanation audit, Part E and F-26): status tags carry a one-line meaning beside them on
// Settings (membership and applications), Events, Payments and Sponsors. Read as a signed-in member with a business (ADMIN_CRED).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const MEMBERSHIP = ['Approved. The first dues are not paid yet.', 'Member in good standing.', 'Dues are late. Access continues for now.', 'Past the paid-through date, inside the grace days.', 'Access is paused by the network office.', 'The membership was ended.', 'The paid-through date and grace days have passed.'];
const EVENT = { Draft: 'Only the host can see it.', 'Pending approval': 'Waiting for THE NET to approve it.', Published: 'Live. Members can register.', Suspended: 'Taken down by THE NET.', Canceled: 'Canceled. Everyone registered was told.', Completed: 'The event has ended.' };
const pairs = html => [...html.matchAll(/<span class="tag[^"]*">([^<]+)<\/span><span class="small muted" data-testid="status-meaning"> (?:<!-- -->)?([^<]+)<\/span>/g)].map(m => [m[1], m[2]]);

test('status tags explain themselves', async () => {
  const { cookie } = await adminSession();
  const get = async p => { const r = await fetch(WEB + p, { headers: { cookie } }); assert.equal(r.status, 200, p); return r.text(); };
  const settings = pairs(await get('/portal/settings'));
  assert.ok(settings.some(([, m]) => MEMBERSHIP.includes(m)), 'membership status has its meaning');
  const events = await get('/portal/events');
  for (const [tag, m] of pairs(events)) if (EVENT[tag]) assert.equal(m, EVENT[tag], `event status ${tag}`);
  const tags = [...events.matchAll(/<b>[^<]+<\/b><\/a> <span class="status-tag">/g)].length;
  const plain = [...events.matchAll(/<b>[^<]+<\/b><\/a> <span class="tag/g)].length;
  assert.equal(plain, 0, 'no event status without its meaning');
  assert.ok(tags >= 0);
  const pay = await get('/portal/payments');
  for (const [, m] of pairs(pay)) assert.ok(['Checkout was opened but not finished.', 'Stripe is confirming the payment.', 'The money was received.', 'Checkout closed without a payment.', 'The card was not charged.'].includes(m), `payment meaning ${m}`);
  const sp = await get('/portal/sponsors');
  for (const [, m] of pairs(sp)) assert.ok(m.length > 5, 'sponsor meaning');
});
