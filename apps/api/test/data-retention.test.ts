// RR-231 (C21-0362, V30I-0728, EIE-0606): data retention by category. Every category keeps everything until the office sets a period;
// the dry-run plan counts what a setting would remove before anything is removed; a setting below the category's shortest period is
// refused; removing writes the audit log; automation messages and every financial or referral record are never touched.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let moderator: User; let a: M;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/admin' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const cat = (d: any, k: string) => d.categories.find((c: any) => c.category === k);
let oldNote = ''; let newNote = ''; let unreadOld = ''; let oldMsg = ''; let crmMsg = '';
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); moderator = await makeAdmin(t, 'content_moderator');
  a = await makeActiveMember(t, admin, `Retention ${n}`);
  const ins = async (read: boolean, days: number, key: string) => (await sys(`insert into notifications (user_id, event_key, title, dedupe_key, created_at, read_at)
    values ($1, 'test.retention', 'Old note', $2, now() - make_interval(days => $3), case when $4 then now() - make_interval(days => $3) end) returning id`, [a.user.id, `ret:${n}:${key}`, days, read])).rows[0].id;
  oldNote = await ins(true, 45, 'old'); newNote = await ins(true, 5, 'new'); unreadOld = await ins(false, 45, 'unread');
  const msg = async (tpl: string, key: string) => (await sys(`insert into outbound_messages (user_id, channel, to_address, template_key, body_text, dedupe_key, status, created_at)
    values ($1, 'email', 'ret@example.org', $2, 'x', $3, 'sent', now() - interval '60 days') returning id`, [a.user.id, tpl, `ret:${n}:${key}`])).rows[0].id;
  oldMsg = await msg('event_reminder', 'm1'); crmMsg = await msg('crm_workflow_email', 'm2');
});
afterAll(async () => {
  await sys(`update retention_policies set keep_days = null, reason = null, updated_by = null, updated_at = null`);
  await t.app.close(); await t.db.close();
});

describe('Data retention', () => {
  it('keeps everything by default and lists what is always kept', async () => {
    const r = await go(admin, 'GET', '/retention');
    expect(r.statusCode, r.body).toBe(200);
    const d = r.json();
    expect(d.categories.map((c: any) => [c.category, c.keepDays, c.minDays, c.wouldRemove])).toEqual([
      ['read_notifications', null, 30, 0], ['finished_messages', null, 30, 0], ['page_visits', null, 400, 0], ['ad_counts', null, 400, 0]]);
    expect(d.alwaysKept.join(' ')).toMatch(/Payments.*referral.*audit log.*Automation messages/s);
    expect((await go(admin, 'POST', '/retention/read_notifications/apply', { reason: 'Trying without a setting' })).json().error).toBe('no_retention_setting');
  });

  it('shows a dry run for a proposed period without removing anything', async () => {
    const d = (await go(admin, 'GET', '/retention?read_notifications=30&finished_messages=30')).json();
    expect(cat(d, 'read_notifications').wouldRemove).toBeGreaterThanOrEqual(1);
    expect(cat(d, 'finished_messages').wouldRemove).toBeGreaterThanOrEqual(1);
    expect((await sys('select count(*)::int c from notifications where id = $1', [oldNote])).rows[0].c).toBe(1);
  });

  it('refuses a period shorter than the category allows and people without security.manage', async () => {
    expect((await go(admin, 'PUT', '/retention/page_visits', { keepDays: 90, reason: 'Too short for the yearly reports' })).json().error).toBe('keep_days_too_short');
    expect((await go(moderator, 'PUT', '/retention/read_notifications', { keepDays: 30, reason: 'Moderator should not' })).statusCode).toBe(403);
    expect((await go(moderator, 'GET', '/retention')).statusCode).toBe(403);
    expect((await go(a.user, 'GET', '/retention')).statusCode).toBe(403);
  });

  it('removes only old read notifications and old non-automation messages, with an audit entry', async () => {
    expect((await go(admin, 'PUT', '/retention/read_notifications', { keepDays: 30, reason: 'Read notices older than a month are not needed' })).statusCode).toBe(200);
    expect((await go(admin, 'PUT', '/retention/finished_messages', { keepDays: 30, reason: 'Sent message copies older than a month' })).statusCode).toBe(200);
    const r1 = await go(admin, 'POST', '/retention/read_notifications/apply', { reason: 'First trim after setting the period' });
    expect(r1.statusCode, r1.body).toBe(200);
    expect(r1.json().removed).toBeGreaterThanOrEqual(1);
    const left = (await sys('select id from notifications where id = any($1::uuid[])', [[oldNote, newNote, unreadOld]])).rows.map(r => r.id).sort();
    expect(left).toEqual([newNote, unreadOld].sort());
    expect((await go(admin, 'POST', '/retention/finished_messages/apply', { reason: 'First trim of sent message copies' })).statusCode).toBe(200);
    expect((await sys('select id from outbound_messages where id = any($1::uuid[])', [[oldMsg, crmMsg]])).rows.map(r => r.id)).toEqual([crmMsg]);
    const log = (await sys(`select action, detail from audit_log where action like 'retention.%' and target_id in ('read_notifications', 'finished_messages') order by id desc limit 4`)).rows;
    expect(log.map(l => l.action).sort()).toEqual(['retention.apply', 'retention.apply', 'retention.set', 'retention.set']);
  });

  it('the scheduled job path trims a category that has a setting', async () => {
    const again = (await sys(`insert into notifications (user_id, event_key, title, dedupe_key, created_at, read_at)
      values ($1, 'test.retention', 'Old again', $2, now() - interval '50 days', now() - interval '50 days') returning id`, [a.user.id, `ret:${n}:again`])).rows[0].id;
    await sys(`select app.retention_apply(category) from retention_policies where keep_days is not null`);
    expect((await sys('select count(*)::int c from notifications where id = $1', [again])).rows[0].c).toBe(0);
  });
});
