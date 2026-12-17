// RR-69: every link the API puts in a notice or an email leads to a page the website has (build rule 4: no page not found),
// and notices sent before the fix are pointed at the right pages by migration 0070.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeApp, register, makeBusiness, type TestApp } from './helpers.js';
import { crmLink } from '../src/lib/workflows/engine.js';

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

/** The source text of the value after "link:", up to the comma or brace that ends it at the same depth. */
function linkExpr(src: string, i: number) {
  let depth = 0, q: string | null = null, out = '';
  for (; i < src.length; i++) {
    const ch = src[i]!;
    if (q) { out += ch; if (ch === '\\') { out += src[++i] ?? ''; continue; } if (ch === q) q = null; else if (q === '`' && ch === '$' && src[i + 1] === '{') { /* template part, kept as text */ } continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; out += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) { if (depth === 0) break; depth--; }
    if (ch === ',' && depth === 0) break;
    out += ch;
  }
  return out;
}
/** Website paths in an expression: literals that start with "/" or with a web-address prefix such as ${web}. */
const literals = (e: string) => [...e.matchAll(/['`]((?:\$\{[^}`]*\})?\/[^'`]*)['`]/g)].map(m => m[1]!);

let t: TestApp;
beforeAll(async () => { t = await makeApp(); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Notice and email links', () => {
  it('every link in API notices and emails has a website page', () => {
    const links = new Set<string>();
    // Every string or template literal anywhere in the expression after "link:" (ternaries and fallbacks included).
    for (const f of files(SRC)) { const src = readFileSync(f, 'utf8'); for (const m of src.matchAll(/\blink:/g)) for (const l of literals(linkExpr(src, m.index! + 5))) links.add(l); }
    for (const c of [null, { id: '7f1d0c0e-cccc-4ccc-8ccc-cccccccccccc' }, {}]) links.add(crmLink(c as any));
    expect(links.size).toBeGreaterThan(40);
    expect(links.has('/portal/crm?contact=7f1d0c0e-cccc-4ccc-8ccc-cccccccccccc')).toBe(true);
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

  it('migration 0071 points old CRM contact links at the CRM searched for that contact', async () => {
    const u = await register(t, 'Old Contact Links Person'); const b = await makeBusiness(t, u, 'Old Contact Links Co');
    const ids = await t.db.system(async s => {
      const withMail = (await s.query(`insert into crm_contacts(business_id, created_by, first_name, last_name, email) values ($1,$2,'Dee','Lane','dee+crm@example.com') returning id`, [b.id, u.id])).rows[0].id;
      const nameOnly = (await s.query(`insert into crm_contacts(business_id, created_by, first_name, last_name) values ($1,$2,'Ana','Ruiz') returning id`, [b.id, u.id])).rows[0].id;
      return [withMail, nameOnly, '7f1d0c0e-bbbb-4bbb-8bbb-bbbbbbbbbbbb'];
    });
    await t.db.system(async s => { for (const [i, id] of ids.entries()) await s.query(`insert into notifications(user_id, event_key, title, link, dedupe_key) values ($1,'test.links',$2,$3,$4)`, [u.id, 'Contact link ' + i, '/crm/contacts/' + id, `oldcrm:${u.id}:${i}`]); });
    await t.db.system(s => s.query(readFileSync(join(__dirname, '../../../packages/db/migrations/0071_crm_contact_links.up.sql'), 'utf8')));
    const now = (await t.db.system(s => s.query(`select link from notifications where user_id = $1 order by title`, [u.id]))).rows.map(r => r.link);
    expect(now).toEqual(['/portal/crm?q=dee%2Bcrm@example.com', '/portal/crm?q=Ana%20Ruiz', '/portal/crm']);
  });
});
