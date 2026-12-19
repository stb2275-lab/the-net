// RR-210 (V30 0058 port): after a member event ends the host adds a photo from the business media library to the recap; members see it on
// the event page. Needs ADMIN_CRED and the development database (DEV_OWNER_DB) to add a ready file and move the event into the past.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { Client } = createRequire(new URL('../../api/package.json', import.meta.url))('pg');
const DB = process.env.DEV_OWNER_DB ?? 'postgres://thenet_owner:devowner@localhost/thenet_dev';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

test("the host adds a recap photo and members see it", async () => {
  const { h, cookie } = await adminSession();
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `Recap Host ${stamp}`; const email = `recap-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: String(ind), services: 'Workshops', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Event recap website test' }) })).status < 300);
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const e = await fetch(API + '/v1/events', { method: 'POST', headers: u, body: JSON.stringify({ organizerBusinessId: ap.business.id, kind: 'workshop', title: `Recap Workshop ${stamp}`,
    description: 'Used by the event explanation test.', startsAt: inDays(6), endsAt: inDays(6, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', cancellationPolicy: 'Cancel by the day before so someone else can come.' }) });
  assert.equal(e.status, 201, await e.clone().text()); const id = (await e.json()).id;
  assert.ok((await fetch(API + `/v1/events/${id}/publish`, { method: 'POST', headers: u, body: '{}' })).status < 300);
  const db = new Client({ connectionString: DB }); await db.connect();
  let photo;
  try {
    photo = (await db.query(`insert into media_assets (uploaded_by, business_id, kind, mime_type, byte_size, storage_key, status, visibility, original_name)
      select created_by, $1, 'image', 'image/png', 10, $2, 'ready', 'members', $3 from businesses where id = $1 returning id`, [ap.business.id, `test/recap-${stamp}.png`, `team-photo-${stamp}.png`])).rows[0].id;
    await db.query(`update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id = $1`, [id]);
  } finally { await db.end(); }
  const b = await chromium.launch();
  try {
    const hc = await b.newContext({ viewport: { width: 1440, height: 900 } }); await hc.addCookies([{ name: 'thenet_session', value: tok, url: WEB }]); const p = await hc.newPage();
    await p.goto(WEB + `/portal/events?id=${id}`);
    const add = p.getByTestId('recap-add');
    assert.match(await add.innerText(), /Only files in your business media library that are ready and have the same audience as this event \(members only\) are listed\./);
    await add.getByLabel('Photo').selectOption(photo);
    await add.getByLabel('Caption').fill(`Our team at the workshop ${stamp}`);
    await add.getByLabel(/I have the rights/).check();
    await add.getByRole('button', { name: 'Add photo' }).click();
    await p.getByTestId('recap-item').filter({ hasText: `Our team at the workshop ${stamp}` }).waitFor();

    const ac = await b.newContext({ viewport: { width: 1440, height: 900 } }); await ac.addCookies([{ name: 'thenet_session', value: cookie.split('=')[1], url: WEB }]); const q = await ac.newPage();
    await q.goto(WEB + `/events/${id}`);
    assert.match(await q.getByTestId('event-recap').innerText(), new RegExp(`Our team at the workshop ${stamp}`));
    assert.equal(await q.getByTestId('recap-add').count(), 0);
    await q.goto(WEB + '/events');
    const vc = await b.newContext({ viewport: { width: 1440, height: 900 } }); const v = await vc.newPage();
    await v.goto(WEB + `/events/${id}`);
    assert.equal(await v.getByTestId('event-recap').count(), 0);
  } finally { await b.close(); }
});
