// RR-133 (S25-0634; matching the member app's Bid deadlines alert rule): each member's own rule (on by default, 3 days before) sends one
// in-app notice for a government bid their business is Watching or Preparing, once the due date (Central) is within that many days. Delivery follows the existing bid.deadline notification settings.
// Submitted or passed bids, sales assistants and other businesses get nothing. A changed due date gets a fresh notice.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';
import { bidDeadlineNotices } from '../src/lib/bid-deadlines.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let other: M; let mgr: User; let asst: User;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const at = (days: number, hourUtc = 18) => { const d = new Date(Date.now() + days * 864e5); d.setUTCHours(hourUtc, 0, 0, 0); return d.toISOString(); };
const mine = async (u: User) => (await sys(`select title from notifications where user_id = $1 and event_key = 'bid.deadline' and title like '%${n}%' order by title`, [u.id])).rows.map(r => r.title);
const bid = async (title: string, dueAt: string) => (await go(a.user, 'POST', '/ecosystem/bids', { businessId: a.business.id, title: `${title} ${n}`, agency: 'City of Plano', dueAt })).json().id as string;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Bid Alert Alpha ${n}`); other = await makeActiveMember(t, admin, `Bid Alert Other ${n}`);
  mgr = await register(t, 'Bid Manager'); asst = await register(t, 'Bid Assistant');
  await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'manager','active'), ($1,$3,'assistant','active')`, [a.business.id, mgr.id, asst.id]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Bid deadline notices', () => {
  it('each member reads and sets their own rule; on and 3 days by default; 0 to 60 days', async () => {
    expect((await go(a.user, 'GET', '/notifications/bid-deadlines')).json()).toEqual({ enabled: true, daysBefore: 3 });
    expect((await go(a.user, 'PUT', '/notifications/bid-deadlines', { enabled: true, daysBefore: 61 })).statusCode).toBe(400);
    expect((await go(mgr, 'PUT', '/notifications/bid-deadlines', { enabled: true, daysBefore: 10 })).json()).toEqual({ enabled: true, daysBefore: 10 });
    expect((await go(mgr, 'GET', '/notifications/bid-deadlines')).json()).toEqual({ enabled: true, daysBefore: 10 });
    expect((await go(a.user, 'GET', '/notifications/bid-deadlines')).json().daysBefore).toBe(3);
  });

  it("notifies inside each person's window, once; leaves out submitted bids, assistants and other businesses; a new due date notifies again", async () => {
    const soon = await bid('Roof repair', at(2)); const later = await bid('Paving', at(8)); const far = await bid('Bridge', at(20));
    const done = await bid('Fence', at(1));
    expect((await go(a.user, 'POST', `/ecosystem/bids/${done}`, { status: 'submitted' })).statusCode).toBe(200);
    await t.db.system(x => bidDeadlineNotices(x));
    const ownerSees = await mine(a.user);
    expect(ownerSees).toHaveLength(1);
    expect(ownerSees[0]).toMatch(new RegExp(`^Bid deadline for Roof repair ${n} on .+ Central$`));
    expect((await mine(mgr)).map(x => x.split(' on ')[0])).toEqual([`Bid deadline for Paving ${n}`, `Bid deadline for Roof repair ${n}`]);
    expect(await mine(asst)).toEqual([]);
    expect(await mine(other.user)).toEqual([]);
    await t.db.system(x => bidDeadlineNotices(x));
    expect(await mine(a.user)).toHaveLength(1);
    expect((await go(a.user, 'POST', `/ecosystem/bids/${far}`, { dueAt: at(1) })).statusCode).toBe(200);
    await t.db.system(x => bidDeadlineNotices(x));
    expect((await mine(a.user)).map(x => x.split(' on ')[0])).toEqual([`Bid deadline for Bridge ${n}`, `Bid deadline for Roof repair ${n}`]);
    expect(later).toBeTruthy(); expect(soon).toBeTruthy();
  });

  it('a member who turns the rule off gets nothing', async () => {
    expect((await go(other.user, 'PUT', '/notifications/bid-deadlines', { enabled: false, daysBefore: 3 })).statusCode).toBe(200);
    await go(other.user, 'POST', '/ecosystem/bids', { businessId: other.business.id, title: `Signage ${n}`, agency: 'Collin County', dueAt: at(1) });
    await t.db.system(x => bidDeadlineNotices(x));
    expect(await mine(other.user)).toEqual([]);
    expect((await go(other.user, 'PUT', '/notifications/bid-deadlines', { enabled: true, daysBefore: 3 })).statusCode).toBe(200);
    await t.db.system(x => bidDeadlineNotices(x));
    expect((await mine(other.user)).length).toBe(1);
  });
});
