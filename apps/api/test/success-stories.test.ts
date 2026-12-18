// RR-122 (PROMPT 23 S25-0778): the feed filter stories lists published success story posts; the homepage section Business success stories
// is listed after Recent posts and is shown, hidden and renamed like the other sections.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>;
const n = Math.random().toString(36).slice(2, 8);
const sys = (q: string, p: unknown[] = []) => t.db.system(s => s.query(q, p));
const feed = (u: User | null, q: string) => t.app.inject({ method: 'GET', url: `/v1/social/feed?${q}`, headers: u ? u.auth : { 'x-thenet-association': 'the-net' } });
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, `Story Wins ${n}`); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('success stories', () => {
  it('lists only published success story posts, public ones for guests', async () => {
    const post = async (kind: string, visibility: string, action = 'publish') => {
      const r = await t.app.inject({ method: 'POST', url: '/v1/social/posts', headers: a.user.auth, payload: { kind, body: `${kind} ${visibility} ${action} ${n}`, visibility, businessId: a.business.id, action } });
      expect(r.statusCode).toBe(201); return r.json().id as string;
    };
    const pub = await post('success_story', 'public'); const mem = await post('success_story', 'members');
    const other = await post('text', 'public'); const draft = await post('success_story', 'public', 'draft');
    const ids = (r: any) => r.json().posts.map((p: any) => p.id);
    const guest = ids(await feed(null, `filter=stories&q=${n}&limit=50`));
    expect(guest).toEqual([pub]);
    const member = ids(await feed(a.user, `filter=stories&q=${n}&limit=50`));
    expect(member.sort()).toEqual([pub, mem].sort());
    expect(member).not.toContain(other); expect(member).not.toContain(draft);
    expect((await feed(null, 'filter=nothing')).statusCode).toBe(400);
  });

  it('adds Business success stories to the homepage sections after Recent posts', async () => {
    const saved = (await sys(`select key from homepage_sections where key = 'stories'`)).rows;
    const s = (await t.app.inject({ method: 'GET', url: '/v1/site/homepage', headers: { 'x-thenet-association': 'the-net' } })).json().sections;
    const keys = s.map((x: any) => x.key);
    if (!saved.length) expect(keys.indexOf('stories')).toBe(keys.indexOf('posts') + 1);
    expect(s.find((x: any) => x.key === 'stories')).toMatchObject({ label: 'Business success stories', defaultHeading: 'Business success stories' });
    await expect(sys(`insert into homepage_sections (association_id, key, position) select id, 'nonsense', 3 from associations limit 1`)).rejects.toThrow(/homepage_sections_key_check/);
  });
});
