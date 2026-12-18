// RR-132 (S25-0631; matching member app R-134): the office sets sponsor renewal notices: on or off, the first notice 1 to 180 days before
// the end date, an optional second notice with fewer days, and whether the sponsor's business is told. The office gets "Sponsorship renewal
// for <name> is due <date>", plus "(second notice)" inside the second window; the sponsor business gets "Your sponsorship <tier> ends on
// <date>. Contact the office to renew." in its notices and on Home. In-app only. The pipeline renewal list follows the first notice window.
// Settings are network-wide and other test files run at the same time, so this file keeps the first window at 25 days or more.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { sponsorRenewalNotices } from '../src/routes/v1/sponsor-agreements.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let near: M; let mid: M; let far: M; let other: M; let assoc: string; let today: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const plus = (d: number) => new Date(Date.parse(today + 'T00:00:00Z') + d * 864e5).toISOString().slice(0, 10);
const long = (d: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d + 'T00:00:00Z'));
const ids: Record<string, string> = {};
async function active(m: M, endsIn: number, tag: string) {
  const tier = (await sys(`insert into sponsor_tiers(association_id, key, name, rank) values ($1, $2, $3, 50) returning id`, [assoc, `rn_${tag}_${n}`, `Renewal ${tag} ${n}`])).rows[0].id;
  const ap = (await sys(`insert into sponsor_applications(association_id, business_id, user_id, tier_id, status) values ($1,$2,$3,$4,'approved') returning id`, [assoc, m.business.id, m.user.id, tier])).rows[0].id;
  ids[tag] = (await sys(`insert into sponsor_agreements(association_id, application_id, business_id, tier_name, tier_key, starts_on, ends_on, amount_cents, slot, terms, deliverables, status, created_by, activated_at, accepted_by, accepted_at, paid_reference, paid_at, paid_by)
    values ($1,$2,$3,$4,$5,$6,$7,10000,'newsletter','Fixed terms for the test period.','{Recognition}','active',$8, now(), $9, now(), 'Renewal check ' || $5, now(), $8) returning id`,
    [assoc, ap, m.business.id, `Renewal ${tag} ${n}`, `rn_${tag}_${n}`, plus(-30), plus(endsIn), admin.id, m.user.id])).rows[0].id;
}
const titles = async (u: User) => (await sys(`select title from notifications where user_id = $1 and event_key = 'sponsor.renewal' and title like '%${n}%' order by title`, [u.id])).rows.map(r => r.title);
const officeTitles = async () => (await sys(`select title from notifications where user_id = $1 and event_key = 'sponsor.renewal' and title like '%Renewal Biz%${n}%' order by title`, [admin.id])).rows.map(r => r.title);
const put = (b: any) => go(admin, 'PUT', '/sponsors/renewal-settings', b);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  today = (await sys(`select (now() at time zone 'America/Chicago')::date::text d`)).rows[0].d;
  [near, mid, far, other] = [await makeActiveMember(t, admin, `Renewal Biz Near ${n}`), await makeActiveMember(t, admin, `Renewal Biz Mid ${n}`), await makeActiveMember(t, admin, `Renewal Biz Far ${n}`), await makeActiveMember(t, admin, `Renewal Biz Other ${n}`)];
  assoc = (await sys('select association_id x from businesses where id = $1', [near.business.id])).rows[0].x;
  await active(near, 10, 'near'); await active(mid, 30, 'mid'); await active(far, 50, 'far');
});
afterAll(async () => { await put({ enabled: true, firstDays: 60, secondDays: 0, notifySponsor: true }); await t.app.close(); await t.db.close(); });

