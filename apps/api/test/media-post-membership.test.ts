// RR-121 (S25-0482, S25-0483, S25-0484, S25-0499; matching member app R-123): story video views and finishes on the member page, post
// impressions in the feeds, and membership activity, in My Numbers. Views and impressions count each visitor once a Central day per item,
// never bots or the business's own people. Membership activity reads full timestamps as their Central calendar day.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let slug: string; let assoc: string; let video: string;
const sys = (q: string, p: unknown[] = []) => t.db.system(s => s.query(q, p));
const UA1 = 'Mozilla/5.0 (Windows NT 10.0) Chrome/130 Story-One'; const UA2 = 'Mozilla/5.0 (Macintosh) Safari/17 Story-Two';
const post = (url: string, payload: unknown, ua: string, ip = '10.121.0.1', headers: Record<string, string> = {}) =>
  t.app.inject({ method: 'POST', url, remoteAddress: ip, headers: { 'user-agent': ua, ...headers }, payload: payload as any });
const metrics = async (u: User, biz: string, q = 'period=today') => (await t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics?businessId=${biz}&${q}`, headers: u.auth })).json();
const kinds = (biz: string) => sys(`select kind, count(*)::int n from page_views where business_id = $1 group by kind order by kind`, [biz]).then(r => Object.fromEntries(r.rows.map(x => [x.kind, x.n])));

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Story Video Bakery'); b = await makeActiveMember(t, admin, 'Story Viewer Print');
  const r = (await sys('select slug, association_id from businesses where id = $1', [a.business.id])).rows[0]; slug = r.slug; assoc = r.association_id;
  video = (await sys(`insert into media_assets (uploaded_by, business_id, kind, mime_type, byte_size, storage_key, status, visibility)
    values ($1, $2, 'video', 'video/mp4', 1000, $3, 'ready', 'public') returning id`, [a.user.id, a.business.id, `test/story-${a.business.id}.mp4`])).rows[0].id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('story video views and finishes', () => {
  it('counts plays and finishes once a day per visitor, only when the published page has a ready video', async () => {
    expect((await post('/v1/pages/views', { kind: 'story_video', slug }, UA1)).statusCode).toBe(404);
    await sys(`insert into business_pages (business_id, status, published_at, intro_video_asset_id) values ($1, 'draft', null, $2)
      on conflict (business_id) do update set status = 'draft', intro_video_asset_id = $2`, [a.business.id, video]);
    expect((await post('/v1/pages/views', { kind: 'story_video', slug }, UA1)).statusCode).toBe(404);
    await sys(`update business_pages set status = 'published', published_at = now() where business_id = $1`, [a.business.id]);
    for (const ua of [UA1, UA1, UA2]) expect((await post('/v1/pages/views', { kind: 'story_video', slug }, ua)).statusCode).toBe(204);
    expect((await post('/v1/pages/views', { kind: 'story_video_complete', slug }, UA1)).statusCode).toBe(204);
    expect((await post('/v1/pages/views', { kind: 'story_video_complete', slug }, UA1)).statusCode).toBe(204);
    expect((await post('/v1/pages/views', { kind: 'story_video', slug }, 'Googlebot/2.1')).statusCode).toBe(204);
    expect((await post('/v1/pages/views', { kind: 'story_video', slug }, 'Mozilla/5.0 Owner', '10.121.0.9', a.user.auth)).statusCode).toBe(204);
    expect((await post('/v1/pages/views', { kind: 'story_video', listingId: video }, UA1)).statusCode).toBe(400);
    expect(await kinds(a.business.id)).toEqual({ story_video: 2, story_video_complete: 1 });
    const m = (await metrics(a.user, a.business.id)).metrics; const v = (k: string) => m.find((x: any) => x.key === k);
    expect(v('story_video_views')).toMatchObject({ group: 'activity', value: 2, format: 'count' });
    expect(v('video_completion')).toMatchObject({ value: 50, format: 'percent', detail: '1 of 2 plays watched to the end' });
    expect(v('profile_views').value).toBe(0); expect(v('unique_visitors').value).toBe(0);
    const rec = (await t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics/records?businessId=${a.business.id}&period=today&metric=video_completion`, headers: a.user.auth })).json();
    expect(rec.columns).toEqual(['Date', 'Plays', 'Watched to the end']); expect(rec.rows[0].slice(1)).toEqual([2, 1]);
    await sys(`update media_assets set status = 'deleted' where id = $1`, [video]);
    expect((await post('/v1/pages/views', { kind: 'story_video', slug }, 'Mozilla/5.0 Later')).statusCode).toBe(404);
    await sys(`update media_assets set status = 'ready' where id = $1`, [video]);
  });
});

