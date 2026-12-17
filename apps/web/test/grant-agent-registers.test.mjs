// Grant Agent V4 package on the website (Steven, 2026-12-17: "build your grant agent out with this"): the assistance-only notice, Grants.gov search,
// industry and applicant type, the eligibility table that stops a for-profit applicant on a nonprofit-only notice, the compliance matrix, evidence ledger,
// tasks, the AI-use rule, the notice recheck and the award record. Needs ADMIN_CRED (the preview member's business).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a member runs a grant project through the eligibility table, matrix, evidence, tasks and award record', async () => {
  const { h, cookie } = await adminSession();
  const acked = (await (await fetch(API + '/v1/grants/advisory', { headers: h })).json()).acknowledged;
  const stamp = Date.now(); const name = `Flooring workforce grant ${stamp}`;
  const b = await chromium.launch(); let pid = '';
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]);
    const p = await c.newPage();
    await p.goto(WEB + '/portal/grants');
    if (!acked) {
      const adv = p.locator('form:has(h2:text("Grant preparation assistance only"))');
      assert.match(await adv.innerText(), /not a law firm, attorney, certified public accountant/);
      await adv.getByRole('button', { name: 'I have read and acknowledge this notice' }).click();
      await p.waitForURL(/ok=1/);
    }
    await p.goto(WEB + '/portal/grants?fresh=1');
    assert.equal(await p.locator('form:has(h2:text("Grant preparation assistance only"))').count(), 0, 'the notice is gone once acknowledged');

    const find = p.locator('div.panel:has(h2:text("Find grants on Grants.gov"))');
    await find.locator('input[name=q]').fill('workforce training');
    await find.getByRole('button', { name: 'Search' }).click();
    await p.waitForURL(/q=workforce/);
    const found = await p.locator('div.panel:has(h2:text("Find grants on Grants.gov"))').innerText();
    assert.ok(/could not be reached|answered with status/.test(found) || /results\./.test(found), found);

    const form = p.locator('form:has(h2:text("New grant project"))');
    await form.locator('input[name=name]').fill(name);
    await form.locator('input[name=funder]').fill('Texas Workforce Commission');
    await form.locator('select[name=sectorCode]').selectOption('23');
    await form.locator('select[name=applicantType]').selectOption('For-profit company');
    await form.getByRole('button', { name: 'Create project' }).click();
    await p.waitForURL(/id=[0-9a-f-]{36}.*ok=1/);
    pid = new URL(p.url()).searchParams.get('id');

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=eligibility`);
    const at = p.locator('form:has(h2:text("Applicant type"))');
    await at.locator('input[name="eligibleTypes:a"][value="Nonprofit"]').check();
    await at.getByRole('button', { name: 'Save applicant type' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Eligibility result"))').innerText(), /Fail[\s\S]*A for-profit applicant cannot proceed on this notice/i);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=eligibility&r=1`);
    const rule = p.locator('form:has(h2:text("Add a rule"))');
    await rule.locator('select[name=category]').selectOption('geography');
    await rule.locator('textarea[name=rule]').fill('Training must take place in Texas');
    await rule.locator('input[name=citation]').fill('Notice section 3');
    await rule.getByRole('button', { name: 'Add rule' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Rules from the notice"))').innerText(), /Training must take place in Texas[\s\S]*Unresolved/i);

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=matrix`);
    const mx = p.locator('form:has(h2:text("Add a requirement"))');
    await mx.locator('input[name=refNo]').fill('IV.2');
    await mx.locator('select[name=kind]').selectOption('form');
    await mx.locator('textarea[name=requirement]').fill('Signed application form');
    await mx.getByRole('button', { name: 'Add requirement' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Compliance matrix"))').innerText(), /IV\.2 Signed application form[\s\S]*Open/i);

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=evidence`);
    const ev = p.locator('form:has(h2:text("Add a claim"))');
    await ev.locator('input[name=claimNo]').fill('C1');
    await ev.locator('textarea[name=claim]').fill('Company employs 18 installers');
    await ev.locator('select[name=basis]').selectOption('documented');
    await ev.getByRole('button', { name: 'Add claim' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=evidence&a=2`);
    await p.locator('div.panel:has(h2:text("Evidence ledger"))').getByRole('button', { name: 'Approve' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Evidence ledger"))').innerText(), /C1 Company employs 18 installers[\s\S]*Approved/i);

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=tasks`);
    const tasks = p.locator('div.panel:has(h2:text("Tasks"))');
    assert.match(await tasks.innerText(), /Retrieve and verify controlling notice and amendments[\s\S]*Industry evidence: Contractor licenses/);

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=overview`);
    const ai = p.locator('form:has(h2:text("Industry and AI use"))');
    await ai.locator('select[name=aiPolicy]').selectOption('prohibited');
    await ai.locator('input[name=aiPolicyCite]').fill('Notice section 8');
    await ai.getByRole('button', { name: 'Save' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('form:has(h2:text("Industry and AI use"))').innerText(), /prohibits AI assistance/);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=overview&r=1`);
    const nc = p.locator('form:has(h2:text("Recheck the notice"))');
    await nc.locator('input[name=note]').fill('Listing checked, no amendments');
    await nc.getByRole('button', { name: 'Record the recheck' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('form:has(h2:text("Recheck the notice"))').innerText(), /Listing checked, no amendments/);

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=award`);
    const ae = p.locator('form:has(h2:text("Add an entry"))');
    await ae.locator('select[name=kind]').selectOption('receipt');
    await ae.locator('input[name=title]').fill('Tracking number GRANT12345');
    await ae.locator('input[name=occurredOn]').fill('2099-05-30');
    await ae.getByRole('button', { name: 'Add entry' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Receipt, decision and deadlines"))').innerText(), /Tracking number GRANT12345[\s\S]*Submission receipt \(applicant provided\)/i);

    const proj = await (await fetch(API + `/v1/grants/projects/${pid}`, { headers: h })).json();
    assert.equal(proj.eligibility.computed, 'fail');
    assert.ok(proj.releaseIssues.includes('Compliance item open IV.2: Signed application form'));
  } finally {
    await b.close();
    if (pid) { const { 'content-type': _ct, ...hd } = h; await fetch(API + `/v1/grants/projects/${pid}`, { method: 'DELETE', headers: hd }); }
  }
});
