// RR-194: fixes from the click test of 19 December 2026 (the-net-click-test/pass-1-findings.md) that touch the API.
// W-12: visitors are told how many members-only events are coming up (a count, never the events). W-10: the public Academy lists
// members-only courses by title without their lessons. W-08: an event with its end before its start is refused with a sentence.
// W-11: member checkout triggers are marked not offered (Steven, 19 December 2026 02:24 UTC).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { TRIGGERS } from '../src/lib/workflows/catalog.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u ? u.auth : { 'x-thenet-association': 'the-net' }, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeActiveMember(t, admin, `Click Host ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Click test fixes', () => {
  it('a visitor gets the number of upcoming members-only events, and the number follows publishing', async () => {
    const before = (await go(null, 'GET', '/v1/events/members-only-count')).json().count as number;
    const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'workshop', title: `Members Night ${n}`, description: 'For members',
      startsAt: inDays(5), endsAt: inDays(5, 20), timeZone: 'America/Chicago', address: '1 Main St, Dallas, TX', visibility: 'members' });
    expect(r.statusCode, r.body).toBe(201);
    expect((await go(null, 'GET', '/v1/events/members-only-count')).json().count).toBe(before);
    expect((await go(host.user, 'POST', `/v1/events/${r.json().id}/publish`)).statusCode).toBeLessThan(300);
    const after = await go(null, 'GET', '/v1/events/members-only-count');
    expect(after.json()).toEqual({ count: before + 1 });
    // The visitor still cannot read the event itself.
    const list = (await go(null, 'GET', '/v1/events?limit=500')).json().events as { id: string }[];
    expect(list.some(e => e.id === r.json().id)).toBe(false);
  });

  it('refuses an end before the start with a sentence, not only a code', async () => {
    const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'workshop', title: `Backwards ${n}`, description: 'Wrong times',
      startsAt: inDays(6, 20), endsAt: inDays(6, 18), timeZone: 'America/Chicago', visibility: 'members' });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toMatchObject({ error: 'end_before_start', message: 'The end must be after the start.' });
  });

  it('the public Academy catalog lists a members-only course by title and teacher, while its lessons stay closed', async () => {
    const assoc = (await sys("select id from associations where slug = 'the-net'")).rows[0].id;
    const c = (await sys(`insert into courses (association_id, title, summary, category, instructor_user_id, access, status, presented_by)
      values ($3, $1, 'Members-only course for the catalog check', 'funding', $2, 'member', 'published', 'network') returning id`, [`Loan Ready ${n}`, admin.id, assoc])).rows[0].id;
    const m = (await sys(`insert into course_modules (course_id, title) values ($1, 'Module one') returning id`, [c])).rows[0].id;
    await sys(`insert into course_lessons (module_id, title, kind, body) values ($1, 'Lesson one', 'text', 'Members only text')`, [m]);
    const cat = (await go(null, 'GET', '/v1/classroom/catalog')).json().courses as any[];
    const row = cat.find(x => x.id === c);
    expect(row).toMatchObject({ title: `Loan Ready ${n}`, access: 'member', lessons: 1, teacher: { line: 'Presented by THE NET' } });
    expect(JSON.stringify(row)).not.toContain('Members only text');
    // The member-gated list still hides it from a visitor.
    const open = (await go(null, 'GET', '/v1/classroom/courses')).json().courses as any[];
    expect(open.some(x => x.id === c)).toBe(false);
    await sys('delete from courses where id = $1', [c]);
  });

  it('member checkout triggers are marked not offered', () => {
    for (const k of ['payment.order_form', 'payment.order']) {
      const e = TRIGGERS.find(x => x.key === k);
      expect(e?.status).toBe('not_offered');
      expect(e?.note).not.toMatch(/waits on storefront checkout/i);
    }
  });
});