describe('post impressions', () => {
  it('counts posts seen by other people once a day each, skips own, unpublished and unseen posts', async () => {
    const mk = async (vis: string, status = 'published') => (await sys(`insert into posts (association_id, author_user_id, business_id, kind, body, visibility, status, published_at)
      values ($1, $2, $3, 'text', $4, $5, $6, case when $6 = 'published' then now() end) returning id`, [assoc, a.user.id, a.business.id, `Impression ${vis} ${status}`, vis, status])).rows[0].id;
    const pub = await mk('public'); const mem = await mk('members'); const draft = await mk('public', 'draft');
    expect((await post('/v1/pages/impressions', { postIds: [pub, mem, draft] }, UA1)).statusCode).toBe(204); // guest: only the public post
    expect((await post('/v1/pages/impressions', { postIds: [pub, pub] }, UA1)).statusCode).toBe(204);
    expect((await post('/v1/pages/impressions', { postIds: [pub, mem] }, 'Mozilla/5.0 Member', '10.121.0.7', b.user.auth)).statusCode).toBe(204);
    expect((await post('/v1/pages/impressions', { postIds: [pub, mem] }, 'Mozilla/5.0 Owner', '10.121.0.9', a.user.auth)).statusCode).toBe(204);
    expect((await post('/v1/pages/impressions', { postIds: [pub] }, 'facebookexternalhit/1.1')).statusCode).toBe(204);
    expect((await post('/v1/pages/impressions', { postIds: [] }, UA1)).statusCode).toBe(400);
    expect((await post('/v1/pages/impressions', { postIds: Array.from({ length: 51 }, () => pub) }, UA1)).statusCode).toBe(400);
    expect((await kinds(a.business.id)).post).toBe(3);
    const m = (await metrics(a.user, a.business.id)).metrics;
    expect(m.find((x: any) => x.key === 'post_impressions')).toMatchObject({ group: 'activity', value: 3 });
    const rec = (await t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics/records?businessId=${a.business.id}&period=today&metric=post_impressions`, headers: a.user.auth })).json();
    expect(rec.rows.map((r: any) => [r[1], r[2]])).toEqual([['Impression public published', 2], ['Impression members published', 1]]);
  });
});

describe('membership activity', () => {
  it('adds up the business\'s people\'s activity by Central day, with records, and only for its own people', async () => {
    const c = await makeActiveMember(t, admin, 'Membership Activity Florist'); const d = await makeActiveMember(t, admin, 'Membership Other Tile');
    const biz = c.business.id; const u = c.user.id;
    // 2026-01-31 23:30 Central is 2026-02-01 05:30 UTC: it belongs to January. 2026-02-01 00:30 Central belongs to February.
    const jan = '2026-01-15T18:00:00Z'; const lateJan = '2026-02-01T05:30:00Z'; const feb = '2026-02-01T06:30:00Z';
    await t.db.system(async s => {
      const p = (await s.query(`insert into posts (association_id, author_user_id, business_id, kind, body, visibility, status, published_at) values ($1,$2,$3,'text','January update from the florist','members','published',$4) returning id`, [assoc, u, biz, jan])).rows[0].id;
      await s.query(`insert into posts (association_id, author_user_id, business_id, kind, body, visibility, status, published_at) values ($1,$2,$3,'text','February update','members','published',$4)`, [assoc, u, biz, feb]);
      await s.query(`insert into comments (post_id, author_user_id, body, status, created_at) values ($1,$2,'Nice work','published',$3), ($1,$2,'Removed note','removed',$3)`, [p, u, lateJan]);
      await s.query(`insert into comments (post_id, author_user_id, body, status, created_at) values ($1,$2,'Not on this business','published',$3)`, [p, d.user.id, jan]);
      const disc = (await s.query(`insert into discussions (association_id, business_id, author_user_id, category, title, body, created_at) values ($1,$2,$3,'general','Spring flower orders','Who is planning spring events',$4) returning id`, [assoc, biz, u, jan])).rows[0].id;
      await s.query(`insert into discussion_replies (discussion_id, author_user_id, body, created_at) values ($1,$2,'Count me in',$3)`, [disc, u, jan]);
      const ev = (await s.query(`insert into events (association_id, organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, status, visibility, network_event)
        values ($1,$2,$3,'networking','January mixer for florists',$4,$5,'America/Chicago','published','members', true) returning id`, [assoc, d.business.id, d.user.id, '2026-01-20T00:00:00Z', '2026-01-20T02:00:00Z'])).rows[0].id;
      await s.query(`insert into event_registrations (event_id, user_id, status, quantity, created_at) values ($1,$2,'confirmed',1,$3)`, [ev, u, jan]);
      await s.query(`insert into intro_requests (association_id, business_id, requester_user_id, target_business_id, reason, status, created_at) values ($1,$2,$3,$4,'Looking for tile work for a new shop','requested',$5)`, [assoc, biz, u, d.business.id, lateJan]);
      await s.query(`insert into point_ledger (association_id, user_id, event_key, points, source_id, created_at) values ($1,$2,'lesson_completed',10,$3,$4)`, [assoc, u, '00000000-0000-0000-0000-000000000121', jan]);
    });
    const m = (await metrics(c.user, biz, 'period=custom&from=2026-01-01&to=2026-01-31')).metrics.find((x: any) => x.key === 'membership_activity');
    expect(m).toMatchObject({ group: 'activity', value: 7,
      detail: '1 post published, 1 comment written, 1 discussion started, 1 discussion reply, 1 event sign-up, 1 introduction requested, 1 lesson completed' });
    const feb1 = (await metrics(c.user, biz, 'period=custom&from=2026-02-01&to=2026-02-28')).metrics.find((x: any) => x.key === 'membership_activity');
    expect(feb1).toMatchObject({ value: 1, detail: '1 post published' });
    const rec = (await t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics/records?businessId=${biz}&period=custom&from=2026-01-01&to=2026-01-31&metric=membership_activity`, headers: c.user.auth })).json();
    expect(rec.columns).toEqual(['Date', 'Activity', 'Person', 'Detail']);
    expect(rec.rows.map((r: any) => [r[0], r[1], r[3]])).toEqual([
      ['2026-01-31', 'Comment written', 'Nice work'], ['2026-01-31', 'Introduction requested', 'Membership Other Tile'],
      ['2026-01-15', 'Discussion reply', 'Spring flower orders'], ['2026-01-15', 'Discussion started', 'Spring flower orders'],
      ['2026-01-15', 'Event sign-up', 'January mixer for florists'], ['2026-01-15', 'Lesson completed', 'Lesson'], ['2026-01-15', 'Post published', 'January update from the florist']]);
    expect((await t.app.inject({ method: 'GET', url: `/v1/revenue-reports/metrics?businessId=${biz}&period=today`, headers: d.user.auth })).statusCode).toBe(403);
    await expect(sys(`select * from app.membership_activity($1, '2026-01-01', '2026-01-31')`, [biz])).rejects.toThrow(/forbidden/);
  });
});
