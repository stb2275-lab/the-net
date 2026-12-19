// RR-179 in the browser: a member applies to teach for their business with a credential; the education office approves one category and
// checks the credential; the member creates a course in that category, adds a quiz typed as plain text, and sends it in with the four
// confirmations; once published, the public Academy page lists it with "Taught by <name> of <business>", next to THE NET starter courses,
// and the course page shows the checked credential and the disclosure. Needs ADMIN_CRED.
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
  const email = `teach-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: `${name} Owner`, business: name, city: 'Dallas', industry: String(ind), services: 'Bid writing for city work', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Academy website test' }) })).status < 300);
  const lr = await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) });
  assert.equal(lr.status, 200, `member login: ${lr.status} ${await lr.clone().text()}`);
  return { name, token: (await lr.json()).token, businessId: ap.business.id };
}

test('apply to teach, office review, course with quiz, public listing', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now(); const biz = `Teach Biz ${stamp}`; const who = `Dana Reed ${stamp}`; const title = `Reading a city bid ${stamp}`;
  const m = await memberBusiness(h, biz);
  const b = await chromium.launch();
  try {
    const mc = await b.newContext(); await mc.addCookies([{ name: 'thenet_session', value: m.token, url: WEB }]); const p = await mc.newPage();
    await p.goto(WEB + '/portal/classroom?tab=mine');
    await p.getByTestId('teach-first').waitFor();
    await p.goto(WEB + '/portal/classroom?tab=teach');
    await p.getByTestId('teach-how').waitFor();
    const f = p.locator('#teach-apply');
    await f.locator('select[name="teachingAs"]').selectOption('business');
    await f.locator('select[name="businessId"]').selectOption(m.businessId);
    await f.locator('input[name="displayName"]').fill(who);
    await f.locator('textarea[name="bio"]').fill('Owner who teaches members how to read and answer city bids.');
    await f.locator('textarea[name="experience"]').fill('Fifteen years bidding city and county work in Dallas County.');
    await f.locator('input[name="categories:a"][value="govcon"]').check();
    await f.locator('input[name="categories:a"][value="grants"]').check();
    await f.locator('textarea[name="disclosure"]').fill(`${who} sells bid writing services.`);
    await f.locator('input[name="credentials[0].label"]').fill('Certified Public Accountant');
    await f.locator('input[name="credentials[0].issuer"]').fill('Texas State Board of Public Accountancy');
    await f.locator('input[name="credentials[0].number"]').fill('TX-55555');
    await f.getByRole('button', { name: 'Send application' }).click();
    await p.waitForURL(/okm=teachApplied/);
    assert.match(await p.getByTestId('teach-status').innerText(), /With the education office/i);

    const ac = await b.newContext(); await ac.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const o = await ac.newPage();
    await o.goto(WEB + '/portal/classroom?tab=office');
    const card = o.getByTestId('office-instructor').filter({ hasText: who });
    await card.waitFor();
    assert.match(await card.innerText(), new RegExp(`Teaching for ${biz}`));
    await card.locator('input[name="categories:a"][value="grants"]').uncheck();
    await card.locator('select[name^="credentialChecks."]').selectOption('checked');
    await card.locator('select[name="decision"]').selectOption('approve');
    await card.getByRole('button', { name: 'Save decision' }).click();
    await o.waitForURL(/okm=instructorReviewed/);

    await p.goto(WEB + '/portal/classroom?tab=teach');
    const st = await p.getByTestId('teach-status').innerText();
    assert.match(st, /Approved to teach/i); assert.match(st, /Government contracting/); assert.doesNotMatch(st, /Grant writing/); assert.match(st, /Checked/i);
    await p.goto(WEB + '/portal/classroom?tab=mine');
    const cf = p.locator('#create-course');
    assert.deepEqual(await cf.locator('select[name="category"] option').allInnerTexts(), ['Government contracting']);
    await cf.locator('input[name="title"]').fill(title);
    await cf.locator('textarea[name="summary"]').fill('Where the scope, dates and forms are in a city bid.');
    await cf.locator('select[name="access"]').selectOption('free');
    await cf.getByRole('button', { name: 'Create course' }).click();
    await p.waitForURL(/classroom\?id=/);
    const courseId = new URL(p.url()).searchParams.get('id');
    await p.locator('input[name="title"]').last().fill('Start');
    await p.getByRole('button', { name: 'Add module' }).click();
    await p.getByTestId('quiz-help').waitFor();
    const lf = p.locator('form').filter({ has: p.getByTestId('quiz-help') });
    await lf.locator('input[name="title"]').fill('Check');
    await lf.locator('select[name="kind"]').selectOption('quiz');
    await lf.locator('textarea[name="quizText"]').fill('Where is the scope of work\nSection A\n*Section C\n\nWho answers questions about the bid\n*The contact named in the solicitation\nAny city employee');
    await lf.getByRole('button', { name: 'Add lesson' }).click();
    await Promise.race([p.locator('fieldset legend').first().waitFor(), p.locator('.flash.bad').waitFor().then(async () => assert.fail(await p.locator('.flash.bad').innerText()))]);
    assert.equal(await p.locator('fieldset legend').count(), 2);
    const send = p.locator('#send-course');
    for (const n of ['ownMaterial', 'educationOnly', 'noPromises', 'disclosureCurrent']) await send.locator(`input[name="confirm.${n}:b"]`).check();
    await send.getByRole('button', { name: 'Send for approval' }).click();
    await p.waitForURL(/okm=courseSent/);
    const pub = await fetch(API + `/v1/classroom/courses/${courseId}/status`, { method: 'POST', headers: h, body: JSON.stringify({ status: 'published' }) });
    assert.ok(pub.status < 300, await pub.clone().text());

    const v = await (await b.newContext()).newPage();
    await v.goto(WEB + '/academy');
    const course = v.getByTestId('academy-course').filter({ hasText: title });
    assert.match(await course.innerText(), new RegExp(`Taught by ${who} of ${biz}`));
    assert.ok(await v.getByTestId('academy-course').filter({ hasText: 'Disputing errors on your credit report' }).count() >= 1);
    assert.match(await v.getByTestId('academy-cat').filter({ hasText: 'Personal credit' }).first().innerText(), /Presented by THE NET/);
    assert.match(await v.getByTestId('academy-notice').innerText(), /Education only/);

    await p.goto(WEB + `/portal/classroom?id=${courseId}`);
    const tp = await p.getByTestId('course-teacher-panel').innerText();
    assert.match(tp, /Certified Public Accountant, Texas State Board of Public Accountancy/); assert.match(tp, /checked by THE NET/);
    assert.doesNotMatch(tp, /TX-55555/);
    assert.match(await p.getByTestId('teacher-disclosure').innerText(), /sells bid writing services/);
  } finally { await b.close(); }
});
