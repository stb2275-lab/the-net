// Steven, 19 December 2026 (03:12 UTC): an Incubator tab with a full incubator inside it. A new owner applies from the public page, the office
// places them in a cohort, a member volunteer mentors them and signs off training, and they graduate with a certificate anyone can check.
// Needs ADMIN_CRED (see admin-login.mjs); the administrator owns an active member business, so it can volunteer as the mentor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { adminSession } from './admin-login.mjs';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('apply on the public page, get placed, mentored and signed off, then graduate with a checkable certificate', async () => {
  const { h, cookie } = await adminSession();
  const pub = await (await fetch(WEB + '/incubator')).text();
  assert.match(pub, /data-testid="incubator-how"/);
  assert.match(pub, /data-testid="incubator-apply"/);
  assert.match(pub, /href="\/incubator"/);
  assert.match(pub, /Can&#x27;t afford membership dues yet|Can't afford membership dues yet/);

  const stamp = Date.now();
  const cohortName = `Test Cohort ${stamp}`;
  const c = await (await fetch(API + '/v1/incubator/admin/cohorts', { method: 'POST', headers: h, body: JSON.stringify({ name: cohortName, startsOn: day(-3), endsOn: day(60), capacity: 10, attendanceRequired: 75 }) })).json();
  assert.ok(c.id);
  assert.equal((await fetch(API + `/v1/incubator/admin/cohorts/${c.id}/status`, { method: 'POST', headers: h, body: JSON.stringify({ status: 'open' }) })).status, 200);

  const name = `Young Owner ${stamp}`;
  const b = await chromium.launch();
  try {
    const v = await (await b.newContext()).newPage();
    await v.goto(WEB + '/incubator');
    await v.locator('[data-testid="incubator-apply"] input[name="name"]').fill(name);
    await v.locator('[data-testid="incubator-apply"] input[name="email"]').fill(`incubator-${stamp}@example.org`);
    await v.locator('[data-testid="incubator-apply"] input[name="password"]').fill('Incubator-pass-2026!');
    await v.locator('[data-testid="incubator-apply"] select[name="stage"]').selectOption('idea');
    await v.locator('[data-testid="incubator-apply"] select[name="cohortId"]').selectOption(c.id);
    await v.locator('[data-testid="incubator-apply"] textarea[name="businessIdea"]').fill('A mobile car detailing service for apartment complexes in Arlington.');
    await v.locator('[data-testid="incubator-apply"] textarea[name="goals"]').fill('Learn pricing, get my first ten customers and set up my books.');
    await v.locator('[data-testid="incubator-apply"] input[name="needsFreeMembership"]').check();
    await v.locator('[data-testid="incubator-apply"] button').click();
    await v.waitForURL(/\/portal\/incubator/);
    assert.match(await v.locator('[data-testid="inc-no-enrollment"]').innerText(), /With the incubator team/i);

    const a = await (await b.newContext()).newPage();
    await a.context().addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]);
    await a.goto(WEB + '/portal/admin?tab=incubator');
    const cohortCard = a.locator('[data-testid="inc-admin-cohort"]', { hasText: cohortName });
    await cohortCard.locator('input[name="title"]').first().fill('Price your first offer');
    await Promise.all([a.waitForURL(/[?&](ok|err)=/), cohortCard.getByRole('button', { name: 'Add', exact: true }).click()]);
    assert.doesNotMatch(a.url(), /err=/);
    await a.goto(WEB + '/portal/admin?tab=incubator');
    const appCard = a.locator('[data-testid="inc-admin-app"]', { hasText: name });
    assert.match(await appCard.innerText(), /Asked for a free membership/i);
    await appCard.locator('select[name="cohortId"]').selectOption(c.id);
    await Promise.all([a.waitForURL(/[?&](ok|err)=/), appCard.getByRole('button', { name: 'Accept' }).click()]);
    assert.doesNotMatch(a.url(), /err=/);

    const offer = await fetch(API + '/v1/incubator/mentor/apply', { method: 'POST', headers: h, body: JSON.stringify({ expertise: ['Pricing', 'Sales'], bio: 'Twenty years running a service business in Fort Worth.' }) });
    assert.ok([201, 409].includes(offer.status));
    const adm = await (await fetch(API + '/v1/incubator/admin', { headers: h })).json();
    const me = await (await fetch(API + '/v1/incubator/me', { headers: h })).json();
    if (me.mentor.status !== 'approved') assert.equal((await fetch(API + `/v1/incubator/admin/mentors/${me.mentor.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve' }) })).status, 200);
    assert.ok(adm.cohorts.find(x => x.id === c.id).enrollments.some(e => e.name === name));

    await a.goto(WEB + '/portal/admin?tab=incubator');
    const row = a.locator('[data-testid="inc-admin-enr"]', { hasText: name });
    await row.locator('select[name="mentorId"]').selectOption(me.mentor.id);
    await Promise.all([a.waitForURL(/[?&](ok|err)=/), row.getByRole('button', { name: 'Match' }).click()]);
    assert.doesNotMatch(a.url(), /err=/);

    await a.goto(WEB + '/portal/incubator?tab=mentor');
    const mentee = a.locator('[data-testid="inc-mentee"]', { hasText: name });
    await Promise.all([a.waitForURL(/[?&](ok|err)=/), mentee.getByRole('button', { name: 'Sign off' }).click()]);
    assert.doesNotMatch(a.url(), /err=/);
    assert.match(await a.locator('[data-testid="inc-mentee"]', { hasText: name }).innerText(), /1 of 1 signed off/);

    await v.goto(WEB + '/portal/incubator');
    assert.match(await v.locator('[data-testid="inc-progress"]').innerText(), /1 of 1 signed off/);
    assert.match(await v.locator('[data-testid="inc-enrollment"]').innerText(), /Your mentor:/);

    await a.goto(WEB + '/portal/admin?tab=incubator');
    await Promise.all([a.waitForURL(/[?&](ok|err)=/), a.locator('[data-testid="inc-admin-enr"]', { hasText: name }).getByRole('button', { name: 'Graduate' }).click()]);
    assert.doesNotMatch(a.url(), /err=/);
    assert.match(await a.locator('[data-testid="inc-admin-enr"]', { hasText: name }).innerText(), /Graduated/i);

    await v.goto(WEB + '/portal/incubator');
    const href = await v.locator('[data-testid="inc-cert-link"] a').getAttribute('href');
    assert.match(href, /^\/incubator\/certificate\/[A-Z0-9]{10}$/);
    const cert = await (await fetch(WEB + href)).text();
    assert.match(cert, new RegExp(name));
    assert.match(cert, new RegExp(cohortName));
    assert.equal((await fetch(WEB + '/incubator/certificate/ZZZZZZZZZZ')).status, 404);
  } finally { await b.close(); }
});
