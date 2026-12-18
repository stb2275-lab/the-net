// RR-103 (S25-0599, S25-0602, S25-0603): the admin console tab Communities, bids and grants lists every industry community with its
// counts, and the government bids and grant opportunities posted across communities. An administrator closes an opportunity and archives
// and restores a community from there. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('an administrator manages communities, bids and grants from one admin tab', async () => {
  const { h, cookie } = await adminSession();
  const n = Date.now().toString(36);
  const industryId = (await (await fetch(API + '/v1/industries', { headers: h })).json()).industries[0].id;
  const cr = await fetch(API + '/v1/communities', { method: 'POST', headers: h, body: JSON.stringify({ name: `Console Trades ${n}`, industryIds: [industryId] }) });
  assert.equal(cr.status, 201, await cr.clone().text());
  const cid = (await cr.json()).id;
  const title = `Console culvert bid ${n}`;
  const op = await fetch(API + `/v1/communities/${cid}/opportunities`, { method: 'POST', headers: h, body: JSON.stringify({ kind: 'bid', title, issuer: 'Dallas County', level: 'county', sourceUrl: 'https://www.dallascounty.org/departments/purchasing/' }) });
  assert.equal(op.status, 201);
  const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=communities');
    const row = p.getByTestId('admin-community').filter({ hasText: `Console Trades ${n}` });
    assert.match(await row.innerText(), /open: 1 bids, 0 grants/);
    const opp = p.getByTestId('admin-opportunity').filter({ hasText: title });
    const text = await opp.innerText();
    assert.match(text, /Dallas County · County · Console Trades/);
    assert.match(text, /tracked by 0 businesses/);
    await opp.getByLabel(`Status for ${title}`).selectOption('closed');
    await opp.getByRole('button', { name: 'Update' }).click();
    await p.getByTestId('admin-opportunity').filter({ hasText: title }).waitFor({ state: 'detached' });
    await p.goto(WEB + '/portal/admin?tab=communities&kind=bid&status=closed');
    assert.equal(await p.getByTestId('admin-opportunity').filter({ hasText: title }).count(), 1);
    await p.getByTestId('admin-community').filter({ hasText: `Console Trades ${n}` }).getByRole('button', { name: 'Archive' }).click();
    await p.getByTestId('admin-community').filter({ hasText: `Console Trades ${n}` }).getByRole('button', { name: 'Restore' }).waitFor();
    assert.match(await p.getByTestId('admin-community').filter({ hasText: `Console Trades ${n}` }).innerText(), /Archived/i);
    await p.getByTestId('admin-community').filter({ hasText: `Console Trades ${n}` }).getByRole('button', { name: 'Restore' }).click();
    await p.getByTestId('admin-community').filter({ hasText: `Console Trades ${n}` }).getByRole('button', { name: 'Archive' }).waitFor();
  } finally {
    await b.close();
  }
});
