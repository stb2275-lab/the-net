// RR-217 (V30 0040, 0052): the business owner approves the exact headline and story of its Spotlight of the Month before THE NET may schedule it.
// Any change makes a new revision and clears the approval; taking approval back stops a scheduled spotlight from running.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let other: M; let mgr: User; let iv = ''; let f = '';
const n = Math.random().toString(36).slice(2, 7);
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const monthAhead = (k: number) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 7); };
const story = 'A family business that has served Dallas homes and offices for three decades.';
const mine = async (u: User) => (await inj(u, 'GET', `/features/mine?businessId=${a.business.id}`)).json();
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Spot Word ${n}`); other = await makeActiveMember(t, admin, `Spot Word Other ${n}`);
  mgr = await register(t, 'Spot Word Manager');
  await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'manager','active')`, [a.business.id, mgr.id]);
  iv = (await inj(a.user, 'POST', '/interviews', { businessId: a.business.id, preferredMonth: monthAhead(19), topics: 'Our story in Dallas' })).json().id;
  await inj(admin, 'POST', `/interviews/${iv}`, { action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' });
  await inj(admin, 'POST', `/interviews/${iv}`, { action: 'recorded' });
  const r = await inj(admin, 'POST', '/features', { month: monthAhead(19), businessId: a.business.id, interviewId: iv, headline: `Spot Word ${n} keeps Dallas building`, story, allowMultiple: true });
  expect(r.statusCode, r.body).toBe(201); f = r.json().id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Spotlight wording approval', () => {
  it('only the owner approves, only the current revision, and only after the interview consent', async () => {
    const m = await mine(a.user);
    const x = m.features.find((y: any) => y.id === f);
    expect(m.canApprove).toBe(true);
    expect(x).toMatchObject({ revision: 1, wordingApproved: false, headline: `Spot Word ${n} keeps Dallas building`, story });
    expect((await mine(mgr)).canApprove).toBe(false);
    expect((await inj(other.user, 'GET', `/features/mine?businessId=${a.business.id}`)).statusCode).toBe(403);
    expect((await inj(mgr, 'POST', `/features/${f}/wording`, { revision: 1, approve: true })).statusCode).toBe(404);
    expect((await inj(a.user, 'POST', `/features/${f}/wording`, { revision: 1, approve: true })).json().error).toBe('consent_required');
    await inj(a.user, 'POST', `/interviews/${iv}`, { action: 'consent' });
    expect((await inj(a.user, 'POST', `/features/${f}/wording`, { revision: 2, approve: true })).json().error).toBe('stale_revision');
    expect((await inj(admin, 'POST', `/features/${f}/status`, { action: 'approve' })).json().error).toBe('wording_approval_required');
    expect((await inj(a.user, 'POST', `/features/${f}/wording`, { revision: 1, approve: true })).json()).toEqual({ ok: true, result: 'ok' });
    expect((await mine(a.user)).features.find((y: any) => y.id === f).wordingApproved).toBe(true);
    expect((await inj(admin, 'POST', `/features/${f}/status`, { action: 'approve' })).statusCode).toBe(200);
    expect((await sys('select status from spotlight_features where id = $1', [f])).rows[0].status).toBe('scheduled');
  });

  it('an edit makes a new revision that needs approval again, and taking approval back stops it from running', async () => {
    const e = await inj(admin, 'PATCH', `/features/${f}`, { month: monthAhead(19), businessId: a.business.id, interviewId: iv, headline: `Spot Word ${n} keeps Dallas building, again`, story, allowMultiple: true });
    expect(e.statusCode, e.body).toBe(200);
    let x = (await mine(a.user)).features.find((y: any) => y.id === f);
    expect(x).toMatchObject({ revision: 2, wordingApproved: false, status: 'pending_approval' });
    expect((await inj(admin, 'POST', `/features/${f}/status`, { action: 'approve' })).json().error).toBe('wording_approval_required');
    expect((await inj(a.user, 'POST', `/features/${f}/wording`, { revision: 2, approve: true })).statusCode).toBe(200);
    expect((await inj(admin, 'POST', `/features/${f}/status`, { action: 'approve' })).statusCode).toBe(200);
    expect((await inj(a.user, 'POST', `/features/${f}/wording`, { revision: 2, approve: false })).json()).toEqual({ ok: true, result: 'ok' });
    x = (await mine(a.user)).features.find((y: any) => y.id === f);
    expect(x).toMatchObject({ wordingApproved: false, status: 'pending_approval' });
    const log = (await sys(`select action from audit_log where target_id = $1 and action like 'spotlight.wording.%' order by id`, [f])).rows.map(r => r.action);
    expect(log).toEqual(['spotlight.wording.approve', 'spotlight.wording.approve', 'spotlight.wording.withdraw']);
  });

  it('sending it for approval asks the owner to approve the wording', async () => {
    expect((await inj(admin, 'POST', `/features/${f}/status`, { action: 'return' })).statusCode).toBe(200);
    expect((await inj(admin, 'POST', `/features/${f}/status`, { action: 'submit' })).statusCode).toBe(200);
    const notes = (await sys(`select title, link from notifications where user_id = $1 and title like 'Approve the wording%'`, [a.user.id])).rows;
    expect(notes).toHaveLength(1);
    expect(notes[0]).toEqual({ title: expect.stringMatching(/^Approve the wording of your Spotlight for \w+ \d{4}$/), link: '/portal/interviews' });
  });
});
