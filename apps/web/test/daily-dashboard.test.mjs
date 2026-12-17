// A-05 personalized daily dashboard on the member home page: real counts and panels from the member's own records, every panel link opens a real
// page, and the weekly business development report shows actual counts. An overdue CRM task appears in Outstanding tasks and leaves once done. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('the home page is a personalized daily dashboard built from the member\'s own records', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const title = 'Daily dashboard test call ' + Date.now();
  const task = await (await fetch(API + `/v1/crm/${biz}/tasks`, { method: 'POST', headers: h, body: JSON.stringify({ title, dueAt: new Date(Date.now() - 2 * 864e5).toISOString() }) })).json();
  const taskId = task.id ?? task.task?.id;
  assert.ok(taskId, JSON.stringify(task));
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal?v=1');
    const body = await p.locator('main').innerText();
    assert.doesNotMatch(body, /Not yet|appear here once/);
    const api = await (await fetch(API + `/v1/dashboard?businessId=${biz}`, { headers: h })).json();
    const counts = await p.getByTestId('dash-counts').innerText();
    assert.match(counts, new RegExp(`${api.counts.outstandingTasks}\\s*Outstanding tasks`, 'i'));
    assert.match(counts, new RegExp(`${api.counts.sharesGiven}\\s*Shares given`, 'i'));
    for (const id of ['matches', 'messages', 'referrals', 'tasks', 'grants', 'contracts', 'lessons', 'announcements', 'collaboration', 'marketplace'])
      await p.getByTestId('dash-' + id).waitFor();
    const tasks = p.getByTestId('dash-tasks');
    assert.ok((await tasks.innerText()).includes(title));
    assert.match(await tasks.innerText(), /Overdue/i);
    const weekly = await p.getByTestId('dash-weekly').innerText();
    for (const label of ['Engagement', 'Introductions', 'Opportunities', 'Referrals received', 'One to ones held', 'Contract opportunities added'])
      assert.ok(weekly.toLowerCase().includes(label.toLowerCase()), label);
    const links = { matches: /\/portal\/introductions/, messages: /\/portal\/messages/, referrals: /\/portal\/referrals/, tasks: /\/portal\/crm/, grants: /\/portal\/grants/,
      contracts: /\/portal\/bids/, lessons: /\/portal\/classroom/, announcements: /\/portal\/feed/, marketplace: /\/portal\/network/ };
    for (const [id, re] of Object.entries(links)) {
      await p.goto(WEB + '/portal?v=' + id);
      await p.getByTestId('dash-' + id).locator('h2 + a').click();
      await p.waitForURL(re);
      assert.doesNotMatch(await p.locator('body').innerText(), /page not found|404/i, id);
    }
    await fetch(API + `/v1/crm/${biz}/tasks/${taskId}`, { method: 'PATCH', headers: h, body: JSON.stringify({ status: 'done' }) });
    await p.goto(WEB + '/portal?v=done');
    assert.ok(!(await p.getByTestId('dash-tasks').innerText()).includes(title), 'a finished task leaves the dashboard');
  } finally {
    await b.close();
    await fetch(API + `/v1/crm/${biz}/tasks/${taskId}`, { method: 'PATCH', headers: h, body: JSON.stringify({ status: 'done' }) });
  }
});
