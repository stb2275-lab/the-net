// RR-83 (S25-0449): the owner adds a sales representative on My Profile, sees the role and its CRM rights, changes the role
// and removes the person. Needs ADMIN_CRED (the administrator account owns a business).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('the owner manages the team and its CRM roles on My Profile', async () => {
  const { h, cookie } = await adminSession();
  const biz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const stamp = Date.now(); const email = `team${stamp}@example.org`; const name = `Team Mate ${stamp}`;
  const reg = await fetch(API + '/v1/auth/register', { method: 'POST', headers: { 'x-thenet-association': 'the-net', 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'Correct-Horse-Battery-71', displayName: name }) });
  const rj = await reg.json(); const uid = rj.userId ?? rj.user?.id;
  assert.ok(uid, JSON.stringify(rj));
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
    await p.goto(WEB + `/portal/profile?v=${stamp}`);
    const panel = p.getByTestId('team-panel');
    assert.match(await panel.innerText(), /Sales representative: Contacts and deals assigned to them or to no one/);
    await panel.getByLabel('Email of their THE NET account').fill(email);
    await panel.locator('select[name=role]').selectOption('sales_rep');
    await panel.getByRole('button', { name: 'Add or change role' }).click();
    const row = () => p.getByTestId('team-member').filter({ hasText: name });
    await row().waitFor();
    assert.equal(await row().getAttribute('data-role'), 'sales_rep');
    await p.getByTestId('team-panel').getByLabel('Email of their THE NET account').fill(email);
    await p.getByTestId('team-panel').locator('select[name=role]').selectOption('assistant');
    await p.getByTestId('team-panel').getByRole('button', { name: 'Add or change role' }).click();
    await p.locator(`[data-testid=team-member][data-role=assistant]`, { hasText: name }).waitFor();
    const team = (await (await fetch(API + `/v1/businesses/${biz}/team`, { headers: h })).json()).team;
    assert.equal(team.find(x => x.userId === uid).role, 'assistant');
    await row().getByRole('button', { name: 'Remove' }).click();
    await row().waitFor({ state: 'detached' });
    const after = (await (await fetch(API + `/v1/businesses/${biz}/team`, { headers: h })).json()).team;
    assert.equal(after.some(x => x.userId === uid), false);
  } finally { await b.close(); }
});