describe('Sponsor renewal notices', () => {
  it('only the sponsorship office reads and sets the settings; the second notice must be fewer days than the first', async () => {
    expect((await go(near.user, 'GET', '/sponsors/renewal-settings')).statusCode).toBe(403);
    expect((await go(near.user, 'PUT', '/sponsors/renewal-settings', { enabled: true, firstDays: 40, secondDays: 0, notifySponsor: true })).statusCode).toBe(403);
    expect((await put({ enabled: true, firstDays: 181, secondDays: 0 })).statusCode).toBe(400);
    expect((await put({ enabled: true, firstDays: 0, secondDays: 0 })).statusCode).toBe(400);
    expect((await put({ enabled: true, firstDays: 40, secondDays: 40 })).json().error).toBe('second_notice_too_early');
    const r = await put({ enabled: true, firstDays: 40, secondDays: 20, notifySponsor: true });
    expect(r.json()).toMatchObject({ enabled: true, firstDays: 40, secondDays: 20, notifySponsor: true });
    expect((await go(admin, 'GET', '/sponsors/renewal-settings')).json()).toMatchObject({ firstDays: 40, secondDays: 20 });
    expect((await sys(`select count(*)::int n from audit_log where action = 'sponsorship.renewal_settings' and actor_user_id = $1`, [admin.id])).rows[0].n).toBeGreaterThan(0);
  });

  it('sends the first notice inside the first window and the second inside the second window, once each, to the office and the sponsor', async () => {
    await t.db.system(x => sponsorRenewalNotices(x));
    expect(await officeTitles()).toEqual([`Sponsorship renewal for Renewal Biz Mid ${n} is due ${long(plus(30))}`, `Sponsorship renewal for Renewal Biz Near ${n} is due ${long(plus(10))} (second notice)`]);
    expect(await titles(mid.user)).toEqual([`Your sponsorship Renewal mid ${n} ends on ${long(plus(30))}. Contact the office to renew.`]);
    expect(await titles(near.user)).toEqual([`Your sponsorship Renewal near ${n} ends on ${long(plus(10))}. Contact the office to renew.`]);
    expect(await titles(far.user)).toEqual([]);
    expect(await titles(other.user)).toEqual([]);
    await t.db.system(x => sponsorRenewalNotices(x));
    expect((await officeTitles()).length).toBe(2);
    // Home: the sponsor business sees its own notice with the days left; nobody else can ask for it.
    const h = (await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/renewal-notices?businessId=${mid.business.id}`, headers: mid.user.auth })).json();
    expect(h.notices).toEqual([{ agreementId: ids.mid, tier: `Renewal mid ${n}`, endsOn: plus(30), daysLeft: 30, text: `Your sponsorship Renewal mid ${n} ends on ${long(plus(30))}. Contact the office to renew.` }]);
    expect((await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/renewal-notices?businessId=${far.business.id}`, headers: far.user.auth })).json().notices).toEqual([]);
    expect((await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/renewal-notices?businessId=${mid.business.id}`, headers: other.user.auth })).statusCode).toBe(403);
    // In-app only by default.
    expect((await sys(`select in_app, push, email, sms from notification_event_defaults where event_key = 'sponsor.renewal'`)).rows[0]).toEqual({ in_app: 'immediate', push: 'off', email: 'off', sms: 'off' });
  });

  it('the pipeline renewal list follows the first window; notices off or sponsors not told stop the matching notices', async () => {
    const stage = async () => { const p = (await go(admin, 'GET', '/sponsors/pipeline')).json(); return { days: p.renewalDays, renewal: p.stages.find((s: any) => s.key === 'renewal').items.map((i: any) => i.business), active: p.stages.find((s: any) => s.key === 'active').items.map((i: any) => i.business) }; };
    let s = await stage();
    expect(s.days).toBe(40);
    expect(s.renewal).toEqual(expect.arrayContaining([`Renewal Biz Near ${n}`, `Renewal Biz Mid ${n}`]));
    expect(s.active).toContain(`Renewal Biz Far ${n}`);
    await put({ enabled: true, firstDays: 55, secondDays: 0, notifySponsor: false });
    s = await stage();
    expect(s.renewal).toContain(`Renewal Biz Far ${n}`);
    await t.db.system(x => sponsorRenewalNotices(x));
    expect(await officeTitles()).toContain(`Sponsorship renewal for Renewal Biz Far ${n} is due ${long(plus(50))}`);
    expect(await titles(far.user)).toEqual([]);
    expect((await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/renewal-notices?businessId=${far.business.id}`, headers: far.user.auth })).json().notices).toEqual([]);
    await put({ enabled: false, firstDays: 60, secondDays: 0, notifySponsor: true });
    await active(other, 15, 'other');
    await t.db.system(x => sponsorRenewalNotices(x));
    expect(await titles(other.user)).toEqual([]);
    expect((await officeTitles()).filter(x => x.includes('Other'))).toEqual([]);
    expect((await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/renewal-notices?businessId=${other.business.id}`, headers: other.user.auth })).json().notices).toEqual([]);
    // Turned back on, the same sponsorship gets its notice.
    await put({ enabled: true, firstDays: 60, secondDays: 0, notifySponsor: true });
    await t.db.system(x => sponsorRenewalNotices(x));
    expect(await titles(other.user)).toEqual([`Your sponsorship Renewal other ${n} ends on ${long(plus(15))}. Contact the office to renew.`]);
    expect((await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/renewal-notices?businessId=${other.business.id}`, headers: other.user.auth })).json().notices[0].daysLeft).toBe(15);
  });
});
