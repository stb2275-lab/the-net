// RR-154 (S25-0067): the selected member business is told before publication. Approving (scheduling) a Spotlight of the Month sends its
// owner and managers one spotlight.selected notice with the month, publication date and time (Central) and headline; approving again with
// the same time sends nothing new; withdrawing a scheduled spotlight tells them it will not run. Other businesses hear nothing.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let other: M; let mgr: User; let iv = ''; let f = '';
const n = Math.random().toString(36).slice(2, 7);
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u.auth, payload: payload as any });
const wording = async (u: User, id: string) => { const rev = (await t.db.system(s => s.query('select editorial_revision r from spotlight_features where id = $1', [id]))).rows[0].r; const r = await inj(u, 'POST', `/features/${id}/wording`, { revision: rev, approve: true }); expect(r.statusCode, r.body).toBe(200); };
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const monthAhead = (k: number) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 7); };
const notes = async (u: User, ev: string) => (await sys(`select title, body, link from notifications where user_id = $1 and event_key = $2 order by created_at`, [u.id, ev])).rows;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Spot Sel ${n}`); other = await makeActiveMember(t, admin, `Spot Other ${n}`);
  mgr = await register(t, 'Spot Manager');
  await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'manager','active')`, [a.business.id, mgr.id]);
  iv = (await inj(a.user, 'POST', '/interviews', { businessId: a.business.id, preferredMonth: monthAhead(17), topics: 'Our story in Dallas' })).json().id;
  await inj(admin, 'POST', `/interviews/${iv}`, { action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' });
  await inj(admin, 'POST', `/interviews/${iv}`, { action: 'recorded' });
  await inj(a.user, 'POST', `/interviews/${iv}`, { action: 'consent' });
  const r = await inj(admin, 'POST', '/features', { month: monthAhead(17), businessId: a.business.id, interviewId: iv, headline: `Spot Sel ${n} keeps Dallas building`,
    story: 'A family business that has served Dallas homes and offices for three decades.', submit: false, allowMultiple: true });
  expect(r.statusCode, r.body).toBe(201); f = r.json().id;
  await wording(a.user, f);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Spotlight selected notice', () => {
  it('approving the spotlight tells the owner and managers before publication, once', async () => {
    expect(await notes(a.user, 'spotlight.selected')).toEqual([]);
    expect((await inj(admin, 'POST', `/features/${f}/status`, { action: 'approve' })).statusCode).toBe(200);
    const pub = (await sys('select publish_at from spotlight_features where id = $1', [f])).rows[0].publish_at as Date;
    const month = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(monthAhead(17) + '-15T12:00:00Z'));
    const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(pub) + ' Central';
    for (const u of [a.user, mgr]) expect(await notes(u, 'spotlight.selected')).toEqual([{ title: `Your business is Spotlight of the Month for ${month}`,
      body: `It publishes on ${when}. Headline: Spot Sel ${n} keeps Dallas building`, link: '/portal/interviews' }]);
    expect(await notes(other.user, 'spotlight.selected')).toEqual([]);
    expect(pub.getTime()).toBeGreaterThan(Date.now());
    // Returned and approved again at the same time: no second notice.
    expect((await inj(admin, 'POST', `/features/${f}/status`, { action: 'return' })).statusCode).toBe(200);
    expect((await inj(admin, 'POST', `/features/${f}/status`, { action: 'approve' })).statusCode).toBe(200);
    expect(await notes(a.user, 'spotlight.selected')).toHaveLength(1);
  });

  it('withdrawing a scheduled spotlight tells them it will not run', async () => {
    expect((await inj(admin, 'POST', `/features/${f}/status`, { action: 'withdraw' })).statusCode).toBe(200);
    const w = (await notes(a.user, 'spotlight.update')).filter(x => x.title.includes('will not run'));
    expect(w).toHaveLength(1);
    expect(w[0].title).toMatch(/^Your Spotlight of the Month for \w+ \d{4} will not run as scheduled$/);
    expect(await notes(other.user, 'spotlight.update')).toEqual([]);
  });
});
