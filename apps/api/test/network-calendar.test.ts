// RR-110 (PROMPT 18 S25-0609): the network publishing calendar. For one Central-time month it lists, across every business, Spotlight of the
// Month publications and ends, event starts, sponsor ad campaign starts and ends, and scheduled or published promotions and public
// announcements. Drafts, member-only announcements and ordinary posts stay off. Members and administrators without one of spotlight.manage,
// events.manage, sponsors.manage or association.manage cannot read it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let marketing: User; let moderator: User; let a: M; let b: M;
const n = Math.random().toString(36).slice(2, 8);
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const get = (u: User, month: string) => t.app.inject({ method: 'GET', url: `/v1/admin/publishing-calendar?month=${month}`, headers: u.auth });
const ids: Record<string, string> = {};
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); marketing = await makeAdmin(t, 'marketing_admin'); moderator = await makeAdmin(t, 'content_moderator');
  a = await makeActiveMember(t, admin, `Calendar Alpha ${n}`); b = await makeActiveMember(t, admin, `Calendar Beta ${n}`);
  const assoc = `(select association_id from businesses where id = $1)`;
  ids.spot = (await sys(`insert into spotlight_features(association_id, month, business_id, headline, story, created_by, status, publish_at, expires_at)
    values (${assoc}, '2031-03-01', $1, $2, 'A family roofing business that has grown with the network for five years.', $3, 'scheduled', '2031-03-01T06:00:00Z', '2031-04-01T05:00:00Z') returning id`,
    [a.business.id, `Spotlight ${n}`, a.user.id])).rows[0].id;
  ids.event = (await sys(`insert into events(association_id, organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, status, visibility)
    values (${assoc}, $1, $2, 'networking', $3, '2031-03-12T23:30:00Z', '2031-03-13T01:30:00Z', 'America/Chicago', 'published', 'public') returning id`, [b.business.id, b.user.id, `Mixer ${n}`])).rows[0].id;
  await sys(`insert into events(association_id, organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, status)
    values (${assoc}, $1, $2, 'networking', $3, '2031-03-14T23:30:00Z', '2031-03-15T01:30:00Z', 'America/Chicago', 'draft')`, [b.business.id, b.user.id, `Draft mixer ${n}`]);
  ids.ad = (await sys(`insert into ad_placements(association_id, sponsor_name, business_id, slot, headline, target_url, starts_on, ends_on, status, created_by)
    values (${assoc}, 'Calendar Beta', $1, 'home', $2, 'https://example.com/beta', '2031-03-05', '2031-03-20', 'approved', $3) returning id`, [b.business.id, `Spring ad ${n}`, b.user.id])).rows[0].id;
  const post = (kind: string, vis: string, status: string, at: string, body: string) => sys(`insert into posts(association_id, business_id, author_user_id, kind, visibility, status, scheduled_at, body)
    values (${assoc}, $1, $2, $3, $4, $5, $6, $7) returning id`, [a.business.id, a.user.id, kind, vis, status, at, body]).then(r => r.rows[0].id as string);
  ids.promo = await post('promotion', 'members', 'scheduled', '2031-03-10T15:00:00Z', `Spring promotion ${n}`);
  ids.pub = await post('announcement', 'public', 'scheduled', '2031-03-11T15:00:00Z', `Public announcement ${n}`);
  await post('announcement', 'members', 'scheduled', '2031-03-11T16:00:00Z', `Members announcement ${n}`);
  await post('text', 'public', 'scheduled', '2031-03-11T17:00:00Z', `Ordinary post ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Network publishing calendar', () => {
  it('members and administrators without a publishing permission cannot read it; the month must be valid', async () => {
    expect((await get(a.user, '2031-03')).statusCode).toBe(403);
    expect((await get(moderator, '2031-03')).statusCode).toBe(403);
    expect((await get(admin, '2031-13')).statusCode).toBe(400);
    expect((await get(marketing, '2031-03')).statusCode).toBe(200);
  });

  it('lists spotlights, events, campaigns and promotional posts of every business by time, with ends marked', async () => {
    const r = (await get(admin, '2031-03')).json();
    const mine = r.items.filter((i: any) => [`Spotlight ${n}`, `Mixer ${n}`, `Spring ad ${n}`, `Spring promotion ${n}`, `Public announcement ${n}`].includes(i.title));
    expect(mine.map((i: any) => [i.type, i.marker, i.at])).toEqual([
      ['spotlight', 'start', '2031-03-01T06:00:00.000Z'],
      ['campaign', 'start', '2031-03-05T06:00:00.000Z'],
      ['post', 'start', '2031-03-10T15:00:00.000Z'],
      ['post', 'start', '2031-03-11T15:00:00.000Z'],
      ['event', 'start', '2031-03-12T23:30:00.000Z'],
      ['campaign', 'end', '2031-03-20T05:00:00.000Z'],
    ]);
    expect(mine.find((i: any) => i.type === 'spotlight')).toMatchObject({ id: ids.spot, status: 'scheduled', business: `Calendar Alpha ${n}`, endAt: '2031-04-01T05:00:00.000Z', link: '/portal/admin?tab=spotlight' });
    expect(mine.find((i: any) => i.type === 'event')).toMatchObject({ id: ids.event, business: `Calendar Beta ${n}`, link: `/events/${ids.event}` });
    expect(mine.find((i: any) => i.type === 'campaign')).toMatchObject({ id: ids.ad, slot: 'home', status: 'approved', link: '/portal/governance?tab=ads' });
    expect(mine.find((i: any) => i.title === `Spring promotion ${n}`)).toMatchObject({ id: ids.promo, slot: 'promotion', link: null });
    const all = r.items.map((i: any) => i.title);
    for (const x of [`Draft mixer ${n}`, `Members announcement ${n}`, `Ordinary post ${n}`]) expect(all).not.toContain(x);
    expect(r).toMatchObject({ month: '2031-03', timeZone: 'America/Chicago' });
    expect(r.counts.spotlight).toBeGreaterThanOrEqual(1);
  });

  it('months follow Central time: the spotlight end on April 1 at midnight Central falls in April, not March', async () => {
    const apr = (await get(admin, '2031-04')).json();
    expect(apr.items.filter((i: any) => i.id === ids.spot).map((i: any) => i.marker)).toEqual(['end']);
    const mar = (await get(admin, '2031-03')).json();
    expect(mar.items.filter((i: any) => i.id === ids.spot).map((i: any) => i.marker)).toEqual(['start']);
    const feb = (await get(admin, '2031-02')).json();
    expect(feb.items.some((i: any) => Object.values(ids).includes(i.id))).toBe(false);
  });
});
