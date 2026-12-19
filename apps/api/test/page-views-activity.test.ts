// RR-89 (S25-0480, 0481, 0485, 0486, 0487, 0488, 0493, 0494, 0495, 0496): My Numbers activity figures. Public member page and showcase item
// views are counted once per visitor per Central day, never for bots or the business's own people; the rest are counted from existing records.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>; let b: Awaited<ReturnType<typeof makeActiveMember>>;
let slug: string; let assoc: string; let listing: string;
const sys = (q: string, p: unknown[] = []) => t.db.system(s => s.query(q, p));
const UA1 = 'Mozilla/5.0 (Windows NT 10.0) Chrome/130 Visitor-One'; const UA2 = 'Mozilla/5.0 (Macintosh) Safari/17 Visitor-Two';
const view = (payload: Record<string, unknown>, ua: string, ip = '10.89.0.1', headers: Record<string, string> = {}) =>
  t.app.inject({ method: 'POST', url: '/v1/pages/views', remoteAddress: ip, headers: { 'user-agent': ua, ...headers }, payload });
const rows = () => sys('select kind, ref_id, day::text as d from page_views where business_id = $1 order by kind', [a.business.id]).then(r => r.rows);

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Activity Count Roofing'); b = await makeActiveMember(t, admin, 'Activity Visitor Signs');
  const r = (await sys('select slug, association_id from businesses where id = $1', [a.business.id])).rows[0]; slug = r.slug; assoc = r.association_id;
  listing = (await sys(`insert into listings (association_id, business_id, kind, name, pricing_mode, primary_action, status, visibility, published_at)
    values ($1, $2, 'service', 'Roof inspection', 'request', 'request_information', 'published', 'public', now()) returning id`, [assoc, a.business.id])).rows[0].id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Page and showcase views', () => {
  it('counts a visitor once a day, leaves out bots and the business itself, and refuses unknown pages', async () => {
    expect((await view({ kind: 'profile', slug }, UA1)).statusCode).toBe(204);
    expect((await view({ kind: 'profile', slug }, UA1)).statusCode).toBe(204);
    expect(await rows()).toHaveLength(1);
    expect((await view({ kind: 'profile', slug }, UA2)).statusCode).toBe(204);
    expect((await view({ kind: 'profile', slug }, 'Googlebot/2.1 (+http://www.google.com/bot.html)')).statusCode).toBe(204);
    expect((await view({ kind: 'profile', slug }, '')).statusCode).toBe(204);
    expect((await view({ kind: 'profile', slug }, 'Mozilla/5.0 Owner-Browser', '10.89.0.9', a.user.auth)).statusCode).toBe(204);
    expect((await view({ kind: 'profile', slug }, 'Mozilla/5.0 Other-Member', '10.89.0.8', b.user.auth)).statusCode).toBe(204);
    expect((await view({ kind: 'listing', listingId: listing }, UA1)).statusCode).toBe(204);
    expect((await view({ kind: 'listing', listingId: listing }, UA1)).statusCode).toBe(204);
    const v = await rows();
    expect(v.map(x => x.kind)).toEqual(['listing', 'profile', 'profile', 'profile']);
    expect(v.find(x => x.kind === 'listing')!.ref_id).toBe(listing);
    const today = (await sys(`select (now() at time zone 'America/Chicago')::date::text d`)).rows[0].d;
    expect(v.every(x => x.d === today)).toBe(true);
    expect((await view({ kind: 'profile', slug: 'no-such-member-page' }, UA1)).statusCode).toBe(404);
    expect((await view({ kind: 'listing', slug }, UA1)).statusCode).toBe(400);
    await sys(`update listings set status = 'archived' where id = $1`, [listing]);
    expect((await view({ kind: 'listing', listingId: listing }, UA2)).statusCode).toBe(404);
    await sys(`update listings set status = 'published' where id = $1`, [listing]);
    // Only the business's own people can read its view rows.
    const mine = await t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics?businessId=${a.business.id}&period=today`, headers: a.user.auth });
    const m = (k: string) => mine.json().metrics.find((x: any) => x.key === k);
    expect(m('profile_views')).toMatchObject({ group: 'activity', value: 3 });
    expect(m('product_views').value).toBe(1);
    expect(m('unique_visitors').value).toBe(3);
  });
});

describe('Activity figures by period', () => {
  it('match hand counts for January to March 2026 and list their records', async () => {
    const c = await makeActiveMember(t, admin, 'Activity Hand Count Glass');
    const biz = c.business.id; const uid = c.user.id;
    await t.db.system(async s => {
      // Views: Jan 10 two visitors on the page (one also opened the item), Feb 2 one visitor on the item; Apr 1 is outside the range.
      const li = (await s.query(`insert into listings (association_id, business_id, kind, name, pricing_mode, primary_action, status, visibility)
        values ($1, $2, 'service', 'Window repair', 'request', 'request_information', 'published', 'public') returning id`, [assoc, biz])).rows[0].id;
      await s.query(`insert into page_views (association_id, business_id, kind, ref_id, visitor_day_hash, day) values
        ($1,$2,'profile',$2,'h1','2026-01-10'), ($1,$2,'profile',$2,'h2','2026-01-10'), ($1,$2,'listing',$3,'h1','2026-01-10'),
        ($1,$2,'listing',$3,'h3','2026-02-02'), ($1,$2,'profile',$2,'h4','2026-04-01')`, [assoc, biz, li]);
      await s.query(`insert into page_inquiries (association_id, business_id, page, via, guest_name, guest_email, message, consent_text, request_digest, request_day, created_at)
        values ($1,$2,'profile','qr','Quinn','quinn@example.org','Need a window fixed','Contact about this question only','d1','2026-01-12','2026-01-12 18:00Z')`, [assoc, biz]);
      await s.query(`insert into listing_inquiries (association_id, listing_id, business_id, from_user_id, from_business_id, kind, message, consent_given, created_at)
        values ($1,$2,$3,$4,$5,'inquiry','Price for two windows?',true,'2026-02-03 18:00Z'), ($1,$2,$3,$4,$5,'inquiry','Outside the range here',true,'2025-12-31 18:00Z')`, [assoc, li, biz, b.user.id, b.business.id]);
      const tl = (await s.query(`insert into tracked_links (code, business_id, destination_url) values ($1, $2, 'https://example.org/glass') returning id`, ['rr89' + Math.random().toString(36).slice(2, 10), biz])).rows[0].id;
      await s.query(`insert into link_clicks (link_id, visitor_day_hash, is_bot, at) values ($1,'x',false,'2026-01-05 18:00Z'), ($1,'y',false,'2026-03-05 18:00Z'), ($1,'z',true,'2026-03-05 18:00Z')`, [tl]);
      const ev = (await s.query(`insert into events (association_id, organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, status, visibility, network_event)
        values ($1,$2,$3,'networking','Glass open house','2026-02-20 23:00Z','2026-02-21 01:00Z','America/Chicago','published','public', true) returning id`, [assoc, biz, uid])).rows[0].id;
      await s.query(`insert into event_registrations (event_id, user_id, status, quantity, created_at, checked_in_at) values
        ($1,$2,'confirmed',2,'2026-02-10 18:00Z','2026-02-20 23:30Z'), ($1,$3,'confirmed',1,'2026-02-11 18:00Z',null), ($1,$4,'canceled',1,'2026-02-12 18:00Z',null)`, [ev, b.user.id, admin.id, a.user.id]);
      await s.query(`insert into crm_contacts (business_id, first_name, last_name, source, created_by, created_at) values
        ($1,'Ana','Lead','event',$2,'2026-01-15 18:00Z'), ($1,'Bo','Lead','referral',$2,'2026-03-15 18:00Z'), ($1,'Old','Lead','event',$2,'2025-11-15 18:00Z')`, [biz, uid]);
      const { ensurePipeline } = await import('../src/routes/v1/crm.js');
      const pipe = await ensurePipeline(s as any, biz, 'sales');
      await s.query(`insert into crm_opportunities (business_id, pipeline_id, stage_key, name, status, probability, created_by, created_at, won_at, lost_at, loss_reason) values
        ($1,$2,'qualified','Qualified job','open',40,$3,'2026-01-20 18:00Z',null,null,null), ($1,$2,'contacted','Early job','open',20,$3,'2026-01-21 18:00Z',null,null,null),
        ($1,$2,'won','Won job','won',100,$3,'2026-02-21 18:00Z','2026-03-01 18:00Z',null,null), ($1,$2,'lost','Lost job','lost',0,$3,'2026-02-22 18:00Z',null,'2026-02-23 18:00Z','price')`, [biz, pipe.id, uid]);
      const post = (await s.query(`insert into posts (association_id, author_user_id, business_id, kind, body, status, published_at, created_at) values ($1,$2,$3,'text','New glass in stock','published','2026-01-02 18:00Z','2026-01-02 18:00Z') returning id`, [assoc, uid, biz])).rows[0].id;
      await s.query(`insert into reactions (post_id, user_id, kind, created_at) values ($1,$2,'like','2026-01-03 18:00Z'), ($1,$3,'like','2026-01-04 18:00Z')`, [post, b.user.id, admin.id]);
      await s.query(`insert into comments (post_id, author_user_id, body, status, created_at) values ($1,$2,'Great!','published','2026-01-03 19:00Z'), ($1,$3,'Hidden','removed','2026-01-03 20:00Z')`, [post, b.user.id, admin.id]);
    });
    const q = `?businessId=${biz}&period=custom&from=2026-01-01&to=2026-03-31`;
    const r = (await t.app.inject({ method: 'GET', url: '/v1/revenue-reports/metrics' + q, headers: c.user.auth })).json();
    const v = (k: string) => r.metrics.find((m: any) => m.key === k);
    expect(r.metrics.filter((m: any) => m.group === 'activity').map((m: any) => m.key)).toEqual(['profile_views', 'unique_visitors', 'product_views', 'inquiries', 'website_clicks',
      'event_registrations', 'event_attendance', 'crm_leads', 'qualified_opportunities', 'post_engagement', 'story_video_views', 'video_completion', 'post_impressions', 'membership_activity']);
    expect(v('profile_views').value).toBe(2); expect(v('product_views').value).toBe(2); expect(v('unique_visitors').value).toBe(3);
    expect(v('inquiries')).toMatchObject({ value: 2, detail: '1 from members, 0 from guests, 1 from your pages' });
    expect(v('website_clicks').value).toBe(2);
    expect(v('event_registrations').value).toBe(3); expect(v('event_attendance').value).toBe(2);
    expect(v('crm_leads').value).toBe(2);
    expect(v('qualified_opportunities').value).toBe(2);
    expect(v('post_engagement')).toMatchObject({ value: 3, detail: '2 reactions, 1 comments' });
    expect(v('profile_views').definition).toMatch(/once a day/);

    const recs = (k: string) => t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics/records${q}&metric=${k}`, headers: c.user.auth }).then(x => x.json());
    expect((await recs('product_views')).rows).toEqual([['2026-02-02', 'Window repair', 1], ['2026-01-10', 'Window repair', 1]]);
    expect((await recs('unique_visitors')).rows).toEqual([['2026-02-02', 1], ['2026-01-10', 2]]);
    expect((await recs('inquiries')).rows).toEqual([['2026-02-03', 'Activity Visitor Signs', 'Window repair', 'Member inquiry'], ['2026-01-12', 'Quinn', 'Member page', 'QR code question']]);
    expect((await recs('event_attendance')).rows).toEqual([['2026-02-20', 'Glass open house', 2]]);
    expect((await recs('qualified_opportunities')).rows.map((x: any[]) => x[1])).toEqual(['Won job', 'Qualified job']);
    expect((await recs('post_engagement')).rows).toEqual([['2026-01-04', 'New glass in stock', 1, 0], ['2026-01-03', 'New glass in stock', 1, 1]]);
    const csv = await t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics.csv${q}`, headers: c.user.auth });
    expect(csv.body).toMatch(/Profile views/); expect(csv.body).toMatch(/Social media engagement/);
    // Another member cannot read these figures.
    expect((await t.app.inject({ method: 'GET', url: '/v1/revenue-reports/metrics' + q, headers: b.user.auth })).statusCode).toBe(403);
  });
});
