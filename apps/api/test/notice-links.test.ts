// RR-69: every link the API puts in a notice or an email leads to a page the website has (build rule 4: no page not found),
// and notices sent before the fix are pointed at the right pages by migration 0070.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeApp, register, type TestApp } from './helpers.js';

const SRC = join(__dirname, '../src'); const WEB = join(__dirname, '../../web/app');
const files = (d: string): string[] => readdirSync(d).flatMap(f => statSync(join(d, f)).isDirectory() ? files(join(d, f)) : f.endsWith('.ts') ? [join(d, f)] : []);
/** True when a website path such as /portal/network or /events/<id> has a page under apps/web/app (dynamic segments allowed). */
function hasPage(path: string) {
  let dir = WEB;
  for (const seg of path.split('/').filter(Boolean)) {
    if (existsSync(join(dir, seg))) { dir = join(dir, seg); continue; }
    const dyn = readdirSync(dir).find(f => /^\[[^\]]+\]$/.test(f) && statSync(join(dir, f)).isDirectory());
    if (!dyn) return false; dir = join(dir, dyn);
  }
  return existsSync(join(dir, 'page.tsx')) || existsSync(join(dir, 'route.ts'));
}

let t: TestApp;
beforeAll(async () => { t = await makeApp(); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Notice and email links', () => {
  it('every link in API notices and emails has a website page', () => {
    const links = new Set<string>();
    for (const f of files(SRC)) for (const m of readFileSync(f, 'utf8').matchAll(/link: ['`]([^'`]+)['`]/g)) links.add(m[1]!);
    expect(links.size).toBeGreaterThan(40);
    const missing = [...links].map(l => l.replace(/^\$\{[^}]*(PUBLIC_WEB_URL|web)\}/, '')).filter(l => l.startsWith('/'))
      .map(l => l.replace(/[?#].*$/, '').replace(/\$\{[^}]*\}/g, 'x')).filter(p => !hasPage(p));
    expect(missing).toEqual([]);
  });

  it('migration 0070 points old notice links at the pages that hold them', async () => {
    const u = await register(t, 'Old Links Person');
    const old = ['/portal/one-to-ones', '/portal/quotes/7f1d0c0e-1111-4111-8111-111111111111', '/portal/discussions/7f1d0c0e-2222-4222-8222-222222222222', '/portal/ads', '/portal/board',
      '/portal/credentials', '/portal/policy', '/portal/group-buying', '/portal/recognition', '/portal/mentorship', '/messages/7f1d0c0e-3333-4333-8333-333333333333',
      '/account/moderation/7f1d0c0e-4444-4444-8444-444444444444', '/crm/tasks', '/crm/tasks/7f1d0c0e-5555-4555-8555-555555555555', '/portal/exchange/7f1d0c0e-6666-4666-8666-666666666666', '/portal/impact/7f1d0c0e-7777-4777-8777-777777777777',
      '/portal/rooms/7f1d0c0e-8888-4888-8888-888888888888', '/portal/classroom/7f1d0c0e-9999-4999-8999-999999999999', '/portal/referrals/7f1d0c0e-aaaa-4aaa-8aaa-aaaaaaaaaaaa'];
    await t.db.system(async s => { for (const [i, l] of old.entries()) await s.query(`insert into notifications(user_id, event_key, title, link, dedupe_key) values ($1,'test.links',$2,$3,$4)`, [u.id, 'Old link ' + i, l, `oldlink:${u.id}:${i}`]); });
    const sql = readFileSync(join(__dirname, '../../../packages/db/migrations/0070_notice_links.up.sql'), 'utf8');
    await t.db.system(s => s.query(sql));
    const now = (await t.db.system(s => s.query(`select link from notifications where user_id = $1 order by title`, [u.id]))).rows.map(r => r.link);
    expect(new Set(now)).toEqual(new Set(['/portal/network?tab=meetings', '/portal/network?tab=quotes', '/portal/network?tab=discussions', '/portal/governance?tab=ads', '/portal/governance?tab=board',
      '/portal/governance?tab=credentials', '/portal/governance?tab=policy', '/portal/governance?tab=groupbuy', '/portal/governance?tab=recognition', '/portal/classroom?tab=mentors',
      '/portal/messages?id=7f1d0c0e-3333-4333-8333-333333333333', '/portal/appeal/7f1d0c0e-4444-4444-8444-444444444444', '/portal/crm', '/portal/network?tab=wanted', '/portal/numbers',
      '/portal/rooms?id=7f1d0c0e-8888-4888-8888-888888888888', '/portal/classroom?id=7f1d0c0e-9999-4999-8999-999999999999', '/portal/referrals']));
    for (const l of now) expect(hasPage(l.replace(/[?#].*$/, '')), l).toBe(true);
  });
});
