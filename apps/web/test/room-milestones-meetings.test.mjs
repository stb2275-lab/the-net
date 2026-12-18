// RR-130 (C21-0214, C21-0215; matching member app R-131): in a collaboration room, people in the room add milestones, mark them reached and
// reopen them ("1 of 2 milestones reached"), schedule meetings in Central time with a place or link, answer Going or Not going, download a
// calendar file and cancel; the room history lists every step. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const central = (ms) => { const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const o = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return `${o.year}-${o.month}-${o.day}T${o.hour}:${o.minute}`; };

test('room milestones, meetings and history', async () => {
  const { h, cookie } = await adminSession();
  const tag = Math.random().toString(36).slice(2, 7);
  const room = (await (await fetch(API + '/v1/spotlight/rooms', { method: 'POST', headers: h, body: JSON.stringify({ name: `Plan room ${tag}`, kind: 'project', openToJoin: false }) })).json()).id;
  assert.ok(room);
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ acceptDownloads: true });
    await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + `/portal/rooms?id=${room}`);
    assert.equal(await p.getByTestId('milestone-summary').innerText(), 'No milestones yet');
    const addMs = async (title, date) => {
      const f = p.getByTestId('room-milestones');
      await f.getByLabel('Milestone').fill(title); await f.getByLabel('Target date').fill(date);
      await f.getByRole('button', { name: /Add milestone/i }).click(); await p.waitForURL(/ok=/); await p.goto(WEB + `/portal/rooms?id=${room}`);
    };
    await addMs('Pricing sheet', central(Date.now() + 9 * 864e5).slice(0, 10));
    await addMs('Site visit', central(Date.now() - 3 * 864e5).slice(0, 10));
    assert.equal(await p.getByTestId('milestone-summary').innerText(), '0 of 2 milestones reached');
    const site = p.locator('[data-milestone="Site visit"]');
    assert.match(await site.innerText(), /Past target/i);
    assert.match(await p.locator('[data-milestone="Pricing sheet"]').innerText(), /Planned/i);
    await site.getByRole('button', { name: /Mark reached/i }).click(); await p.waitForURL(/ok=/); await p.goto(WEB + `/portal/rooms?id=${room}`);
    assert.equal(await p.getByTestId('milestone-summary').innerText(), '1 of 2 milestones reached');
    assert.match(await p.locator('[data-milestone="Site visit"]').innerText(), /Reached[\s\S]*reached by/i);
    await p.locator('[data-milestone="Site visit"]').getByRole('button', { name: /Reopen/i }).click(); await p.waitForURL(/ok=/); await p.goto(WEB + `/portal/rooms?id=${room}`);
    assert.equal(await p.getByTestId('milestone-summary').innerText(), '0 of 2 milestones reached');

    // a meeting needs a place or a link
    const mf = p.getByTestId('room-meetings');
    const start = central(Date.now() + 3 * 864e5).slice(0, 11) + '14:30';
    await mf.getByLabel('Meeting', { exact: true }).fill('Kickoff'); await mf.getByLabel('Date and time, Central').fill(start);
    await mf.getByRole('button', { name: /Schedule meeting/i }).click(); await p.waitForURL(/err=/);
    await p.goto(WEB + `/portal/rooms?id=${room}`);
    await mf.getByLabel('Meeting', { exact: true }).fill('Kickoff'); await mf.getByLabel('Date and time, Central').fill(start);
    await mf.getByLabel('Minutes (15 to 480)').fill('90'); await mf.getByLabel('Place').fill('Plano office');
    await mf.getByLabel('Meeting link (https)').fill('https://meet.example.com/kick'); await mf.getByLabel('Agenda').fill('Split the scope');
    await mf.getByRole('button', { name: /Schedule meeting/i }).click(); await p.waitForURL(/ok=/); await p.goto(WEB + `/portal/rooms?id=${room}`);
    const m = p.locator('[data-meeting="Kickoff"]');
    const txt = await m.innerText();
    assert.match(txt, /2:30 PM Central · 90 minutes · Plano office/);
    assert.match(txt, /Split the scope/);
    assert.match(txt, /1 going, 0 not going/);
    assert.equal(await m.getByTestId('meeting-my-answer').innerText(), 'Going');
    await m.getByRole('button', { name: /^Not going$/i }).click(); await p.waitForURL(/ok=/); await p.goto(WEB + `/portal/rooms?id=${room}`);
    assert.equal(await p.locator('[data-meeting="Kickoff"]').getByTestId('meeting-my-answer').innerText(), 'Not going');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('[data-meeting="Kickoff"]').getByRole('link', { name: 'Calendar file' }).click()]);
    const ics = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
    assert.match(ics, /DTSTART;TZID=America\/Chicago:\d{8}T143000/);
    assert.match(ics, /SUMMARY:Kickoff/);
    await p.locator('[data-meeting="Kickoff"]').getByRole('button', { name: /Cancel meeting/i }).click(); await p.waitForURL(/ok=/); await p.goto(WEB + `/portal/rooms?id=${room}`);
    assert.match(await p.locator('[data-meeting="Kickoff"]').innerText(), /Canceled/i);
    assert.equal(await p.locator('[data-meeting="Kickoff"]').getByRole('button', { name: /^Going$/i }).count(), 0);
    const hist = await p.getByTestId('room-history').innerText();
    for (const re of [/canceled meeting: Kickoff/, /is not going to: Kickoff/, /scheduled meeting: Kickoff/, /reopened milestone: Site visit/, /marked reached: Site visit/, /added milestone: Pricing sheet/])
      assert.match(hist, re);
  } finally {
    await b.close();
    await fetch(API + `/v1/spotlight/rooms/${room}/join`, { method: 'POST', headers: h, body: JSON.stringify({ leave: true }) });
  }
});
