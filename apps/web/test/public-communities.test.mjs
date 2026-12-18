// RR-100 (PROMPT 23: S25-0771, 0772, 0774, 0775, 0777, 0785, 0792, 0794, 0795): homepage blocks and public pages for industry communities,
// the social feed, government bids and grant opportunities. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('visitors find communities, government bids, grants, the social feed and directory search from the homepage', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const ind = (await (await fetch(API + '/v1/industries', { headers: { 'x-thenet-association': 'the-net' } })).json()).industries[0].id;
  const cr = await (await fetch(API + '/v1/communities', { method: 'POST', headers: h, body: JSON.stringify({ name: `Visitor Builders ${stamp}`, description: 'Contractors and trades.', industryIds: [ind] }) })).json();
  const cid = cr.id;
  const op = (body) => fetch(API + `/v1/communities/${cid}/opportunities`, { method: 'POST', headers: h, body: JSON.stringify(body) });
  assert.equal((await op({ kind: 'bid', title: `Bridge repainting ${stamp}`, issuer: 'Texas Department of Transportation', level: 'state', number: `TX-${stamp}`, sourceUrl: 'https://www.txdot.gov/business/letting-bids.html', dueAt: '2027-06-01T20:00:00Z' })).status, 201);
  assert.equal((await op({ kind: 'grant', title: `Rural business grant ${stamp}`, issuer: 'U.S. Department of Agriculture', sourceUrl: 'https://www.rd.usda.gov/programs-services/business-programs' })).status, 201);
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext()).newPage();
    await p.goto(WEB + '/');
    const find = p.getByTestId('home-find');
    await find.getByLabel('Search the member directory').fill('roof');
    await find.getByRole('button', { name: 'Search' }).click();
    await p.waitForURL(/\/members\?q=roof/);
    await p.goto(WEB + '/');
    assert.equal(await p.getByTestId('home-find').getByRole('link', { name: 'Find me someone like this' }).getAttribute('href'), '/like-this');
    const comms = p.getByTestId('home-communities');
    assert.match(await comms.innerText(), /Visitor Builders \d+|All communities/i);
    assert.equal(await comms.getByRole('link', { name: 'Open government bids' }).getAttribute('href'), '/government-bids');
    if (await p.getByTestId('home-posts').count()) assert.equal(await p.getByTestId('home-posts').getByRole('link', { name: 'The full feed' }).getAttribute('href'), '/social');

    await p.goto(WEB + '/communities');
    const card = p.getByTestId('public-community').filter({ hasText: `Visitor Builders ${stamp}` });
    assert.match(await card.innerText(), /Contractors and trades\.[\s\S]*0 members/);

    await p.goto(WEB + '/government-bids');
    const bid = p.getByTestId('public-opportunity').filter({ hasText: `Bridge repainting ${stamp}` });
    assert.match(await bid.innerText(), new RegExp(`Texas Department of Transportation · State · TX-${stamp} · due June 1, 2027 3:00 PM`));
    assert.equal(await bid.getByRole('link', { name: 'Official source' }).getAttribute('href'), 'https://www.txdot.gov/business/letting-bids.html');
    assert.match(await bid.getByTestId('public-source-checked').innerText(), /^Source checked [A-Z][a-z]+ \d{1,2}, \d{4} \d{1,2}:\d{2} [AP]M$/);
    assert.equal(await p.getByTestId('public-opportunity').filter({ hasText: `Rural business grant ${stamp}` }).count(), 0);

    await p.goto(WEB + '/grant-opportunities');
    assert.match(await p.getByTestId('public-opportunity').filter({ hasText: `Rural business grant ${stamp}` }).innerText(), /U\.S\. Department of Agriculture/);

    await p.goto(WEB + '/feed');
    const posts = p.getByTestId('public-post');
    if (await posts.count()) assert.match(await posts.first().locator('a[href^="/social/p/"]').getAttribute('href'), /^\/social\/p\/[0-9a-f-]{36}$/);
    else await p.getByText('No public posts yet').waitFor();

    const footer = p.locator('footer');
    for (const [name, href] of [['Industry Communities', '/communities'], ['THE NET Social', '/social'], ['Government Bidding', '/government-bids'], ['Grant Opportunities', '/grant-opportunities']])
      assert.equal(await footer.getByRole('link', { name, exact: true }).getAttribute('href'), href);
  } finally {
    await b.close();
    await fetch(API + `/v1/communities/${cid}`, { method: 'PATCH', headers: h, body: JSON.stringify({ status: 'archived' }) });
  }
});
