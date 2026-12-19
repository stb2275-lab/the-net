// RR-213: click test pass 2 findings P2-W01 to P2-W06. Needs ADMIN_CRED and the development database (DEV_OWNER_DB) to move an event
// into the past.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

async function member(h, name, stamp) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const email = `p2-${stamp}-${Math.random().toString(36).slice(2, 7)}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Consulting', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Click test pass 2 website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const slug = (await (await fetch(API + '/v1/auth/me', { headers: u })).json()).businesses[0].slug;
  return { biz: ap.business.id, tok, u, slug };
}

test('click test pass 2 findings are fixed', async () => {
  const { h, cookie } = await adminSession();
  const stamp = Date.now();
  const a = await member(h, `Pass Two Alpha ${stamp}`, stamp);
  const c = await member(h, `Pass Two Beta ${stamp}`, stamp);
  const b = await chromium.launch();
  try {
    const pc = await b.newContext({ viewport: { width: 1440, height: 900 } }); await pc.addCookies([{ name: 'thenet_session', value: a.tok, url: WEB }]); const p = await pc.newPage();
    const ac = await b.newContext({ viewport: { width: 1440, height: 900 } }); await ac.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const q = await ac.newPage();

    // P2-W03: the one-time link is not in the page address.
    const contact = await (await fetch(API + `/v1/crm/${a.biz}/contacts`, { method: 'POST', headers: a.u, body: JSON.stringify({ firstName: 'Kim', lastName: `Client ${stamp}`, allowDuplicate: true }) })).json();
    await p.goto(WEB + `/portal/crm?contact=${contact.contact.id}`);
    await p.getByRole('button', { name: 'Make a testimonial link' }).click();
    await p.getByTestId('testimonial-link').waitFor();
    assert.doesNotMatch(p.url(), /testimonial%2F|\/testimonial\//);
    const link = (await p.getByTestId('testimonial-link').innerText()).match(/https?:\/\/\S+\/testimonial\/[A-Za-z0-9_-]{24,64}/)[0];
    await p.reload(); await p.waitForLoadState('networkidle');
    const v = await (await b.newContext()).newPage();
    await v.goto(link.replace(/^https?:\/\/[^/]+/, WEB));
    await v.getByLabel('Your name as it should appear').fill(`Kim C ${stamp}`);
    await v.getByLabel('How you know them').selectOption('customer');
    await v.getByLabel('Your testimonial').fill(`Clear advice and quick answers ${stamp}.`);
    await v.getByLabel(/may show what I wrote/).check();
    await v.getByRole('button', { name: 'Send my testimonial' }).click();
    await v.waitForURL(/sent=1/);

    // P2-W01: the office approves it and it shows on the member page.
    await q.goto(WEB + '/portal/admin?tab=testimonials');
    const pend = q.getByTestId('testimonial-pending').filter({ hasText: `Clear advice and quick answers ${stamp}.` });
    assert.match(await pend.innerText(), /Sent through the member's link/i);
    const today = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
    assert.match(await pend.innerText(), new RegExp(`Received ${today}\\.`));
    await pend.getByRole('button', { name: 'Approve', exact: true }).click();
    await q.getByText('Approved. It now shows on the member page and the business was told.').waitFor();
    await v.goto(WEB + `/m/${a.slug}`);
    assert.match(await v.locator('body').innerText(), new RegExp(`Clear advice and quick answers ${stamp}`));

    // P2-W04: a visitor opening a members-only post is asked to sign in or join.
    await v.goto(WEB + `/social/p/${randomUUID()}`);
    assert.match(await v.getByTestId('post-members-only').innerText(), /This post is for members/);

    // P2-W02: an ended event no longer reads as open.
    const e = await fetch(API + '/v1/events', { method: 'POST', headers: a.u, body: JSON.stringify({ organizerBusinessId: a.biz, kind: 'workshop', title: `Pass Two Workshop ${stamp}`,
      description: 'Used by the pass 2 test.', startsAt: inDays(5), endsAt: inDays(5, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', cancellationPolicy: 'Cancel by the day before so someone else can come.' }) });
    assert.equal(e.status, 201, await e.clone().text()); const id = (await e.json()).id;
    assert.ok((await fetch(API + `/v1/events/${id}/publish`, { method: 'POST', headers: a.u, body: '{}' })).status < 300);
    const db = new Client({ connectionString: DB }); await db.connect();
    try { await db.query(`update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id = $1`, [id]); } finally { await db.end(); }
    await p.goto(WEB + `/portal/events?id=${id}`);
    assert.match(await p.getByTestId('event-status').innerText(), /^Ended\./);
    assert.match(await p.getByTestId('invite-closed').innerText(), /This event has ended, so invites are closed\./);
    const steps = await p.getByTestId('member-steps').innerText();
    assert.match(steps, /Ended\. It stays on the events calendar/);
    assert.match(steps, /Invites are closed because the event has ended\./);
    assert.match(steps, /No co-hosts on this event\./);
    assert.doesNotMatch(steps, /register|fill the room|Invite a member business/i);
    assert.equal(await p.getByTestId('partner-search').count(), 0);
    assert.equal(await p.getByRole('button', { name: /Invite partner|Invite co-host/i }).count(), 0);

    // P2-W05 and P2-W06: the invited business has no Withdraw, and the next step links to messages and rooms.
    const pad = n => String(n).padStart(2, '0'); const d = new Date(Date.now() + 20 * 864e5); const deadline = new Date(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T17:00:00Z`).toISOString();
    const inv = await fetch(API + `/v1/connections/${a.biz}`, { method: 'POST', headers: a.u, body: JSON.stringify({ recipientId: c.biz, purpose: `Joint clinic ${stamp}`, role: 'Co-presenter', deadline }) });
    assert.ok(inv.status < 300, await inv.clone().text());
    const cc = await b.newContext({ viewport: { width: 1440, height: 900 } }); await cc.addCookies([{ name: 'thenet_session', value: c.tok, url: WEB }]); const r = await cc.newPage();
    await r.goto(WEB + '/portal/connections');
    const got = r.getByTestId('connection').filter({ hasText: `Joint clinic ${stamp}` });
    assert.equal(await got.getByRole('button', { name: 'Withdraw' }).count(), 0);
    await p.goto(WEB + '/portal/connections');
    assert.equal(await p.getByTestId('connection').filter({ hasText: `Joint clinic ${stamp}` }).getByRole('button', { name: 'Withdraw' }).count(), 1);
    await got.getByRole('button', { name: 'Accept' }).click();
    await r.getByText('Accepted. You are now working together on this.').waitFor();
    const next = r.getByTestId('connection').filter({ hasText: `Joint clinic ${stamp}` }).getByTestId('connection-next');
    assert.equal(await next.getByRole('link', { name: `message Pass Two Alpha ${stamp}` }).getAttribute('href'), `/portal/messages?biz=${a.biz}`);
    assert.equal(await next.getByRole('link', { name: 'open a collaboration room' }).getAttribute('href'), '/portal/rooms');
    await r.goto(WEB + `/portal/messages?biz=${a.biz}`);
    assert.equal(await r.getByLabel('Business').inputValue(), a.biz);
  } finally { await b.close(); }
});
