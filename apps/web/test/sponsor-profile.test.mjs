// RR-59 (S25-0325..0334): a current sponsor has a dedicated profile reached from the Sponsors page, and a host names the sponsor on an event from
// Portal, Events, which then lists on the profile. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const pdf = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64');
const inDays = (d, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

async function memberBusiness(h, label) {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `${label} ${stamp}`; const email = `sp-profile-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password, name: 'Profile Owner', business: name, city: 'Dallas', industry: String(ind), services: 'Commercial roofing and repair', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  const sh = { ...base, authorization: `Bearer ${login.token}` };
  const me = await (await fetch(API + '/v1/auth/me', { headers: sh })).json();
  return { name, h: sh, biz: me.businesses[0] };
}

test('a current sponsor has a dedicated profile, and the events a host names it on show there', async () => {
  const { h, cookie } = await adminSession();
  const hostBiz = (await (await fetch(API + '/v1/auth/me', { headers: h })).json()).businesses[0].id;
  const sp = await memberBusiness(h, 'Profile Roofing');
  // Put the sponsor business in standing (complimentary) so its profile and offers can show.
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${sp.biz.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Sponsor profile test' }) })).status < 300);
  const stamp = Date.now();
  const tier = await (await fetch(API + '/v1/spotlight/sponsors/tiers', { method: 'POST', headers: h, body: JSON.stringify({ key: `p${stamp}`.slice(0, 20), name: 'Profile Gold', rank: 60, benefits: ['Recognition'] }) })).json();
  let appId = null; let ev = null;
  try {
    const ap = await fetch(API + '/v1/spotlight/sponsors/applications', { method: 'POST', headers: sp.h, body: JSON.stringify({ businessId: sp.biz.id, tierId: tier.id }) });
    assert.equal(ap.status, 201, await ap.clone().text()); appId = (await ap.json()).id;
    const up = await (await fetch(API + `/v1/sponsorship/applications/${appId}/agreement`, { method: 'POST', headers: h, body: JSON.stringify({ title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf(appId) }) })).json();
    assert.equal((await fetch(API + `/v1/sponsorship/applications/${appId}/sign`, { method: 'POST', headers: sp.h, body: JSON.stringify({ fullName: 'Profile Owner', title: 'Owner', agreementSha256: up.sha256, agree: true }) })).status, 200);
    assert.equal((await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approved', note: 'Approved' }) })).status, 200);
    const off = await fetch(API + '/v1/offers', { method: 'POST', headers: sp.h, body: JSON.stringify({ businessId: sp.biz.id, title: 'Free roof check for members', details: 'One free roof check for each member business.' }) });
    assert.ok(off.status < 300, await off.clone().text());
    ev = (await (await fetch(API + '/v1/events', { method: 'POST', headers: h, body: JSON.stringify({ organizerBusinessId: hostBiz, kind: 'networking', title: `Sponsored Mixer ${stamp}`, description: 'Sponsor test.',
      startsAt: inDays(10), endsAt: inDays(10, 20), timeZone: 'America/Chicago', address: '400 Pine St, Dallas, TX', visibility: 'public', guestEligibility: 'public' }) })).json()).id;
    await fetch(API + `/v1/events/${ev}/publish`, { method: 'POST', headers: h });
    await fetch(API + `/v1/events/${ev}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', reason: 'Approved' }) });

    const b = await chromium.launch();
    try {
      const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await ctx.newPage();
      // The host names the sponsor from the event's manage screen.
      await p.goto(WEB + `/portal/events?id=${ev}`);
      const panel = p.locator('form', { has: p.getByRole('heading', { name: 'Event sponsors' }) });
      await panel.locator('select[name="sponsorBusinessIds:a"]').selectOption(sp.biz.id);
      await panel.getByRole('button', { name: 'Save sponsors' }).click();
      await p.waitForURL(/ok=1/);
      assert.deepEqual((await (await fetch(API + `/v1/events/${ev}`, { headers: h })).json()).event.sponsorBusinessIds, [sp.biz.id]);

      // A visitor reaches the profile from the Sponsors page.
      const anon = await (await b.newContext()).newPage();
      await anon.goto(WEB + '/sponsors');
      await anon.locator('#main').getByRole('link', { name: sp.name }).click();
      assert.equal(await anon.getByRole('region', { name: 'Sponsors' }).getByRole('link', { name: sp.name }).getAttribute('href'), `/sponsors/${sp.biz.slug}`);
      await anon.waitForURL(new RegExp(`/sponsors/${sp.biz.slug}$`));
      const prof = anon.getByTestId('sponsor-profile');
      await prof.getByRole('heading', { name: sp.name, level: 1 }).waitFor();
      assert.match(await prof.innerText(), /Profile Gold/i);
      assert.match(await anon.getByTestId('sponsor-products').innerText(), /Commercial roofing and repair/);
      assert.match(await anon.getByTestId('sponsor-offers').innerText(), /1 offer is open to members/);
      assert.match(await anon.getByTestId('sponsor-events').innerText(), new RegExp(`Sponsored Mixer ${stamp}`));
      assert.ok(await anon.getByTestId('sponsor-actions').getByRole('link', { name: 'Message' }).count());
      // A signed-in member sees the offer itself.
      await p.goto(WEB + `/sponsors/${sp.biz.slug}`);
      assert.match(await p.getByTestId('sponsor-offers').innerText(), /Free roof check for members/);
    } finally { await b.close(); }
    // After the sponsorship ends the profile is gone.
    assert.equal((await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended', note: 'Test finished' }) })).status, 200); appId = null;
    assert.equal((await fetch(WEB + `/sponsors/${sp.biz.slug}`)).status, 404);
  } finally {
    if (appId) await fetch(API + `/v1/sponsorship/applications/${appId}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'ended', note: 'Test finished' }) });
    if (ev) await fetch(API + `/v1/events/${ev}/cancel`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Test finished' }) });
    await fetch(API + `/v1/admin/membership/complimentary/${sp.biz.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'Sponsor profile test finished' }) });
  }
});
