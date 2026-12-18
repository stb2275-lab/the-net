// RR-129 (S25-0393; matching member app R-129): the office sets the invitation message wording on Admin, Onboarding; the member's Referral
// tab shows the email, text message and social post filled in with their business, name, the network name and their own link, ready to
// edit; Email and Text open the member's own apps with the words, Copy copies them; THE NET sends nothing. Needs ADMIN_CRED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('invitation messages: office wording and the member Referral tab', async () => {
  const { h, cookie } = await adminSession();
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const biz = me.businesses[0];
  const link = (await (await fetch(API + `/v1/onboarding/invite-link?businessId=${biz.id}`, { headers: h })).json()).url;
  const before = (await (await fetch(API + '/v1/onboarding/invite-templates', { headers: h })).json()).templates;
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]); const p = await c.newPage();
    await p.goto(WEB + '/portal/admin?tab=onboarding');
    const f = p.getByTestId('invite-templates');
    await f.getByLabel('Text message, up to 320 characters').fill('{person} of {business} here. Join me on {network}: {link}');
    await f.getByLabel('Email subject').fill('');
    await f.getByRole('button', { name: /Save invitation messages/i }).click();
    await p.waitForURL(/ok=/);
    assert.equal(await p.getByTestId('invite-templates').getByLabel('Text message, up to 320 characters').inputValue(), '{person} of {business} here. Join me on {network}: {link}');

    // a message without {link} is refused
    await p.getByTestId('invite-templates').getByLabel('Social media post').fill('Come join us.');
    await p.getByTestId('invite-templates').getByRole('button', { name: /Save invitation messages/i }).click();
    await p.waitForURL(/err=/);
    assert.match(decodeURIComponent(p.url()) + ' ' + await p.locator('body').innerText(), /Each message must include \{link\}|link_placeholder_required/, p.url());

    await p.goto(WEB + '/portal/crm?tab=referral');
    const box = p.getByTestId('invite-messages');
    const text = `${me.user.displayName ?? me.user.name} of ${biz.name} here. Join me on THE NET: ${link}`;
    assert.equal(await box.getByTestId('invite-text').locator('textarea').inputValue(), text);
    assert.equal(await box.getByTestId('invite-text-open').getAttribute('href'), `sms:?&body=${encodeURIComponent(text)}`);
    assert.equal(await box.getByTestId('invite-text-count').innerText(), `${text.length} of 320 characters`);
    const subj = await box.getByTestId('invite-email').locator('input').inputValue();
    assert.match(subj, /invites you to apply to THE NET$/);
    assert.match(await box.getByTestId('invite-email-open').getAttribute('href'), /^mailto:\?subject=.+&body=.+/);
    assert.ok((await box.getByTestId('invite-email').locator('textarea').inputValue()).includes(link));
    await box.getByTestId('invite-text').locator('textarea').fill('Edited ' + link);
    assert.equal(await box.getByTestId('invite-text-open').getAttribute('href'), `sms:?&body=${encodeURIComponent('Edited ' + link)}`);
    await box.getByTestId('invite-social-copy').click();
    await box.getByTestId('invite-note').waitFor();
    const clip = await p.evaluate(() => navigator.clipboard.readText());
    assert.ok(clip.includes(link) && clip.includes(biz.name), clip);
    assert.match(await box.innerText(), /THE NET sends nothing/);
  } finally {
    await b.close();
    await fetch(API + '/v1/onboarding/invite-templates', { method: 'PUT', headers: h, body: JSON.stringify({ emailSubject: before.emailSubject ?? '', emailBody: before.emailBody ?? '', text: before.text ?? '', social: before.social ?? '' }) });
  }
});
