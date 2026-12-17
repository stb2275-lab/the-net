// RR-86 (S25-0403, S25-0404, S25-0412): a question asked on a member storytelling page, on a Spotlight page, or after scanning the
// member page QR code becomes a lead in that business's CRM (source directory, spotlight or qr) with a note, a reply task and a notice.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>; let slug: string; let assoc: string;
const sys = (q: string, p: unknown[] = []) => t.db.system(s => s.query(q, p));
const ask = (payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
  t.app.inject({ method: 'POST', url: '/v1/pages/inquiries', headers, remoteAddress: '10.86.' + Math.floor(Math.random() * 250) + '.' + Math.floor(Math.random() * 250 + 1), payload });
const feats: string[] = [];
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Story Page Plumbing');
  const b = (await sys('select slug, association_id from businesses where id = $1', [m.business.id])).rows[0]; slug = b.slug; assoc = b.association_id;
});
afterAll(async () => { if (feats.length) await sys('delete from spotlight_features where id = any($1)', [feats]); await t.app.close(); await t.db.close(); });

async function feature(status: string) {
  const iv = (await sys(`insert into spotlight_interviews (association_id, business_id, user_id, preferred_month, topics, status) values ($1, $2, $3, '2030-01-01', 'Our story', 'approved') returning id`, [assoc, m.business.id, m.user.id])).rows[0].id;
  const month = `${1900 + Math.floor(Math.random() * 90)}-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}-01`;
  const id = (await sys(`insert into spotlight_features (association_id, month, business_id, interview_id, headline, story, created_by, status, published_at)
    values ($1, $2, $3, $4, 'Story Page Plumbing fixes Dallas', 'Twenty years of plumbing for Dallas families and small businesses.', $5, $6, now()) returning id`, [assoc, month, m.business.id, iv, admin.id, status])).rows[0].id;
  feats.push(id); return id as string;
}
const contact = (email: string) => sys('select id, source, source_detail, tags, email_ok, sms_ok, owner_user_id, linked_user_id from crm_contacts where business_id = $1 and email = $2', [m.business.id, email]);

describe('Questions from storytelling and Spotlight pages', () => {
  it('a storytelling page question is a CRM lead with a note, a reply task and a notice, recorded once a day', async () => {
    const body = { slug, name: 'Pat Visitor', email: 'Pat.Visitor@Example.org', message: 'Do you replace water heaters?', consent: true };
    expect((await ask({ ...body, consent: false })).statusCode).toBe(400);
    const r = await ask(body);
    expect(r.statusCode).toBe(202);
    expect(r.json().message).toBe('Your question was sent to Story Page Plumbing. They may contact you about this question only.');
    expect((await ask(body)).statusCode).toBe(202);
    const q = (await sys('select * from page_inquiries where business_id = $1 and guest_email = $2', [m.business.id, 'pat.visitor@example.org'])).rows;
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ page: 'profile', via: 'page', guest_name: 'Pat Visitor', from_user_id: null });
    expect(q[0].consent_text).toMatch(/not consent to marketing/);
    expect((await contact('pat.visitor@example.org')).rows).toEqual([{ id: q[0].crm_contact_id, source: 'directory', source_detail: 'Storytelling page', tags: ['page inquiry', 'unverified guest'],
      email_ok: false, sms_ok: false, owner_user_id: m.user.id, linked_user_id: null }]);
    expect((await sys('select body from crm_activities where contact_id = $1', [q[0].crm_contact_id])).rows[0].body)
      .toBe('Question from your storytelling page (name and email not checked). Contact requested about this question only. Do you replace water heaters?');
    expect((await sys('select title, assigned_to from crm_tasks where dedupe_key = $1', ['page-inquiry:' + q[0].id])).rows).toEqual([{ title: 'Reply to question from Pat Visitor (Storytelling page)', assigned_to: m.user.id }]);
    expect((await sys(`select title, link from notifications where user_id = $1 and event_key = 'page.inquiry'`, [m.user.id])).rows)
      .toEqual([{ title: 'New question from your storytelling page', link: '/portal/inquiries?tab=pages' }]);
  });

  it('a question after a QR scan is a qr lead; a signed-in member is marked signed in', async () => {
    const other = await register(t, 'Signed In Asker');
    expect((await ask({ slug, via: 'qr', name: 'Sam Scanner', email: 'sam.scan@example.org', message: 'Saw your table at the expo.', consent: true }, other.auth)).statusCode).toBe(202);
    const c = (await contact('sam.scan@example.org')).rows[0];
    expect(c).toMatchObject({ source: 'qr', source_detail: 'Member page QR code', tags: ['page inquiry', 'signed-in member'] });
    expect((await sys('select via, from_user_id from page_inquiries where crm_contact_id = $1', [c.id])).rows).toEqual([{ via: 'qr', from_user_id: other.id }]);
  });

  it('a Spotlight page question is a spotlight lead; drafts, unknown pages and the business itself are refused', async () => {
    const f = await feature('archived');
    expect((await ask({ featureId: f, name: 'Lou Reader', email: 'lou@example.org', message: 'Loved your Spotlight story.', consent: true })).statusCode).toBe(202);
    const c = (await contact('lou@example.org')).rows[0];
    expect(c).toMatchObject({ source: 'spotlight', source_detail: 'Spotlight page', tags: ['page inquiry', 'unverified guest'] });
    expect((await sys('select page, feature_id from page_inquiries where crm_contact_id = $1', [c.id])).rows).toEqual([{ page: 'spotlight', feature_id: f }]);
    const draft = await feature('draft');
    const ok = { name: 'A', email: 'a@example.org', message: 'Hello there', consent: true };
    expect((await ask({ featureId: draft, ...ok })).statusCode).toBe(404);
    expect((await ask({ slug: 'no-such-member-page', ...ok })).statusCode).toBe(404);
    expect((await ask({ slug, featureId: f, ...ok })).statusCode).toBe(400);
    expect((await ask({ slug, ...ok }, m.user.auth)).statusCode).toBe(404);
  });

  it('only owners, managers and sales reps read the questions', async () => {
    const r = (await t.app.inject({ method: 'GET', url: `/v1/pages/${m.business.id}/inquiries`, headers: m.user.auth })).json();
    expect(r.inquiries.map((x: any) => [x.page, x.via, x.name, x.signedIn])).toEqual([['spotlight', 'page', 'Lou Reader', false], ['profile', 'qr', 'Sam Scanner', true], ['profile', 'page', 'Pat Visitor', false]]);
    expect(r.inquiries[0].spotlight).toBe('Story Page Plumbing fixes Dallas');
    const other = await register(t, 'Not On The Team');
    expect((await t.app.inject({ method: 'GET', url: `/v1/pages/${m.business.id}/inquiries`, headers: other.auth })).statusCode).toBe(403);
    expect((await t.db.tx({ userId: other.id, mfa: false, associationId: assoc }, s => s.query('select count(*)::int n from page_inquiries'))).rows[0].n).toBe(0);
  });
});
