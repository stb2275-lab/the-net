// RR-91 (S25-0415): a question sent from a sponsor's profile page becomes a sponsor lead in the sponsor's CRM. When the visitor came through one of
// the sponsor's own sponsored placements, the lead, note and task name that campaign. Contact is about this question only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, uniq, type TestApp, type User, TEST_ENV } from './helpers.js';

let t: TestApp; let admin: User; let s: Awaited<ReturnType<typeof makeActiveMember>>; let slug: string;
const pdf = (x: string) => Buffer.from('%PDF-1.4\n% ' + x + '\n%%EOF').toString('base64');
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const ask = (payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
  t.app.inject({ method: 'POST', url: '/v1/pages/sponsor-inquiries', headers, remoteAddress: '10.91.' + Math.floor(Math.random() * 250) + '.' + Math.floor(Math.random() * 250 + 1), payload });
const contact = (email: string) => sys('select id, source, source_detail, tags, email_ok, sms_ok from crm_contacts where business_id = $1 and email = $2', [s.business.id, email]).then(r => r.rows[0]);

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); s = await makeActiveMember(t, admin, 'Campaign Sponsor Roofing');
  slug = (await sys('select slug from businesses where id = $1', [s.business.id])).rows[0].slug;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

async function makeSponsor() {
  const tr = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/tiers', headers: admin.auth, payload: { key: uniq('camp').replace(/[^a-z0-9_]/g, '').slice(0, 30), name: 'Gold', priceCents: 10000, interval: 'year', benefits: ['Recognition'] } });
  expect(tr.statusCode, tr.body).toBe(201);
  const ap = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/applications', headers: s.user.auth, payload: { businessId: s.business.id, tierId: tr.json().id } });
  expect(ap.statusCode, ap.body).toBe(201); const id = ap.json().id;
  const up = await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/agreement`, headers: admin.auth, payload: { title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf(id) } });
  expect(up.statusCode, up.body).toBe(201);
  expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/sign`, headers: s.user.auth, payload: { fullName: 'Owner Name', title: 'Owner', agreementSha256: up.json().sha256, agree: true } })).statusCode).toBe(200);
  expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/decision`, headers: admin.auth, payload: { decision: 'approved', note: 'Approved' } })).statusCode).toBe(200);
}

describe('Sponsor campaign leads', () => {
  it('refuses a business that is not a current sponsor', async () => {
    expect((await ask({ slug, name: 'Early Asker', email: 'early@example.org', message: 'Are you a sponsor yet?', consent: true })).statusCode).toBe(404);
  });

  it('a sponsor page question is a sponsor lead; through a sponsored placement it names the campaign', async () => {
    await makeSponsor();
    const r = await ask({ slug, name: 'Gina Guest', email: 'Gina.Guest@Example.org', message: 'Do you inspect flat roofs?', consent: true });
    expect(r.statusCode, r.body).toBe(202);
    expect(r.json().message).toBe('Your question was sent to Campaign Sponsor Roofing. They may contact you about this question only.');
    expect(await contact('gina.guest@example.org')).toMatchObject({ source: 'sponsor', source_detail: 'Sponsor page', tags: ['sponsor page', 'unverified guest'], email_ok: false, sms_ok: false });

    // The sponsor's own placement points at its sponsor page; the click carries the campaign there.
    const target = `https://${new URL(process.env.PUBLIC_WEB_URL ?? TEST_ENV.PUBLIC_WEB_URL).host}/sponsors/${slug}`;
    const ad = (await sys(`insert into ad_placements (association_id, sponsor_name, business_id, slot, headline, target_url, starts_on, ends_on, status, created_by)
      select association_id, 'Campaign Sponsor Roofing', id, 'home', 'Spring roof checkups', $2, current_date - 1, current_date + 30, 'approved', $3 from businesses where id = $1 returning id`, [s.business.id, target, s.user.id])).rows[0].id;
    const click = await t.app.inject({ method: 'GET', url: `/v1/governance/ads/${ad}/click`, headers: { 'user-agent': 'Mozilla/5.0 Campaign-Test' } });
    expect(click.statusCode).toBe(302); expect(click.headers.location).toBe(`${target}?ad=${ad}`);
    const member = await register(t, 'Signed In Prospect');
    expect((await ask({ slug, adId: ad, name: 'Mo Member', email: 'mo.member@example.org', message: 'Saw your spring checkup offer.', consent: true }, member.auth)).statusCode).toBe(202);
    const c = await contact('mo.member@example.org');
    expect(c).toMatchObject({ source: 'sponsor', source_detail: 'Sponsor campaign: Spring roof checkups', tags: ['sponsor campaign', 'signed-in member'] });
    const q = (await sys('select page, ad_id, from_user_id, id from page_inquiries where crm_contact_id = $1', [c.id])).rows[0];
    expect(q).toMatchObject({ page: 'sponsor', ad_id: ad, from_user_id: member.id });
    expect((await sys('select body from crm_activities where contact_id = $1', [c.id])).rows[0].body)
      .toBe('Question from your sponsor campaign "Spring roof checkups" (signed in). Contact requested about this question only. Saw your spring checkup offer.');
    expect((await sys('select title from crm_tasks where dedupe_key = $1', ['page-inquiry:' + q.id])).rows[0].title).toBe('Reply to question from Mo Member (Sponsor campaign: Spring roof checkups)');
    expect((await sys(`select title, link from notifications where user_id = $1 and event_key = 'page.inquiry' order by created_at`, [s.user.id])).rows.map(x => x.title))
      .toEqual(['New question from your sponsor page', 'New question from your sponsor page']);

    // The owner sees both under Inquiries, From my pages, with the campaign named.
    const list = (await t.app.inject({ method: 'GET', url: `/v1/pages/${s.business.id}/inquiries`, headers: s.user.auth })).json().inquiries;
    expect(list.map((x: any) => [x.page, x.campaign])).toEqual([['sponsor', 'Spring roof checkups'], ['sponsor', null]]);

    // A placement of another business is ignored; the lead is a plain sponsor page lead.
    const otherAd = (await sys(`insert into ad_placements (association_id, sponsor_name, slot, headline, target_url, starts_on, ends_on, status, created_by)
      select association_id, 'Someone Else', 'home', 'Other campaign', 'https://example.org', current_date, current_date + 5, 'approved', $2 from businesses where id = $1 returning id`, [s.business.id, admin.id])).rows[0].id;
    expect((await ask({ slug, adId: otherAd, name: 'Ollie', email: 'ollie@example.org', message: 'Question about roofs.', consent: true })).statusCode).toBe(202);
    expect((await contact('ollie@example.org')).source_detail).toBe('Sponsor page');
    // The sponsor's own people are refused, and so is a missing consent.
    expect((await ask({ slug, name: 'Owner', email: 'own@example.org', message: 'My own question.', consent: true }, s.user.auth)).statusCode).toBe(404);
    expect((await ask({ slug, name: 'No Consent', email: 'nc@example.org', message: 'Without consent.', consent: false })).statusCode).toBe(400);
  });
});
