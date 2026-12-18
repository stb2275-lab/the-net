// RR-152 (S25-0635): each member's own grant deadline rule (on by default, 7 days before) sends one in-app notice for each grant project
// of their business not yet submitted and with no decision, once the close date (Central) is within that many days. Delivery follows
// the existing grant.deadline notification settings. Business owner, managers and the project owner get it; sales reps, assistants and
// other businesses do not. A changed close date gets a fresh notice.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';
import { grantDeadlineNotices } from '../src/lib/grant-deadlines.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let other: M; let mgr: User; let rep: User; let assoc: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const at = (days: number, hourUtc = 18) => { const d = new Date(Date.now() + days * 864e5); d.setUTCHours(hourUtc, 0, 0, 0); return d.toISOString(); };
const mine = async (u: User) => (await sys(`select title, link from notifications where user_id = $1 and event_key = 'grant.deadline' and title like '%${n}%' order by title`, [u.id])).rows;
const project = async (biz: string, owner: string, name: string, closeAt: string, extra = '') => (await sys(`insert into grant_projects(association_id, business_id, owner_user_id, name, funder, close_at${extra ? ', ' + extra.split('=')[0] : ''})
    values ($1,$2,$3,$4,'Texas Workforce Commission',$5${extra ? ', ' + extra.split('=')[1] : ''}) returning id`, [assoc, biz, owner, `${name} ${n}`, closeAt])).rows[0].id as string;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Grant Alert Alpha ${n}`); other = await makeActiveMember(t, admin, `Grant Alert Other ${n}`);
  mgr = await register(t, 'Grant Manager'); rep = await register(t, 'Grant Sales Rep');
  await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'manager','active'), ($1,$3,'sales_rep','active')`, [a.business.id, mgr.id, rep.id]);
  assoc = (await sys('select association_id x from businesses where id = $1', [a.business.id])).rows[0].x;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Grant deadline notices', () => {
  it('each member reads and sets their own rule; on and 7 days by default; 0 to 60 days', async () => {
    expect((await go(a.user, 'GET', '/notifications/grant-deadlines')).json()).toEqual({ enabled: true, daysBefore: 7 });
    expect((await go(a.user, 'PUT', '/notifications/grant-deadlines', { enabled: true, daysBefore: 61 })).statusCode).toBe(400);
    expect((await go(mgr, 'PUT', '/notifications/grant-deadlines', { enabled: true, daysBefore: 20 })).json()).toEqual({ enabled: true, daysBefore: 20 });
    expect((await go(mgr, 'GET', '/notifications/grant-deadlines')).json()).toEqual({ enabled: true, daysBefore: 20 });
    expect((await go(a.user, 'GET', '/notifications/grant-deadlines')).json().daysBefore).toBe(7);
    expect((await sys('select count(*)::int n from grant_deadline_alerts where user_id = $1', [a.user.id])).rows[0].n).toBe(0);
  });

  it("notifies inside each person's window, once; leaves out submitted or decided projects, sales reps and other businesses; a new close date notifies again", async () => {
    const soon = await project(a.business.id, a.user.id, 'Skills grant', at(3));
    await project(a.business.id, a.user.id, 'Equipment grant', at(15));
    const far = await project(a.business.id, a.user.id, 'Export grant', at(40));
    await project(a.business.id, a.user.id, 'Submitted grant', at(2), 'submitted_at=now()');
    await project(a.business.id, a.user.id, 'Decided grant', at(2), "decision='declined'");
    await project(a.business.id, a.user.id, 'Closed grant', at(-1));
    // The sales rep owns a project of their own: as project owner they get it.
    await project(a.business.id, rep.id, 'Rep owned grant', at(1));
    await t.db.system(x => grantDeadlineNotices(x));
    const owner = await mine(a.user);
    expect(owner.map(x => x.title.split(' on ')[0])).toEqual([`Grant deadline for Rep owned grant ${n}`, `Grant deadline for Skills grant ${n}`]);
    expect(owner.find(x => x.title.startsWith('Grant deadline for Skills'))!.link).toBe(`/portal/grants?id=${soon}`);
    expect(owner[1].title).toMatch(/ on .+ Central$/);
    expect((await mine(mgr)).map(x => x.title.split(' on ')[0])).toEqual([`Grant deadline for Equipment grant ${n}`, `Grant deadline for Rep owned grant ${n}`, `Grant deadline for Skills grant ${n}`]);
    expect((await mine(rep)).map(x => x.title.split(' on ')[0])).toEqual([`Grant deadline for Rep owned grant ${n}`]);
    expect(await mine(other.user)).toEqual([]);
    await t.db.system(x => grantDeadlineNotices(x));
    expect(await mine(a.user)).toHaveLength(2);
    await sys('update grant_projects set close_at = $2 where id = $1', [far, at(2)]);
    await t.db.system(x => grantDeadlineNotices(x));
    expect((await mine(a.user)).map(x => x.title.split(' on ')[0])).toEqual([`Grant deadline for Export grant ${n}`, `Grant deadline for Rep owned grant ${n}`, `Grant deadline for Skills grant ${n}`]);
  });

  it('a member who turns the rule off gets nothing', async () => {
    expect((await go(other.user, 'PUT', '/notifications/grant-deadlines', { enabled: false, daysBefore: 7 })).statusCode).toBe(200);
    await project(other.business.id, other.user.id, 'Signage grant', at(1));
    await t.db.system(x => grantDeadlineNotices(x));
    expect(await mine(other.user)).toEqual([]);
    expect((await go(other.user, 'PUT', '/notifications/grant-deadlines', { enabled: true, daysBefore: 7 })).statusCode).toBe(200);
    await t.db.system(x => grantDeadlineNotices(x));
    expect((await mine(other.user)).length).toBe(1);
  });
});
