// RR-92: Governance page fixes found by the mobile app thread. An open recognition award (status nominations) shows the Nominate form and
// Close nominations and review; an open group purchase (status open) shows the interest form; ad review buttons show only with ads.manage
// (a member without it is covered by apps/api/test/governance-ads-review.test.ts). Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('an open award can be nominated for and moved to review from the website', async () => {
  const { h, cookie } = await adminSession();
  const title = `Top Connector test ${Date.now()}`;
  const made = await fetch(API + '/v1/governance/awards', { method: 'POST', headers: h, body: JSON.stringify({ category: 'Top Business Connector', title, criteria: 'Most accepted referrals with closed business.', period: '2027 Q1' }) });
  assert.ok(made.status < 300, await made.clone().text()); const id = (await made.json()).id;
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/governance?tab=recognition');
    const panel = p.locator('.panel', { hasText: title }).first();
    await panel.waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Nominate' }).count(), 1);
    assert.equal(await panel.getByLabel('Why they deserve it').count(), 1);
    await panel.getByRole('button', { name: 'Close nominations and review' }).click();
    await p.locator('.panel', { hasText: title }).getByRole('button', { name: 'Record decision' }).waitFor();
    const after = p.locator('.panel', { hasText: title }).first();
    assert.match(await after.innerText(), /Review/);
    assert.equal(await after.getByRole('button', { name: 'Nominate' }).count(), 0);

    // Group buying: an open purchase takes the member's interest.
    const gb = await fetch(API + '/v1/governance/group-buys', { method: 'POST', headers: h, body: JSON.stringify({ title: `Paper group buy ${Date.now()}`, item: 'Copy paper', unit: 'case' }) });
    assert.ok(gb.status < 300, await gb.clone().text());
    await p.goto(WEB + '/portal/governance?tab=groupbuy');
    const g = p.locator('.panel', { hasText: 'Copy paper' }).first();
    await g.waitFor();
    assert.equal(await g.getByRole('button', { name: 'Save my interest' }).count(), 1);
    // Advertising: an administrator with ads.manage sees the review buttons.
    await p.goto(WEB + '/portal/governance?tab=ads');
    await p.getByRole('heading', { name: 'Placements' }).waitFor();
    assert.ok(await p.getByRole('button', { name: 'Ended' }).count() + await p.getByRole('button', { name: 'Approved' }).count() > 0);
  } finally {
    await b.close();
    await fetch(API + `/v1/governance/awards/${id}/status`, { method: 'POST', headers: h, body: JSON.stringify({ status: 'closed' }) }).catch(() => {});
  }
});
