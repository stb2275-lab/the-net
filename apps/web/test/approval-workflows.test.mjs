// RR-119 (S25-0611): the admin console tab Approval workflows shows how many administrators each kind of item needs and saves the setting;
// a public event waiting for approval is listed there and approved with a reason. The setting is saved as one administrator so other tests
// running at the same time are not affected; two-administrator approval is covered by the API tests. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('approval workflow settings and approving a public event from the console', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0];
  const stamp = Date.now(); const title = `Approval mixer ${stamp}`;
  const day = (d, hh) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(hh, 0, 0, 0); return x.toISOString(); };
  const ev = await (await fetch(API + '/v1/events', { method: 'POST', headers: h, body: JSON.stringify({ organizerBusinessId: biz.id, kind: 'networking', title, description: 'Meet members',
    startsAt: day(500, 23), endsAt: day(501, 1), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', visibility: 'public', guestEligibility: 'public' }) })).json();
  assert.ok(ev.id, JSON.stringify(ev));
  const pub = await (await fetch(API + `/v1/events/${ev.id}/publish`, { method: 'POST', headers: h, body: '{}' })).json();
  assert.equal(pub.status, 'pending_approval', JSON.stringify(pub));
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=approvals');
    const rows = p.getByTestId('approval-policy');
    assert.deepEqual(await rows.evaluateAll(xs => xs.map(x => x.getAttribute('data-kind'))), ['membership_application', 'course', 'event']);
    const course = p.locator('[data-testid=approval-policy][data-kind=course]');
    assert.match(await course.innerText(), /Classroom courses\tcourses\.approve/);
    await course.getByLabel('Approvals needed for Classroom courses').selectOption('1');
    await course.getByRole('button', { name: 'Save' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('[data-testid=approval-policy][data-kind=course]').innerText(), /\w+ \d{1,2}, \d{4} by /);
    const audit = (await (await fetch(API + '/v1/admin/audit?targetType=approval_policy&targetId=course&limit=5', { headers: h })).json()).entries;
    assert.equal(audit[0].action, 'admin.approval_workflow_changed');
    assert.deepEqual(audit[0].detail, { from: 1, to: 1 });

    const row = p.getByTestId('event-approval').filter({ hasText: title });
    assert.match(await row.innerText(), new RegExp(`${biz.name}`));
    await row.getByLabel(`Reason to approve ${title}`).fill('Meets the event standards');
    await row.getByRole('button', { name: 'Approve' }).click();
    await p.getByTestId('event-approval').filter({ hasText: title }).waitFor({ state: 'detached' });
    assert.equal((await (await fetch(API + `/v1/events/${ev.id}`, { headers: h })).json()).event.status, 'published');
  } finally {
    await b.close();
    await fetch(API + `/v1/events/${ev.id}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'cancel', reason: 'Approval workflow website test finished' }) });
  }
});
