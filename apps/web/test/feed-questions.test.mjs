// RR-142 (C21-0029; matching member app R-140) in the browser: a member asks a question from the Questions and answers view, two members
// answer it on the post page, the member who asked marks one as the answer (shown first, Answered), the filter counts move, and the mark comes off.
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
  const email = `question-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: `${name} Owner`, business: name, city: 'Dallas', industry: String(ind), services: 'Question test', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Question website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { name, token: login.token, businessId: ap.business.id };
}
const page = async (b, m) => { const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: m.token, url: WEB }]); return c.newPage(); };



test('questions and answers: ask from the feed, two members answer, the asker marks one, moves the mark off, and the filters count', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const a = await memberBusiness(h, `Question Asker ${stamp}`); const x = await memberBusiness(h, `Question Electric ${stamp}`); const y = await memberBusiness(h, `Question Plumbing ${stamp}`);
  const text = `Who installs commercial EV chargers in Plano ${stamp}`;
  const b = await chromium.launch();
  try {
    const p = await page(b, a);
    await p.goto(WEB + '/portal/feed?filter=questions');
    const count = async (pg, k) => Number((await pg.locator(`[data-qfilter="${k}"]`).innerText()).match(/\((\d+)\)/)[1]);
    const before = { all: await count(p, 'all'), waiting: await count(p, 'waiting'), answered: await count(p, 'answered') };
    await p.getByRole('link', { name: 'Ask a question' }).click(); await p.waitForURL(/ask=1/);
    assert.equal(await p.locator('#composer select[name="kind"]').inputValue(), 'question');
    await p.locator('#composer textarea[name="body"]').fill(text);
    await p.locator('#composer').getByRole('button', { name: 'Post', exact: true }).click();
    await p.waitForLoadState('networkidle');
    await p.goto(WEB + '/portal/feed?filter=questions');
    assert.equal(await count(p, 'all'), before.all + 1); assert.equal(await count(p, 'waiting'), before.waiting + 1);
    const art = p.locator('article', { hasText: text });
    assert.match(await art.getByTestId('question-status').innerText(), /Waiting for an answer\s+0 answers/i);
    const href = await art.getByRole('link', { name: 'Answer', exact: true }).getAttribute('href');
    const url = WEB + href.replace(/#answer$/, '');

    for (const [m, ans] of [[x, 'We install them, licensed in Texas.'], [y, 'Ask our partner in Frisco.']]) {
      const q = await page(b, m); await q.goto(url);
      assert.equal(await q.locator('[data-testid="comments"] h2').innerText(), 'Answers');
      await q.getByLabel('Your answer').fill(ans); await q.getByRole('button', { name: 'Post answer' }).click(); await q.waitForURL(/ok=/);
      assert.equal(await q.getByRole('button', { name: 'Mark as the answer' }).count(), 0);
    }
    await p.goto(url);
    assert.match(await p.getByTestId('question-status').innerText(), /Waiting for an answer\s+2 answers/i);
    await p.locator('[data-answer="Ask our partner in Frisco."]').getByRole('button', { name: 'Mark as the answer' }).click(); await p.waitForURL(/ok=/); await p.goto(url);
    assert.match(await p.getByTestId('question-status').innerText(), /Answered\s+2 answers/i);
    const first = p.getByTestId('answer').first();
    assert.match(await first.innerText(), /Ask our partner in Frisco\./); assert.match(await first.innerText(), /Marked as the answer/i);
    await p.goto(WEB + '/portal/feed?filter=questions&answered=answered');
    assert.equal(await count(p, 'answered'), before.answered + 1);
    assert.equal(await p.locator('article', { hasText: text }).count(), 1);
    await p.goto(url);
    await p.getByRole('button', { name: 'Take off the mark' }).click(); await p.waitForURL(/ok=/); await p.goto(url);
    assert.match(await p.getByTestId('question-status').innerText(), /Waiting for an answer/i);
    assert.equal(await p.getByTestId('marked-answer').count(), 0);
  } finally {
    await b.close();
    for (const m of [a, x, y]) await fetch(API + `/v1/admin/membership/complimentary/${m.businessId}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Question website test finished' }) }).catch(() => {});
  }
});
