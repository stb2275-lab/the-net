// RR-129 (S25-0393; matching member app R-129): Bring Three invitation messages. Each member gets an email (subject and message), a text of
// up to 320 characters and a social post, filled in with their business, their name, the network name and their own invitation link. The
// office can replace the wording with {business} {person} {network} {link}; a blank field uses the standard wording; each message keeps {link}.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User, TEST_ENV } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>; let slug: string; let link: string;
const go = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u ? u.auth : {}, payload: payload as any });
const msgs = () => go(m.user, 'GET', `/v1/onboarding/invite-messages?businessId=${m.business.id}`);
const blank = { emailSubject: '', emailBody: '', text: '', social: '' };

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Invite Message Bakery');
  slug = (await t.db.system(x => x.query('select slug from businesses where id = $1', [m.business.id]))).rows[0].slug;
  link = `${process.env.PUBLIC_WEB_URL ?? TEST_ENV.PUBLIC_WEB_URL}/join?ref=${slug}`;
});
afterAll(async () => { await go(admin, 'PUT', '/v1/onboarding/invite-templates', blank); await t.app.close(); await t.db.close(); });

describe('Invitation messages', () => {
  it('fills the standard wording with the member, business, network and link', async () => {
    await go(admin, 'PUT', '/v1/onboarding/invite-templates', blank);
    const r = await msgs(); expect(r.statusCode, r.body).toBe(200);
    const d = r.json();
    expect(d.link).toBe(link);
    expect(d.email.subject).toBe('Invite Message Bakery Owner invites you to apply to THE NET');
    expect(d.email.body).toContain(`You can apply through my invitation link here: ${link}\n\nInvite Message Bakery Owner\nInvite Message Bakery`);
    expect(d.text).toBe(`Hi, it is Invite Message Bakery Owner from Invite Message Bakery. I would like to invite you to apply to THE NET, a Dallas–Fort Worth business network ecosystem. Apply here: ${link}`);
    expect(d.text.length).toBeLessThanOrEqual(320);
    expect(d.social).toContain(`apply through my invitation link here: ${link}`);
    expect(d.note).toMatch(/THE NET sends nothing/);
    for (const x of [d.email.subject, d.email.body, d.text, d.social]) expect(x).not.toMatch(/\{(business|person|network|link)\}/);
  });

  it('uses the office wording, and goes back to the standard wording for a blank field', async () => {
    const put = await go(admin, 'PUT', '/v1/onboarding/invite-templates', { emailSubject: 'Join {business} on {network}', emailBody: '', text: '{person} here. Apply: {link}', social: '' });
    expect(put.statusCode, put.body).toBe(200);
    const d = (await msgs()).json();
    expect(d.email.subject).toBe('Join Invite Message Bakery on THE NET');
    expect(d.email.body).toContain('I am a member of THE NET');
    expect(d.text).toBe(`Invite Message Bakery Owner here. Apply: ${link}`);
    const g = (await go(admin, 'GET', '/v1/onboarding/invite-templates')).json();
    expect(g.templates).toEqual({ emailSubject: 'Join {business} on {network}', emailBody: null, text: '{person} here. Apply: {link}', social: null });
    expect(g.placeholders).toEqual(['{business}', '{person}', '{network}', '{link}']);
    expect(g.standard.text).toContain('{link}');
  });

  it('keeps the filled text message within 320 characters and the link whole (RR-140)', async () => {
    const tpl = 'Hello from {business}. ' + 'We meet every week and share customers. '.repeat(6).trim() + ' {person} {link} Thanks';
    expect(tpl.length).toBeLessThanOrEqual(320);
    expect((await go(admin, 'PUT', '/v1/onboarding/invite-templates', { ...blank, text: tpl })).statusCode).toBe(200);
    const d = (await msgs()).json();
    expect(d.text.length).toBeLessThanOrEqual(320);
    expect(d.text.endsWith(`\u2026 ${link} Thanks`)).toBe(true);
    expect(d.text.startsWith('Hello from Invite Message Bakery. We meet every week')).toBe(true);
    expect((await go(admin, 'PUT', '/v1/onboarding/invite-templates', blank)).statusCode).toBe(200);
  });

  it('refuses a message without {link}, an unknown placeholder, a text over 320 characters, and anyone without association.manage', async () => {
    expect((await go(admin, 'PUT', '/v1/onboarding/invite-templates', { ...blank, text: 'Please join us, it is great.' })).json().error).toBe('link_placeholder_required');
    expect((await go(admin, 'PUT', '/v1/onboarding/invite-templates', { ...blank, social: 'Join {company} here {link}' })).json().error).toBe('unknown_placeholder');
    expect((await go(admin, 'PUT', '/v1/onboarding/invite-templates', { ...blank, text: '{link} ' + 'x'.repeat(320) })).statusCode).toBe(400);
    expect((await go(m.user, 'PUT', '/v1/onboarding/invite-templates', blank)).statusCode).toBe(403);
    expect((await go(m.user, 'GET', '/v1/onboarding/invite-templates')).statusCode).toBe(403);
    const other = await makeActiveMember(t, admin, 'Invite Other Co');
    expect((await go(other.user, 'GET', `/v1/onboarding/invite-messages?businessId=${m.business.id}`)).statusCode).toBe(403);
    expect((await go(null, 'GET', `/v1/onboarding/invite-messages?businessId=${m.business.id}`)).statusCode).toBe(401);
  });
});
