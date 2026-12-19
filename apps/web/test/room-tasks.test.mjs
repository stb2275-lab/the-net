// RR-141 (C21-0211) in the browser: in a collaboration room, a member adds tasks for a person in the room with due dates (Open, Overdue),
// the person assigned sees "For you" and marks it done, the person who added it reopens and reassigns it, and the room history lists each step.
// Needs ADMIN_CRED (to approve the test businesses).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function memberBusiness(h, name) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const email = `roomtask-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: `${name} Owner`, business: name, city: 'Dallas', industry: String(ind), services: 'Room task test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Room task website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}
const page = async (b, m) => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: m.token, url: WEB }]); return c.newPage(); };


const central = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + n * 864e5));
const api = (m, method, url, body) => fetch(API + url, { method, headers: { ...base, authorization: `Bearer ${m.token}` }, body: JSON.stringify(body ?? {}) });

test('room tasks: add a task for a person in the room, the person marks it done, the adder reopens and reassigns; history lists each step', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const a = await memberBusiness(h, `Room Task Lead ${stamp}`); const z = await memberBusiness(h, `Room Task Partner ${stamp}`);
  const room = (await (await api(a, 'POST', '/v1/spotlight/rooms', { name: `Task room ${stamp}`, kind: 'project', openToJoin: false, businessId: a.businessId })).json()).id;
  const inv = await (await api(a, 'POST', `/v1/spotlight/rooms/${room}/invites`, { businessId: z.businessId })).json();
  assert.equal((await api(z, 'POST', `/v1/spotlight/room-invites/${inv.id}`, { accept: true })).status, 200);
  const zid = (await (await fetch(API + '/v1/auth/me', { headers: { ...base, authorization: `Bearer ${z.token}` } })).json()).user.id;
  const b = await chromium.launch();
  try {
    const p = await page(b, a); const url = WEB + `/portal/rooms?id=${room}`;
    await p.goto(url);
    assert.equal(await p.getByTestId('task-summary').innerText(), 'No tasks yet');
    const add = async (title, who, due) => {
      const f = p.getByTestId('room-tasks');
      await f.getByLabel('Task', { exact: true }).fill(title); await f.getByLabel('Assign to').last().selectOption(who);
      if (due) await f.getByLabel('Due date (optional)').fill(due);
      await f.getByRole('button', { name: 'Add task' }).click(); await p.waitForURL(/ok=/); await p.goto(url);
    };
    await add('Send the drawings', zid, central(4));
    await add('Order the steel', zid, central(-2));
    assert.equal(await p.getByTestId('task-summary').innerText(), '0 of 2 tasks done');
    assert.match(await p.locator('[data-task="Order the steel"]').innerText(), /Overdue/i);
    assert.match(await p.locator('[data-task="Send the drawings"]').innerText(), new RegExp(`Open[\\s\\S]*For ${z.name} Owner · due `, "i"));

    const q = await page(b, z); await q.goto(url);
    const mine = q.locator('[data-task="Send the drawings"]');
    assert.equal(await mine.getAttribute('data-mine'), '1');
    assert.match(await mine.innerText(), /For you/);
    assert.equal(await mine.getByRole('button', { name: 'Reassign' }).count(), 0);
    await mine.getByRole('button', { name: 'Mark done' }).click(); await q.waitForURL(/ok=/); await q.goto(url);
    assert.equal(await q.getByTestId('task-summary').innerText(), '1 of 2 tasks done');
    assert.match(await q.locator('[data-task="Send the drawings"]').innerText(), /Done[\s\S]*done by/i);

    await p.goto(url);
    await p.locator('[data-task="Send the drawings"]').getByRole('button', { name: 'Reopen' }).click(); await p.waitForURL(/ok=/); await p.goto(url);
    const t = p.locator('[data-task="Send the drawings"]');
    const meId = (await (await fetch(API + '/v1/auth/me', { headers: { ...base, authorization: `Bearer ${a.token}` } })).json()).user.id;
    await t.getByLabel('Assign to').selectOption(meId); await t.getByRole('button', { name: 'Reassign' }).click(); await p.waitForURL(/ok=/); await p.goto(url);
    assert.match(await p.locator('[data-task="Send the drawings"]').innerText(), /Open[\s\S]*For you/i);
    const hist = await p.getByTestId('room-history').innerText();
    for (const re of [/reassigned task: Send the drawings, now assigned to /, /reopened task: Send the drawings/, /marked done: Send the drawings/, /added task: Order the steel/, /added task: Send the drawings, assigned to /])
      assert.match(hist, re);
  } finally {
    await b.close();
    for (const m of [a, z]) await fetch(API + `/v1/admin/membership/complimentary/${m.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Room task website test finished' }) }).catch(() => {});
  }
});
