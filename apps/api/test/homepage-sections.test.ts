// RR-102 (PROMPT 23 S25-0802, PROMPT 18 S25-0604): administrators show, hide, order and rename homepage sections without changing code.
// Visitors read the result; members cannot change it; every save is audited.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>;
const KEYS = ['tally', 'spotlight', 'members', 'find', 'products', 'posts', 'stories', 'communities', 'events', 'how', 'features', 'join'];
const anon = () => t.app.inject({ method: 'GET', url: '/v1/site/homepage', headers: { 'x-thenet-association': 'the-net' } });
const put = (u: User, payload: object) => t.app.inject({ method: 'PUT', url: '/v1/site/homepage', headers: u.auth, payload });
const body = (over: Record<string, unknown> = {}) => ({ ...Object.fromEntries(KEYS.flatMap((k, i) => [[`show_${k}`, true], [`pos_${k}`, i + 1]])), ...over });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
let saved: any[] = [];
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, `Homepage Member ${Math.random().toString(36).slice(2, 8)}`);
  saved = (await sys('select * from homepage_sections')).rows;
  await sys('delete from homepage_sections');
});
afterAll(async () => {
  await sys('delete from homepage_sections');
  for (const r of saved) await sys('insert into homepage_sections(association_id, key, visible, position, heading, updated_by, updated_at) values ($1,$2,$3,$4,$5,$6,$7)',
    [r.association_id, r.key, r.visible, r.position, r.heading, r.updated_by, r.updated_at]);
  await t.app.close(); await t.db.close();
});

describe('Homepage sections', () => {
  it('visitors get every section in the standard order with standard headings until an administrator changes them', async () => {
    const r = await anon(); expect(r.statusCode).toBe(200);
    expect(r.json().sections.map((s: any) => s.key)).toEqual(KEYS);
    expect(r.json().sections.every((s: any) => s.visible && s.heading === s.defaultHeading)).toBe(true);
    expect(r.json().sections.find((s: any) => s.key === 'events').heading).toBe('On the calendar');
  });

  it('an administrator hides, reorders and renames sections; a blank heading keeps the standard one; the save is audited', async () => {
    const r = await put(admin, body({ show_how: false, pos_events: 2, pos_spotlight: 3, head_events: 'Coming up at THE NET', head_members: '' }));
    expect(r.statusCode, r.body).toBe(200);
    const v = (await anon()).json().sections;
    expect(v.map((s: any) => s.key).slice(0, 4)).toEqual(['tally', 'events', 'spotlight', 'members']);
    expect(v.find((s: any) => s.key === 'how').visible).toBe(false);
    expect(v.find((s: any) => s.key === 'events').heading).toBe('Coming up at THE NET');
    expect(v.find((s: any) => s.key === 'members').heading).toBe('Our members');
    const a = (await sys(`select detail from audit_log where action = 'homepage.sections_update' and actor_user_id = $1 order by at desc, id desc limit 1`, [admin.id])).rows[0];
    expect(a.detail.sections.find((s: any) => s.key === 'how')).toEqual({ key: 'how', visible: false, position: 10, heading: 'Membership, by design' });
  });

  it('members cannot change the homepage, and every section must be given', async () => {
    expect((await put(m.user, body())).statusCode).toBe(403);
    const { show_join, ...missing } = body() as any;
    expect((await put(admin, missing)).statusCode).toBe(400);
    expect((await put(admin, body({ pos_join: 0 }))).statusCode).toBe(400);
  });
});
