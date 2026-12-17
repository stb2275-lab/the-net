// EI-16 Growth Advisor on the Member-to-Member Revenue page: findings from the member's own records with evidence, a plan for the week,
// and links that open real pages. An overdue CRM task shows up as needing attention and in the plan, and leaves once it is done. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('the Growth Advisor reads the member\'s own records and turns them into actions', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const task = await (await fetch(API + `/v1/crm/${biz}/tasks`, { method: 'POST', headers: h, body: JSON.stringify({ title: 'Growth advisor test follow-up', dueAt: new Date(Date.now() - 3 * 864e5).toISOString() }) })).json();
  const taskId = task.id ?? task.task?.id;
  assert.ok(taskId, JSON.stringify(task));
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/numbers');
    const adv = p.getByTestId('growth-advisor');
    await adv.waitFor();
    assert.equal(await adv.getByTestId('advice').count(), 12);
    for (const label of ['Referral conversion rate', 'Unanswered customer inquiries', 'Outstanding CRM follow-ups', 'Inactive business relationships', 'Social media engagement', 'Product listing performance', 'Service inquiries', 'Event participation', 'Spotlight performance', 'Business Matchmaker results', 'Revenue trends', 'Membership performance'])
      assert.ok((await adv.innerText()).includes(label), label);
    const crm = adv.locator('[data-key="crm_followups"]');
    const count = txt => { const m = txt.match(/(\d+) CRM tasks? past due/); return m ? Number(m[1]) : 0; };
    const before = count(await crm.innerText());
    assert.ok(before >= 1);
    assert.match(await crm.innerText(), /Needs attention/i);
    assert.match(await crm.innerText(), /Evidence: Open tasks in your CRM/);
    assert.match(await p.getByTestId('growth-plan').innerText(), /Clear the oldest overdue task/);
    await crm.getByRole('link', { name: 'Clear the oldest overdue task' }).click();
    await p.waitForURL(/\/portal\/crm/);
    await fetch(API + `/v1/crm/${biz}/tasks/${taskId}`, { method: 'PATCH', headers: h, body: JSON.stringify({ status: 'done' }) });
    const left = await (await fetch(API + `/v1/growth-advisor?businessId=${biz}`, { headers: h })).json();
    assert.equal(count(left.findings.find(f => f.key === 'crm_followups').finding), before - 1, 'finishing the task takes it out of the finding');
    await p.goto(WEB + '/portal/numbers?check=links');
    await p.getByRole('link', { name: 'Ask for an introduction to a compatible business' }).click();
    await p.waitForURL(/\/portal\/introductions/);
  } finally {
    await b.close();
    await fetch(API + `/v1/crm/${biz}/tasks/${taskId}`, { method: 'PATCH', headers: h, body: JSON.stringify({ status: 'done' }) });
  }
});
