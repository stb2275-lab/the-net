// RR-228 full audit website fixes. A-W01: the office CRM permissions console links a business to its member page only when it is in the
// directory. A-W02: an ended THE NET event says it has ended and offers no registration, follow-up box or calendar file.
// Needs ADMIN_CRED and the development database (DEV_OWNER_DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';

test('A-W01 and A-W02: unlisted teams are not linked, and an ended event page is closed', async () => {
  const { cookie } = await adminSession();
  const db = new Client({ connectionString: DB }); await db.connect();
  const b = await chromium.launch();
  try {
    const unlisted = (await db.query(`select b.display_name from businesses b join business_members bm on bm.business_id = b.id and bm.status = 'active'
      where b.status = 'active' and not app.biz_listed(b.id) order by b.created_at desc limit 1`)).rows[0]?.display_name;
    const listed = (await db.query(`select b.display_name, b.slug from businesses b join business_members bm on bm.business_id = b.id and bm.status = 'active'
      where app.biz_listed(b.id) order by b.created_at desc limit 1`)).rows[0];
    const ev = (await db.query(`select id from events where status in ('published', 'completed') and coalesce(network_event, true) and ends_at < now() order by ends_at desc limit 1`)).rows[0].id;
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();

    assert.ok(unlisted, 'the development database has an unlisted business with a team');
    await p.goto(WEB + `/portal/admin?tab=crmperms&q=${encodeURIComponent(unlisted)}`);
    const row = p.getByTestId('crm-team').filter({ hasText: unlisted }).first();
    await row.waitFor();
    assert.equal(await row.getByTestId('crm-team-page').count(), 0);
    assert.match(await row.innerText(), /Not in the directory yet/);
    await p.goto(WEB + `/portal/admin?tab=crmperms&q=${encodeURIComponent(listed.display_name)}`);
    const lr = p.getByTestId('crm-team').filter({ hasText: listed.display_name }).first();
    assert.equal(await lr.getByTestId('crm-team-page').first().getAttribute('href'), `/m/${listed.slug}`);

    await p.goto(WEB + `/events/${ev}`);
    const text = await p.locator('main').innerText();
    assert.match(await p.getByTestId('event-ended').innerText(), /The event has ended\. .*See what's coming up on the events calendar/s);
    assert.equal(await p.getByTestId('event-ended').getByRole('link').getAttribute('href'), '/events');
    assert.doesNotMatch(text, /Open registration|spots left|The host may follow up with me|Add to my calendar/);
    assert.equal(await p.getByRole('button', { name: 'Register' }).count(), 0);
    // A signed-out visitor on an ended public event gets no sign-in-to-register prompt either.
    const pub = (await db.query(`select id from events where status in ('published', 'completed') and coalesce(network_event, true) and guest_eligibility = 'public' and ends_at < now() order by ends_at desc limit 1`)).rows[0]?.id;
    if (pub) {
      const v = await b.newContext(); const vp = await v.newPage(); await vp.goto(WEB + `/events/${pub}`);
      assert.equal(await vp.getByTestId('event-ended').count(), 1);
      assert.equal(await vp.getByRole('link', { name: 'Sign in to register' }).count(), 0);
      assert.equal(await vp.getByRole('button', { name: 'Register' }).count(), 0);
    }
  } finally { await db.end(); await b.close(); }
});
