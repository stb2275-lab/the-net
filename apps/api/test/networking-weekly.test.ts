// RR-151 (C21-0127 networking dashboard, C21-0128 personalized weekly networking recommendations).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { networkingWeeklyNotices } from '../src/lib/networking-weekly.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let d: M; let e: M; let f: M; let assoc: string; let ev: string;
const n = Math.random().toString(36).slice(2, 8);
const city = `Nwtown ${n}`; const word = `zq${n}gutters`;
const go = (u: User, url: string) => t.app.inject({ method: 'GET', url, headers: u.auth });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  [a, b, c, d, e, f] = [await makeActiveMember(t, admin, `Nw A ${n}`), await makeActiveMember(t, admin, `Nw B ${n}`), await makeActiveMember(t, admin, `Nw C ${n}`),
    await makeActiveMember(t, admin, `Nw D ${n}`), await makeActiveMember(t, admin, `Nw E ${n}`), await makeActiveMember(t, admin, `Nw F ${n}`)];
  assoc = (await sys('select association_id x from businesses where id = $1', [a.business.id])).rows[0].x;
  await sys(`update businesses set primary_industry_id = 1, city = $2, services_text = $3, match_discovery_enabled = true where id = $1`, [a.business.id, city, `We clean ${word} and roofs`]);
  await sys(`update businesses set primary_industry_id = 1, city = $2, match_discovery_enabled = true where id = $1`, [c.business.id, city]);
  await sys(`update businesses set primary_industry_id = 2, city = $2, seeks_from_members = $3, match_discovery_enabled = true where id = $1`, [d.business.id, city, `Looking for someone for ${word}`]);
  await sys(`update businesses set primary_industry_id = 1, city = $2, match_discovery_enabled = true where id = $1`, [b.business.id, city]);
  await sys(`update businesses set primary_industry_id = 1, city = $2, match_discovery_enabled = true where id = $1`, [f.business.id, city]);
  // B was introduced to A (waiting on A); B sent A a referral that has sat for 10 days; A sent B one that B has not accepted for 8 days.
  await sys(`insert into intro_requests(association_id, business_id, requester_user_id, target_business_id, reason, status) values ($1,$2,$3,$4,'Both of us serve homeowners in the area.','introduced')`,
    [assoc, b.business.id, b.user.id, a.business.id]);
  await sys(`insert into referrals(association_id, referring_business_id, referring_user_id, receiving_business_id, prospect_label, summary, dedupe_key, stage, stage_changed_at, created_at)
    values ($1,$2,$3,$4,'Homeowner on Elm','Needs gutters cleaned','nw1${n}','accepted', now() - interval '10 days', now() - interval '12 days')`, [assoc, b.business.id, b.user.id, a.business.id]);
  await sys(`insert into referrals(association_id, referring_business_id, referring_user_id, receiving_business_id, prospect_label, summary, dedupe_key, stage, created_at)
    values ($1,$2,$3,$4,'Office manager','Needs a roof check','nw2${n}','submitted', now() - interval '8 days')`, [assoc, a.business.id, a.user.id, b.business.id]);
  // A and F held a one-to-one 90 days ago and nothing since.
  await sys(`insert into one_to_ones(association_id, business_id, requester_user_id, partner_business_id, status, scheduled_at, created_at, updated_at)
    values ($1,$2,$3,$4,'completed', now() - interval '90 days', now() - interval '95 days', now() - interval '90 days')`, [assoc, a.business.id, a.user.id, f.business.id]);
  ev = (await sys(`insert into events(association_id, organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, visibility, status, network_event)
    values ($1,$2,$3,'networking',$4, now() + interval '2 days', now() + interval '2 days 2 hours','America/Chicago','public','published', true) returning id`, [assoc, c.business.id, c.user.id, `Nw mixer ${n}`])).rows[0].id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Networking dashboard (C21-0127)', () => {
  it('shows what waits on the business, its relationships, referral counts and collaboration', async () => {
    const r = await go(a.user, `/v1/networking/overview?businessId=${a.business.id}`);
    expect(r.statusCode, r.body).toBe(200); const o = r.json();
    expect(o.introductions.waitingOnYou).toEqual([expect.objectContaining({ status: 'introduced', what: expect.stringContaining(`Nw B ${n}`), link: '/portal/introductions?tab=mine' })]);
    const rel = Object.fromEntries(o.relationships.map((x: any) => [x.businessId, x]));
    expect(rel[b.business.id]).toMatchObject({ referralsSent: 1, referralsReceived: 1, introductions: 0 });
    expect(rel[f.business.id]).toMatchObject({ meetings: 1 });
    expect(rel[c.business.id]).toBeUndefined();
    expect(o.referrals).toEqual({ sentOpen: 1, sentWon: 0, sentTotal: 1, receivedOpen: 1, receivedWon: 0, receivedTotal: 1 });
    expect(o.collaboration.meetingsHeld).toEqual([expect.objectContaining({ with: `Nw F ${n}` })]);
    // B sees the same introduction as waiting on others.
    const rb = (await go(b.user, `/v1/networking/overview?businessId=${b.business.id}`)).json();
    expect(rb.introductions.waitingOnOthers.map((x: any) => x.what)).toEqual([expect.stringContaining(`Waiting for Nw A ${n}`)]);
  });

  it('is only for the business\'s own people', async () => {
    expect((await go(e.user, `/v1/networking/overview?businessId=${a.business.id}`)).statusCode).toBe(403);
    expect((await go(e.user, `/v1/networking/weekly?businessId=${a.business.id}`)).statusCode).toBe(403);
  });
});

