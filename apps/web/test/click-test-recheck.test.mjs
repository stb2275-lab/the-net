// RR-202: items still open after the click-test recheck of 19 December 2026 (the-net-click-test/pass-1-findings.md, recheck at f7875c3).
// W-15 the /impact heading reads as a sentence. W-11 the Automations catalog no longer says an item waits on a feature THE NET already has.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const text = async (p) => (await (await fetch(WEB + p)).text()).replace(/<!-- -->/g, '').replace(/&#x27;/g, "'");

test('the impact page heading says who reports', async () => {
  const impact = await text('/impact');
  assert.match(impact, /Shown once three businesses report/);
  assert.doesNotMatch(impact, /Shown once three report</);
});

test('the Automations catalog lists nothing as waiting on appointments, Academy, Bring Three or payments', async () => {
  const r = await fetch(API + '/v1/crm/workflow-catalog', { headers: { 'x-thenet-association': 'the-net' } });
  assert.equal(r.status, 200);
  const c = await r.json();
  const all = [...c.triggers, ...c.actions];
  const waiting = all.filter(x => x.status === 'planned');
  for (const x of waiting) assert.doesNotMatch(x.note, /appointment booking|Bring Three routes|Academy|Stripe test mode|invoices/i, x.ghl);
  for (const k of ['appointment.booked', 'appointment.status', 'update_appointment']) assert.equal(all.find(x => x.key === k).status, 'built', k);
});
