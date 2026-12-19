// RR-177 (found in the RR-176 web run, 19 December 2026): the events list kept the first rows by start time, canceled or not, so a run of
// canceled events in a month pushed published events off the portal calendar once more than 500 fell in the window. Live events now come
// first and canceled ones fill what is left; rows still come back in start order and canceled events still show when there is room.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let host: Awaited<ReturnType<typeof makeActiveMember>>;
const n = Math.random().toString(36).slice(2, 8);
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
// A window far ahead that no other test uses: 900 days out plus a random hour offset.
const base = Date.now() + 900 * 864e5 + Math.floor(Math.random() * 400) * 36e5;
const at = (h: number) => new Date(base + h * 36e5).toISOString();
const ids: Record<string, string> = {};
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); host = await makeActiveMember(t, admin, `Cal Host ${n}`);
  const assoc = (await sys('select association_id x from businesses where id = $1', [host.business.id])).rows[0].x;
  const mk = async (k: string, h: number, status: string) => {
    ids[k] = (await sys(`insert into events(association_id, organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, visibility, status)
      values ($1,$2,$3,'networking',$4,$5,$6,'America/Chicago','public',$7) returning id`, [assoc, host.business.id, host.user.id, `Cal ${k} ${n}`, at(h), at(h + 1), status])).rows[0].id;
  };
  await mk('c1', 0, 'canceled'); await mk('c2', 1, 'canceled'); await mk('c3', 2, 'canceled'); await mk('live', 3, 'published'); await mk('live2', 4, 'published');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });
const list = async (limit: number) => {
  const r = await t.app.inject({ method: 'GET', url: `/v1/events?businessId=${host.business.id}&from=${encodeURIComponent(at(-1))}&to=${encodeURIComponent(at(10))}&limit=${limit}`, headers: host.user.auth });
  expect(r.statusCode, r.body).toBe(200); return r.json().events.map((e: any) => e.id);
};

describe('Events list keeps live events when the window is full', () => {
  it('a limit smaller than the window returns the published events before canceled ones, in start order', async () => {
    expect(await list(2)).toEqual([ids.live, ids.live2]);
    expect(await list(3)).toEqual([ids.c1, ids.live, ids.live2]);
  });
  it('with room for all, canceled events still show in start order', async () => {
    expect(await list(10)).toEqual([ids.c1, ids.c2, ids.c3, ids.live, ids.live2]);
  });
});
