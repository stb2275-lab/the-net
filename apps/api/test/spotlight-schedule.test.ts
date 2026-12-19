// P-01 Spotlight of the Month management: the scheduling panel fields, draft to archived statuses, scheduling up to 24 months ahead,
// automatic publication at the scheduled time, automatic archiving of the previous spotlight (content kept) and Spotlight History.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { spotlightSync } from '../src/routes/v1/spotlight.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let marketer: User; let a: M; let b: M; let assoc: string;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u ? u.auth : { 'x-thenet-association': 'the-net' }, payload: payload as any });
const wording = async (u: User, id: string) => { const rev = (await t.db.system(s => s.query('select editorial_revision r from spotlight_features where id = $1', [id]))).rows[0].r; const r = await inj(u, 'POST', `/features/${id}/wording`, { revision: rev, approve: true }); expect(r.statusCode, r.body).toBe(200); };
const monthAhead = (n: number) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const story = 'A family business that has served Dallas homes and offices for three decades.';

async function consentedInterview(m: M) {
  const iv = (await inj(m.user, 'POST', '/interviews', { businessId: m.business.id, preferredMonth: monthAhead(30).slice(0, 7), topics: 'Our story in Dallas' })).json().id;
  await inj(admin, 'POST', `/interviews/${iv}`, { action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' });
  await inj(admin, 'POST', `/interviews/${iv}`, { action: 'recorded' });
  return iv as string;
}
let ivA = ''; let ivB = '';

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); marketer = await makeAdmin(t, 'marketing_admin');
  a = await makeActiveMember(t, admin, 'Sched Alpha Roofing'); b = await makeActiveMember(t, admin, 'Sched Beta Bakery');
  assoc = (await t.db.system(s => s.query('select association_id x from businesses where id = $1', [a.business.id]))).rows[0].x;
  ivA = await consentedInterview(a); ivB = await consentedInterview(b);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('P-01 Spotlight scheduling', () => {
  let fA = ''; let listing = '';
  it('the scheduling panel saves every field; 24 months ahead is the limit; products and services must be the featured business\'s own', async () => {
    listing = (await t.db.system(s => s.query(`insert into listings(association_id, business_id, kind, name, pricing_mode, price_cents, status, primary_action) values ($1,$2,'service','Roof inspection','fixed',15000,'published','book_now') returning id`, [assoc, a.business.id]))).rows[0].id;
    const other = (await t.db.system(s => s.query(`insert into listings(association_id, business_id, kind, name, pricing_mode, price_cents, status, primary_action) values ($1,$2,'physical','Sourdough loaf','fixed',900,'published','request_information') returning id`, [assoc, b.business.id]))).rows[0].id;
    expect((await inj(admin, 'POST', '/features', { month: monthAhead(25), businessId: a.business.id, interviewId: ivA, headline: 'Too far ahead', story })).json().error).toBe('too_far_ahead');
    expect((await inj(admin, 'POST', '/features', { month: monthAhead(3), businessId: a.business.id, interviewId: ivA, headline: 'Wrong listing', story, listingIds: [other] })).json().error).toBe('listing_not_found');
    const r = await inj(marketer, 'POST', '/features', { month: monthAhead(24), businessId: a.business.id, interviewId: ivA, headline: 'Alpha Roofing keeps Dallas dry', story,
      coverUrl: 'https://cdn.example.org/alpha-cover.jpg', videoUrl: 'https://video.example.org/alpha', listingIds: [listing], showWeb: true, showApp: false, socialChannels: ['facebook', 'linkedin'], socialMessage: 'Meet this month\'s Spotlight', submit: false });
    expect(r.statusCode).toBe(201); expect(r.json().status).toBe('draft');
    fA = r.json().id;
    const row = ((await inj(marketer, 'GET', '/features/admin')).json().features as any[]).find(f => f.id === fA);
    expect(row).toMatchObject({ status: 'draft', coverUrl: 'https://cdn.example.org/alpha-cover.jpg', showWeb: true, showApp: false, socialChannels: ['facebook', 'linkedin'], services: [{ name: 'Roof inspection' }], products: [] });
    expect(new Date(row.expiresAt).getTime()).toBeGreaterThan(new Date(row.publishAt).getTime());
  });

  it('draft, pending approval and scheduled; only a publisher approves, and only after the member consents', async () => {
    expect((await inj(marketer, 'POST', `/features/${fA}/status`, { action: 'submit' })).statusCode).toBe(200);
    expect((await inj(marketer, 'POST', `/features/${fA}/status`, { action: 'approve' })).statusCode).toBe(403);
    expect((await inj(admin, 'POST', `/features/${fA}/status`, { action: 'approve' })).json().error).toBe('consent_required');
    await inj(a.user, 'POST', `/interviews/${ivA}`, { action: 'consent' });
    expect((await inj(admin, 'POST', `/features/${fA}/status`, { action: 'approve' })).json().error).toBe('wording_approval_required');
    await wording(a.user, fA);
    expect((await inj(admin, 'POST', `/features/${fA}/status`, { action: 'approve' })).statusCode).toBe(200);
    expect(((await inj(admin, 'GET', '/features/admin')).json().features as any[]).find(f => f.id === fA).status).toBe('scheduled');
    expect(((await inj(null, 'GET', '/features?limit=60')).json().features as any[]).some(f => f.id === fA)).toBe(false);
    // Editing a scheduled spotlight sends it back for approval.
    expect((await inj(marketer, 'PATCH', `/features/${fA}`, { month: monthAhead(24), businessId: a.business.id, interviewId: ivA, headline: 'Alpha Roofing keeps Dallas dry, again', story, listingIds: [listing] })).statusCode).toBe(200);
    expect(((await inj(admin, 'GET', '/features/admin')).json().features as any[]).find(f => f.id === fA).status).toBe('pending_approval');
  });

  it('one spotlight a month unless a publisher authorizes more than one', async () => {
    await inj(b.user, 'POST', `/interviews/${ivB}`, { action: 'consent' });
    const body = { month: monthAhead(24), businessId: b.business.id, interviewId: ivB, headline: 'Beta Bakery rises early', story };
    expect((await inj(admin, 'POST', '/features', body)).json().error).toBe('month_taken');
    expect((await inj(marketer, 'POST', '/features', { ...body, allowMultiple: true })).statusCode).toBe(403);
    expect((await inj(admin, 'POST', '/features', { ...body, allowMultiple: true })).json().error).toBe('month_taken'); // the first one was not marked as shared
    await t.db.system(s => s.query('update spotlight_features set allow_multiple = true where id = $1', [fA]));
    expect((await inj(admin, 'POST', '/features', { ...body, allowMultiple: true })).statusCode).toBe(201);
  });

  it('publishes at the scheduled time, archives the spotlight it replaces with content kept, expires at the end, and keeps all of them in Spotlight History', async () => {
    // An earlier spotlight that ran last month.
    const prev = (await t.db.system(s => s.query(`insert into spotlight_features(association_id, month, business_id, interview_id, headline, story, created_by, status, published_at, publish_at, expires_at)
      values ($1, date_trunc('month', now() at time zone 'America/Chicago')::date - interval '1 month', $2, $3, 'Beta Bakery last month', $4, $5, 'published', now() - interval '30 days', now() - interval '40 days', now() + interval '1 day') returning id`, [assoc, b.business.id, ivB, story, admin.id]))).rows[0].id;
    const cur = (await inj(admin, 'POST', '/features', { month: monthAhead(20), businessId: a.business.id, interviewId: ivA, headline: 'Alpha Roofing goes live', story, publishAt: new Date(Date.now() + 3600e3).toISOString(), submit: true })).json().id;
    await wording(a.user, cur);
    expect((await inj(admin, 'POST', `/features/${cur}/status`, { action: 'approve' })).statusCode).toBe(200);
    let pub = (await inj(null, 'GET', '/features?limit=60')).json().features as any[];
    expect(pub.some(f => f.id === cur)).toBe(false);
    // The scheduled time arrives.
    await t.db.system(s => s.query(`update spotlight_features set publish_at = now() - interval '1 minute' where id = $1`, [cur]));
    expect((await t.db.system(s => spotlightSync(s))).published).toBeGreaterThanOrEqual(1);
    pub = (await inj(null, 'GET', '/features?limit=60')).json().features as any[];
    expect(pub.some(f => f.id === cur)).toBe(true);
    const old = (await t.db.system(s => s.query('select status, archived_at, headline, story from spotlight_features where id = $1', [prev]))).rows[0];
    expect(old.status).toBe('archived'); expect(old.archived_at).not.toBeNull(); expect(old.headline).toBe('Beta Bakery last month'); expect(old.story).toBe(story);
    const note = (await t.db.system(s => s.query(`select count(*)::int n from notifications where user_id = $1 and event_key = 'spotlight.published'`, [a.user.id]))).rows[0].n;
    expect(note).toBe(1);
    // Mobile app visibility follows its own switch.
    const app = (await inj(null, 'GET', '/features?limit=60&channel=app')).json().features as any[];
    expect(app.some(f => f.id === cur)).toBe(true);
    // Expiry, then history.
    await t.db.system(s => s.query(`update spotlight_features set expires_at = now() - interval '1 minute' where id = $1`, [cur]));
    expect((await t.db.system(s => spotlightSync(s))).expired).toBeGreaterThanOrEqual(1);
    expect(((await inj(null, 'GET', '/features?limit=60')).json().features as any[]).some(f => f.id === cur)).toBe(false);
    const hist = (await inj(null, 'GET', '/features/history')).json().features as any[];
    expect(hist.find(f => f.id === cur)?.status).toBe('expired');
    expect(hist.find(f => f.id === prev)?.status).toBe('archived');
    // Published, expired and archived spotlights are kept as they ran.
    expect((await inj(admin, 'PATCH', `/features/${cur}`, { month: monthAhead(20), businessId: a.business.id, interviewId: ivA, headline: 'Rewrite history', story })).json().error).toBe('not_editable');
  });
});