describe('Weekly networking recommendations (C21-0128)', () => {
  it('suggests businesses that fit and never one the business already deals with', async () => {
    const r = await go(a.user, `/v1/networking/weekly?businessId=${a.business.id}`);
    expect(r.statusCode, r.body).toBe(200); const w = r.json();
    expect(new Date(w.weekStart + 'T12:00:00Z').getUTCDay()).toBe(1);
    expect(w.weekEnd > w.weekStart).toBe(true);
    const s = Object.fromEntries(w.suggestions.map((x: any) => [x.businessId, x]));
    expect(s[c.business.id].reasons).toEqual(expect.arrayContaining([expect.stringMatching(/^Same industry/), `Same city: ${city}`]));
    expect(s[d.business.id].reasons).toEqual(expect.arrayContaining(['Says it is looking for what you offer', `Same city: ${city}`]));
    expect(s[c.business.id].links.introduction).toBe(`/portal/introductions?tab=ask&to=${c.business.id}`);
    expect(s[b.business.id]).toBeUndefined(); expect(s[f.business.id]).toBeUndefined(); expect(s[a.business.id]).toBeUndefined();
    expect(w.suggestions.length).toBeLessThanOrEqual(5);
  });

  it('lists introductions to answer, referral follow-ups, events not registered for and quiet relationships', async () => {
    const w = (await go(a.user, `/v1/networking/weekly?businessId=${a.business.id}`)).json();
    expect(w.introductionsToAnswer).toHaveLength(1);
    expect(w.referralFollowUps.map((x: any) => x.what).sort()).toEqual([`Referral from Nw B ${n}: update its stage or follow up.`, `Referral you sent to Nw B ${n} is still waiting to be accepted.`]);
    expect(w.events.map((x: any) => x.id)).toContain(ev);
    expect(w.reconnect).toEqual([expect.objectContaining({ businessId: f.business.id, links: expect.objectContaining({ meeting: `/portal/network?tab=meetings&to=${f.business.id}` }) })]);
    expect(w.summary).toMatchObject({ introductionsToAnswer: 1, referralFollowUps: 2, reconnect: 1 });
    // Once registered, the event is no longer suggested.
    await sys(`insert into event_registrations(event_id, user_id, status, quantity) values ($1,$2,'confirmed',1)`, [ev, a.user.id]);
    const w2 = (await go(a.user, `/v1/networking/weekly?businessId=${a.business.id}`)).json();
    expect(w2.events.map((x: any) => x.id)).not.toContain(ev);
  });

  it('the Monday notice goes once per person, business and week', async () => {
    const now = (await sys(`select extract(isodow from now() at time zone 'America/Chicago')::int dow, extract(hour from now() at time zone 'America/Chicago')::int hr`)).rows[0];
    const first = await t.db.system(x => networkingWeeklyNotices(x));
    const again = await t.db.system(x => networkingWeeklyNotices(x));
    expect(again).toBe(0);
    const mine = (await sys(`select count(*)::int n from notifications where user_id = $1 and event_key = 'networking.weekly'`, [a.user.id])).rows[0].n;
    if (now.dow === 1 && now.hr >= 8) { expect(first).toBeGreaterThan(0); expect(mine).toBe(1); } else { expect(first).toBe(0); expect(mine).toBe(0); }
  });
});
