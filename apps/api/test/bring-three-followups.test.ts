// R-06 Bring Three follow-ups (MBP 37): a follow-up task after three days and a final task after seven, editable; stop on reply, opt-out, decline,
// expiry, enrollment or manual pause; open follow-ups cancelled when that happens; opted-out contacts stay suppressed; never twice after a restart.
// Acceptance: a reply recorded just before a reminder would run stops the reminder and a CRM task appears.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { bringThreeFollowups } from '../src/routes/v1/referrals.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let s: M; let other: M;
const call = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: `/v1/referrals/bring-three/${s.business.id}` + url, headers: u.auth, payload: payload as any });
const tick = () => t.db.system(x => bringThreeFollowups(x));
const tasks = async (invite: string) => (await t.db.system(x => x.query(`select dedupe_key k, status from crm_tasks where dedupe_key like $1 order by dedupe_key`, [`b3:${invite}:%`]))).rows;
const sentDaysAgo = (invite: string, d: number) => t.db.system(x => x.query(`update bring_three_invites set sent_at = now() - make_interval(days => $2) where id = $1`, [invite, d]));
async function invite(name: string, extra: Record<string, unknown> = {}) {
  const id = (await call(s.user, 'POST', '', { businessName: name, contactName: 'Pat', ...extra })).json().invite.id;
  expect((await call(s.user, 'POST', `/${id}/status`, { status: 'invited' })).statusCode).toBe(200);
  return id as string;
}

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  s = await makeActiveMember(t, admin, 'Sponsor Follow Co');
  other = await makeActiveMember(t, admin, 'Other Sponsor Co');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Bring Three follow-ups', () => {
  it('makes the first task after three days and the final after seven, once each, even when run again', async () => {
    const i = await invite('Oak Electric');
    await sentDaysAgo(i, 2); await tick();
    expect(await tasks(i)).toEqual([]);
    await sentDaysAgo(i, 3); await tick(); await tick();
    expect(await tasks(i)).toEqual([{ k: `b3:${i}:first`, status: 'open' }]);
    await sentDaysAgo(i, 7); await tick(); await tick();
    expect(await tasks(i)).toEqual([{ k: `b3:${i}:final`, status: 'open' }, { k: `b3:${i}:first`, status: 'open' }]);
  });

  it('timing is editable by owners and managers', async () => {
    expect((await call(other.user, 'PUT', '/settings', { firstDays: 2, finalDays: 5 })).statusCode).toBe(403);
    expect((await call(s.user, 'PUT', '/settings', { firstDays: 5, finalDays: 4 })).statusCode).toBe(400);
    expect((await call(s.user, 'PUT', '/settings', { firstDays: 2, finalDays: 5 })).statusCode).toBe(200);
    const i = await invite('Elm Roofing');
    await sentDaysAgo(i, 2); await tick();
    expect((await tasks(i)).map(x => x.k)).toEqual([`b3:${i}:first`]);
    expect((await call(s.user, 'GET', '/settings')).json()).toMatchObject({ firstDays: 2, finalDays: 5 });
    await call(s.user, 'PUT', '/settings', { firstDays: 3, finalDays: 7 });
  });

  it('a reply just before the reminder stops it, cancels open follow-ups and adds a task to answer the reply', async () => {
    const i = await invite('Pine Landscaping');
    await sentDaysAgo(i, 3);
    expect((await call(s.user, 'POST', `/${i}/followup`, { action: 'replied' })).statusCode).toBe(200);
    await tick();
    expect(await tasks(i)).toEqual([{ k: `b3:${i}:reply`, status: 'open' }]);
    const j = await invite('Birch Cleaning');
    await sentDaysAgo(j, 3); await tick();
    expect((await call(s.user, 'POST', `/${j}/followup`, { action: 'replied' })).statusCode).toBe(200);
    await sentDaysAgo(j, 8); await tick();
    expect(await tasks(j)).toEqual([{ k: `b3:${j}:first`, status: 'canceled' }, { k: `b3:${j}:reply`, status: 'open' }]);
    expect((await call(s.user, 'POST', `/${j}/followup`, { action: 'replied' })).statusCode).toBe(409);
  });

  it('pause stops follow-ups and resume restarts them; decline cancels', async () => {
    const i = await invite('Maple Signs');
    await sentDaysAgo(i, 3); await tick();
    expect((await call(s.user, 'POST', `/${i}/followup`, { action: 'pause' })).statusCode).toBe(200);
    expect(await tasks(i)).toEqual([{ k: `b3:${i}:first`, status: 'canceled' }]);
    await sentDaysAgo(i, 7); await tick();
    expect((await tasks(i)).length).toBe(1);
    expect((await call(s.user, 'POST', `/${i}/followup`, { action: 'resume' })).statusCode).toBe(200);
    await tick();
    expect((await tasks(i)).map(x => x.k)).toEqual([`b3:${i}:final`, `b3:${i}:first`]);
    expect((await call(s.user, 'POST', `/${i}/status`, { status: 'declined' })).statusCode).toBe(200);
    expect((await tasks(i)).every(x => x.status === 'canceled')).toBe(true);
  });

  it('expiry and enrollment stop follow-ups on the next run', async () => {
    const e = await invite('Cypress Glass'); const n = await invite('Willow Catering');
    await sentDaysAgo(e, 3); await sentDaysAgo(n, 3); await tick();
    await t.db.system(x => x.query(`update bring_three_invites set token_expires_at = now() - interval '1 minute' where id = $1`, [e]));
    await t.db.system(x => x.query(`update bring_three_invites set status = 'applied' where id = $1`, [n]));
    await sentDaysAgo(e, 7); await sentDaysAgo(n, 7); await tick();
    expect(await tasks(e)).toEqual([{ k: `b3:${e}:first`, status: 'canceled' }]);
    expect(await tasks(n)).toEqual([{ k: `b3:${n}:first`, status: 'canceled' }]);
  });

  it('an opt-out stops follow-ups and keeps the contact suppressed for every member', async () => {
    const i = await invite('Ash Plumbing', { contactEmail: 'owner@ashplumbing.example', contactPhone: '(214) 555-0199' });
    await sentDaysAgo(i, 3); await tick();
    expect((await call(s.user, 'POST', `/${i}/followup`, { action: 'opted_out' })).statusCode).toBe(200);
    expect(await tasks(i)).toEqual([{ k: `b3:${i}:first`, status: 'canceled' }]);
    expect((await call(s.user, 'POST', `/${i}/followup`, { action: 'resume' })).statusCode).toBe(409);
    const again = (body: any) => t.app.inject({ method: 'POST', url: `/v1/referrals/bring-three/${other.business.id}`, headers: other.user.auth, payload: body });
    expect((await again({ businessName: 'Ash Plumbing LLC', contactEmail: 'OWNER@ashplumbing.example' })).statusCode).toBe(409);
    expect((await again({ businessName: 'Ash Plumbing LLC', contactPhone: '214.555.0199' })).statusCode).toBe(409);
    expect((await again({ businessName: 'Cedar Tile', contactEmail: 'hello@cedartile.example' })).statusCode).toBe(201);
    const assoc = (await t.db.system(x => x.query('select association_id a from bring_three_suppressions limit 1'))).rows[0].a;
    expect((await t.db.tx({ userId: other.user.id, mfa: false, associationId: assoc }, x => x.query('select count(*)::int n from bring_three_suppressions'))).rows[0].n).toBe(0);
  });

  it('other businesses cannot act on the sponsor invitations', async () => {
    const i = await invite('Hickory Paint');
    expect((await call(other.user, 'POST', `/${i}/followup`, { action: 'pause' })).statusCode).toBe(403);
  });
});
