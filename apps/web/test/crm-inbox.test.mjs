// RR-203 (V30 0056 port): from Messages, a member links a conversation to a CRM contact, sees it in the CRM conversation inbox,
// changes its status and saves a private team note. Needs ADMIN_CRED (the administrator approves the two test businesses).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };

async function member(h, name, stamp) {
  const email = `crm-inbox-${name.split(' ')[1].toLowerCase()}-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, business: name, city: 'Dallas', industry: '1', services: 'Consulting', attest: 'yes' }) });
  assert.equal(j.status, 201, await j.clone().text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  assert.ok((await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', payOutside: 'Pays the office by check' }) })).status < 300);
  assert.ok((await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'CRM inbox website test' }) })).status < 300);
  const login = await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json();
  return { biz: ap.business.id, tok: login.token, userId: login.user?.id, u: { ...base, authorization: `Bearer ${login.token}` } };
}

test('a conversation linked from Messages shows in the CRM inbox with private team notes', async () => {
  const { h } = await adminSession();
  const stamp = Date.now();
  const owner = await member(h, `Inbox Owner ${stamp}`, stamp);
  const peer = await member(h, `Inbox Peer ${stamp}`, stamp);
  const peerId = peer.userId ?? (await (await fetch(API + '/v1/auth/me', { headers: peer.u })).json()).user.id;
  const contact = await (await fetch(API + `/v1/crm/${owner.biz}/contacts`, { method: 'POST', headers: owner.u, body: JSON.stringify({ firstName: 'Peer', lastName: `Person ${stamp}`, allowDuplicate: true }) })).json();
  assert.ok(contact.contact?.id, JSON.stringify(contact));
  const conv = await (await fetch(API + '/v1/messages/conversations', { method: 'POST', headers: owner.u, body: JSON.stringify({ memberIds: [peerId] }) })).json();
  assert.ok((await fetch(API + `/v1/messages/conversations/${conv.id}/messages`, { method: 'POST', headers: owner.u, body: JSON.stringify({ body: 'Can we talk about the bid' }) })).status < 300);

  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); await ctx.addCookies([{ name: 'thenet_session', value: owner.tok, url: WEB }]);
    const p = await ctx.newPage();
    await p.goto(WEB + `/portal/messages?id=${conv.id}`);
    await p.getByTestId('link-to-crm').click();
    await p.waitForURL(/tab=inbox&conversation=/);
    await p.getByTestId('inbox-link').waitFor();
    await p.getByLabel('Your CRM contact for this person').selectOption(contact.contact.id);
    await p.getByLabel(/This is the right contact/).check();
    await p.getByRole('button', { name: 'Link conversation' }).click();
    await p.waitForURL(/thread=/);
    const detail = p.getByTestId('inbox-detail');
    await detail.getByText('Can we talk about the bid').waitFor();
    await p.getByLabel('Team note').fill('Bid is due Friday; send the price sheet.');
    await p.getByRole('button', { name: 'Save team note' }).click();
    await p.getByTestId('inbox-notes').getByText('Bid is due Friday; send the price sheet.').waitFor();
    await p.getByLabel('Status').selectOption('pending');
    await p.getByRole('button', { name: 'Save status' }).click();
    await p.getByTestId('inbox-thread').first().getByText('Waiting').waitFor();

    // The contact page links to the inbox for that contact.
    await p.goto(WEB + `/portal/crm?contact=${contact.contact.id}`);
    await p.getByTestId('contact-inbox').click();
    await p.waitForURL(/inboxContact=/);
    assert.match(await p.getByTestId('inbox-threads').innerText(), /Peer Person/);
    // The note never reaches the conversation.
    const msgs = await (await fetch(API + `/v1/messages/conversations/${conv.id}/messages`, { headers: peer.u })).json();
    assert.equal(msgs.messages.length, 1);
  } finally { await b.close(); }
});
