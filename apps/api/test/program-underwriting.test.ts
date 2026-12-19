// RR-197, sponsor plan Section 9 item 6 (Steven, 19 December 2026 03:30 UTC): program underwriting. The public sponsor page promises
// that a sponsor can put its name behind the Incubator, an Academy category or the Tax Credit Workforce program and see what that program
// did at the end of each term. The office records the term, the program page names the underwriter while it runs, one underwriter per
// program at a time, and only the sponsor's own people and the office see the report.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let sponsor: M; let other: M; let cat: string;
const d = (days: number) => new Date(Date.now() + days * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const req = (method: string, url: string, headers?: Record<string, string>, payload?: unknown) => t.app.inject({ method: method as any, url, headers, payload: payload as any });

beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  sponsor = await makeActiveMember(t, admin, 'Underwriting Sponsor Co'); other = await makeActiveMember(t, admin, 'Underwriting Other Co');
  await t.db.system(s => s.query(`update sponsor_underwritings set status = 'withdrawn' where status = 'active'`));
  cat = (await t.db.system(s => s.query(`select category from courses where status = 'published' and category is not null limit 1`))).rows[0]?.category;
});
afterAll(async () => { await t.db.system(s => s.query(`update sponsor_underwritings set status = 'withdrawn' where business_id = any($1)`, [[sponsor.business.id, other.business.id]])); await t.app.close(); await t.db.close(); });

describe('Program underwriting', () => {
  let id: string;
  it('the office records a term and the program page names the underwriter while it runs', async () => {
    const r = await req('POST', '/v1/spotlight/sponsors/underwritings', admin.auth, { businessId: sponsor.business.id, program: 'incubator', startsOn: d(-1), endsOn: d(90), note: 'First term' });
    expect(r.statusCode, r.body).toBe(201);
    id = r.json().underwriting.id;
    expect(r.json().underwriting).toMatchObject({ program: 'incubator', business: 'Underwriting Sponsor Co', status: 'active', endsOn: d(90) });
    const pub = await req('GET', '/v1/spotlight/sponsors/underwriters?program=incubator');
    expect(pub.statusCode).toBe(200);
    expect(pub.json().underwriters).toEqual([expect.objectContaining({ program: 'incubator', name: 'Underwriting Sponsor Co', endsOn: d(90) })]);
    expect((await req('GET', '/v1/spotlight/sponsors/underwriters?program=workforce')).json().underwriters).toEqual([]);
  });

  it('one underwriter per program at a time, and the dates and category must make sense', async () => {
    const clash = await req('POST', '/v1/spotlight/sponsors/underwritings', admin.auth, { businessId: other.business.id, program: 'incubator', startsOn: d(30), endsOn: d(120) });
    expect(clash.statusCode).toBe(409);
    expect(clash.json().error).toBe('sponsor_underwriting_taken');
    expect((await req('POST', '/v1/spotlight/sponsors/underwritings', admin.auth, { businessId: other.business.id, program: 'incubator', startsOn: d(91), endsOn: d(180) })).statusCode).toBe(201);
    expect((await req('POST', '/v1/spotlight/sponsors/underwritings', admin.auth, { businessId: other.business.id, program: 'workforce', startsOn: d(10), endsOn: d(5) })).json().error).toBe('end_before_start');
    expect((await req('POST', '/v1/spotlight/sponsors/underwritings', admin.auth, { businessId: other.business.id, program: 'academy', startsOn: d(0), endsOn: d(30) })).json().error).toBe('academy_category_required');
    expect((await req('POST', '/v1/spotlight/sponsors/underwritings', admin.auth, { businessId: other.business.id, program: 'academy', academyCategory: 'no_such_category', startsOn: d(0), endsOn: d(30) })).json().error).toBe('academy_category_unknown');
    if (cat) {
      const a = await req('POST', '/v1/spotlight/sponsors/underwritings', admin.auth, { businessId: other.business.id, program: 'academy', academyCategory: cat, startsOn: d(0), endsOn: d(30) });
      expect(a.statusCode, a.body).toBe(201);
      expect((await req('GET', '/v1/spotlight/sponsors/underwriters?program=academy')).json().underwriters).toEqual([expect.objectContaining({ academyCategory: cat, name: 'Underwriting Other Co' })]);
    }
  });

  it('only the office records terms', async () => {
    const r = await req('POST', '/v1/spotlight/sponsors/underwritings', sponsor.user.auth, { businessId: sponsor.business.id, program: 'workforce', startsOn: d(0), endsOn: d(30) });
    expect(r.statusCode).toBe(403);
  });

  it('the sponsor sees its own terms and report; another member cannot', async () => {
    const mine = await req('GET', `/v1/spotlight/sponsors/underwritings?businessId=${sponsor.business.id}`, sponsor.user.auth);
    expect(mine.statusCode, mine.body).toBe(200);
    expect(mine.json().underwritings.map((u: any) => u.id)).toContain(id);
    const rep = await req('GET', `/v1/spotlight/sponsors/underwritings/${id}/report`, sponsor.user.auth);
    expect(rep.statusCode, rep.body).toBe(200);
    expect(rep.json().report).toMatchObject({ program: 'incubator', ended: false });
    expect(Object.keys(rep.json().report.measures).sort()).toEqual(['applications', 'enrolled', 'graduates', 'mentors', 'sessionsHeld']);
    expect((await req('GET', `/v1/spotlight/sponsors/underwritings/${id}/report`, other.user.auth)).statusCode).toBe(404);
    expect((await req('GET', `/v1/spotlight/sponsors/underwritings?businessId=${sponsor.business.id}`, other.user.auth)).statusCode).toBe(403);
    expect((await req('GET', `/v1/spotlight/sponsors/underwritings/${id}/report`, admin.auth)).statusCode).toBe(200);
  });

  it('withdrawing a term takes the name off the program page', async () => {
    expect((await req('POST', `/v1/spotlight/sponsors/underwritings/${id}/withdraw`, admin.auth)).statusCode).toBe(200);
    expect((await req('GET', '/v1/spotlight/sponsors/underwriters?program=incubator')).json().underwriters).toEqual([]);
  });
});
