// RR-118 (S25-0598): the admin console tab CRM permissions shows the role table and business teams; the office changes a person's CRM
// role and then removes their access, each with a reason in the audit log; and a security administrator ends a break-glass access grant
// early. Needs ADMIN_CRED (super administrator).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

test('an administrator changes and removes a person\'s CRM access and ends an access grant', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0];
  const stamp = Date.now(); const name = `Perm Mate ${stamp}`; const email = `perm${stamp}@example.org`;
  const reg = await fetch(API + '/v1/auth/register', { method: 'POST', headers: base, body: JSON.stringify({ email, password: 'Correct-Horse-Battery-71', displayName: name }) });
  assert.ok(reg.status < 300, await reg.clone().text());
  assert.ok((await fetch(API + `/v1/businesses/${biz.id}/team`, { method: 'POST', headers: h, body: JSON.stringify({ email, role: 'sales_rep' }) })).status < 300);
  const reason = `Website test ${stamp}, owner asked by phone`;
  const g = await (await fetch(API + '/v1/admin/access-grants', { method: 'POST', headers: h, body: JSON.stringify({ businessId: biz.id, reason, hours: 1 }) })).json();
  assert.ok(g.id, JSON.stringify(g));
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + `/portal/admin?tab=crmperms&q=${encodeURIComponent(name)}`);
    assert.match(await p.getByTestId('crm-roles').innerText(), /Sales representative\tRecords assigned to them or to no one\tRecords assigned to them or to no one\tCannot delete\./);
    const person = () => p.getByTestId('crm-team-person').filter({ hasText: name });
    assert.equal(await person().getAttribute('data-role'), 'sales_rep');
    await person().getByLabel(`New CRM role for ${name}`).selectOption('assistant');
    await person().getByLabel(`Reason for ${name}`).fill(reason);
    await person().getByRole('button', { name: 'Save' }).click();
    await p.locator('[data-testid=crm-team-person][data-role=assistant]', { hasText: name }).waitFor();
    assert.equal((await (await fetch(API + `/v1/businesses/${biz.id}/team`, { headers: h })).json()).team.find(x => x.name === name).role, 'assistant');
    await person().getByLabel(`New CRM role for ${name}`).selectOption('remove');
    await person().getByLabel(`Reason for ${name}`).fill(reason);
    await person().getByRole('button', { name: 'Save' }).click();
    await p.getByTestId('crm-team-person').filter({ hasText: name }).waitFor({ state: 'detached' });
    assert.equal((await (await fetch(API + `/v1/businesses/${biz.id}/team`, { headers: h })).json()).team.some(x => x.name === name), false);
    const log = (await (await fetch(API + `/v1/admin/audit?targetType=user&limit=50`, { headers: h })).json()).entries.filter(e => e.detail?.reason === reason).map(e => e.action);
    assert.deepEqual(log.sort(), ['admin.crm_access_removed', 'admin.crm_role_changed']);

    const grant = () => p.getByTestId('access-grant').filter({ hasText: reason });
    assert.match(await grant().innerText(), /Active/);
    await grant().getByLabel('Reason to end access').fill('Website test finished, access not needed');
    await grant().getByRole('button', { name: 'End access now' }).click();
    await p.getByTestId('access-grant').filter({ hasText: reason }).filter({ hasText: /Ended early/ }).waitFor();
  } finally {
    await b.close();
  }
});
