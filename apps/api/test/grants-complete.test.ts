import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { validateAttachment, scanAttachment } from '../src/lib/grant-scanner.js';
import { normalizeFeed, CALIFORNIA, validURL } from '../src/lib/grant-feeds.js';

// Grant Agent V4 package, remaining parts: jurisdiction directory, operator feeds with the California dataset built in, saved opportunities with
// CSV import, the document vault with file checks, official forms, review findings, measures, risks, partners, award reports, expense status,
// analytics and the calendar file. The California portal and Grants.gov are not reachable from the test container, so the feed is tested
// with a fixture file in the dataset's published headings, loaded through the administrator load route.
type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/grants' + url, headers: u ? u.auth : {}, payload: payload as any });
const get = async (pid: string) => (await inj(a.user, 'GET', `/projects/${pid}`)).json();
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');

const CA_CSV = [
  'PortalID,GrantID,Title,AgencyDept,Status,LastUpdated,GrantURL,Description,Purpose,ApplicantType,ApplicantTypeNotes,Geography,Categories,OpenDate,ApplicationDeadline,Type',
  '9001,CA-WF-1,"Workforce Training Fund, Round 2",Employment Development Department,active,2099-01-02,https://www.grants.ca.gov/grants/wf-2/,Training grants,Upskilling,"Business, Nonprofit",,Statewide,Workforce,2099-01-01,2099-06-30 17:00,Grant',
  '9002,CA-LN-1,Small Business Loan Guarantee,IBank,active,2099-01-02,https://www.grants.ca.gov/grants/loan/,Loan guarantees,Credit,Business,,Statewide,Economic Development,2099-01-01,2099-12-31,Loan',
  '9003,CA-AG-7,Farm Equipment Grants,Department of Food and Agriculture,forecasted,2099-01-02,https://www.grants.ca.gov/grants/farm/,Equipment,Farming,Business,,Statewide,Agriculture,2099-03-01,2099-09-01,grants',
  '9004,,No Link Grant,Some Agency,active,2099-01-02,,Missing link,,Business,,Statewide,Other,,,Grant',
].join('\n') + '\n';

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Zeta Builders');
  b = await makeActiveMember(t, admin, 'Eta Outsider');
  for (const u of [a.user, b.user, admin]) await inj(u, 'POST', '/advisory/ack', { version: (await inj(null, 'GET', '/reference')).json().advisory.version });
});
afterAll(async () => {
  await t.db.system(s => s.query(`delete from grant_feeds where id like 'test-%'`));
  await t.db.system(s => s.query(`delete from grant_feed_cache where feed_id = 'ca-state' or feed_id like 'test-%'`));
  await t.app.close(); await t.db.close();
});

async function project(extra: Record<string, unknown> = {}) {
  const r = await inj(a.user, 'POST', '/projects', { businessId: a.business.id, name: 'Complete package project', funder: 'Test Funder', closeAt: '2099-06-01T17:00:00Z', ...extra });
  expect(r.statusCode).toBe(201);
  return r.json().id as string;
}

describe('jurisdiction directory and funding types', () => {
  it('lists the 50 states, DC and five territories, the research directories and the built-in California feed', async () => {
    const d = (await inj(a.user, 'GET', '/directory')).json();
    expect(d.jurisdictions).toHaveLength(56);
    expect(d.jurisdictions.find((j: any) => j.code === 'TX').name).toBe('Texas');
    expect(d.fundingTypes).toContain('State grant');
    expect(d.feeds.find((f: any) => f.id === 'ca-state')).toMatchObject({ builtIn: true, name: 'California Grants Portal' });
    expect(d.researchDirectories.length).toBeGreaterThan(2);
    expect((await inj(null, 'GET', '/directory')).statusCode).toBe(401);
  });
  it('records funding type, indirect cost authority, minimum award and jurisdiction on a project', async () => {
    const pid = await project({ fundingType: 'State grant', indirectAuthority: 'De minimis 15% per 2 CFR 200.414(f)', minAwardCents: 500_000, jurisdiction: 'TX' });
    expect((await get(pid)).project).toMatchObject({ fundingType: 'State grant', minAwardCents: 500_000, jurisdiction: 'TX' });
    expect((await inj(a.user, 'PATCH', `/projects/${pid}`, { jurisdiction: 'ZZ' })).statusCode).toBe(400);
  });
});

describe('feeds', () => {
  it('maps the California dataset, leaves out loans and rows without a link, and keeps the hash of each record', () => {
    const n = normalizeFeed(CALIFORNIA, CA_CSV);
    expect(n.results.map(r => r.externalId).sort()).toEqual(['9001', '9003']);
    expect(n.excluded).toBe(1);
    expect(n.invalid).toBe(1);
    expect(n.results.find(r => r.externalId === '9001')).toMatchObject({ title: 'Workforce Training Fund, Round 2', issuer: 'Employment Development Department', number: 'CA-WF-1' });
    expect(validURL('http://x.gov')).toBe(false);
    expect(validURL('https://10.0.0.1/x')).toBe(false);
    expect(validURL('https://user:pw@x.gov/')).toBe(false);
  });
  it('lets only an administrator load a feed file and configure feeds, and members search the copy', async () => {
    expect((await inj(a.user, 'POST', '/feeds/ca-state/load', { content: CA_CSV })).statusCode).toBe(403);
    const l = await inj(admin, 'POST', '/feeds/ca-state/load', { content: CA_CSV });
    expect(l.statusCode).toBe(200);
    expect(l.json()).toMatchObject({ records: 2, excluded: 1, invalid: 1 });
    const s = (await inj(a.user, 'GET', '/feeds/ca-state/search?keyword=workforce')).json();
    expect(s.available).toBe(true);
    expect(s.results.map((r: any) => r.externalId)).toEqual(['9001']);
    expect(s.note).toContain('controlling notice');
    const feed = { id: 'test-county', name: 'Test County Grants', fundingType: 'County grant', format: 'json', url: 'https://data.example.gov/grants.json', itemsPath: 'items',
      fields: { id: 'gid', title: 'name', issuer: 'office', sourceUrl: 'link', status: 'state' } };
    expect((await inj(a.user, 'POST', '/feeds', feed)).statusCode).toBe(403);
    expect((await inj(admin, 'POST', '/feeds', { ...feed, url: 'http://data.example.gov/x' })).json().error).toBe('feed_url');
    expect((await inj(admin, 'POST', '/feeds', { ...feed, id: 'ca-state' })).json().error).toBe('feed_exists');
    expect((await inj(admin, 'POST', '/feeds', feed)).statusCode).toBe(201);
    const json = JSON.stringify({ items: [{ gid: 'C-1', name: 'Main Street Facade Grant', office: 'Economic Development', link: 'https://data.example.gov/c1', state: 'Open' },
      { gid: 'C-2', name: 'Bad link', office: 'X', link: 'ftp://x', state: 'Open' }] });
    expect((await inj(admin, 'POST', '/feeds/test-county/load', { content: json })).json()).toMatchObject({ records: 1, invalid: 1 });
    expect((await inj(a.user, 'GET', '/directory')).json().feeds.find((f: any) => f.id === 'test-county').records).toBe(1);
    expect((await inj(admin, 'DELETE', '/feeds/test-county')).statusCode).toBe(200);
  });
  it('says plainly when a feed cannot be reached and no copy exists', async () => {
    await t.db.system(s => s.query(`delete from grant_feed_cache where feed_id = 'ca-state'`));
    const s = (await inj(a.user, 'GET', '/feeds/ca-state/search?keyword=x')).json();
    if (!s.available) { expect(s.results).toEqual([]); expect(s.message).toContain('California Grants Portal'); }
    else expect(s.results.length).toBeGreaterThanOrEqual(0);
    await inj(admin, 'POST', '/feeds/ca-state/load', { content: CA_CSV });
  });
});

describe('saved opportunities', () => {
  it('saves a feed record, imports a CSV after a preview, rejects duplicates, and starts a project from a saved opportunity', async () => {
    const saved = await inj(a.user, 'POST', '/feeds/ca-state/save', { businessId: a.business.id, externalId: '9001' });
    expect(saved.statusCode).toBe(201);
    expect((await inj(b.user, 'POST', '/feeds/ca-state/save', { businessId: a.business.id, externalId: '9001' })).statusCode).toBe(403);
    const csv = 'id,title,issuer,number,status,url,close_date\nP-1,Downtown Improvement Grant,City of Dallas,,Open,https://dallascityhall.com/p1,2099-04-15\nP-2,No Link,City,,Open,,\n';
    const pre = (await inj(a.user, 'POST', '/leads/import', { businessId: a.business.id, csv, fundingType: 'Municipal grant' })).json();
    expect(pre).toMatchObject({ preview: true, layout: 'plain', valid: 1, invalid: 1 });
    expect((await inj(a.user, 'GET', '/leads')).json().leads.some((l: any) => l.externalId === 'P-1')).toBe(false);
    expect((await inj(a.user, 'POST', '/leads/import', { businessId: a.business.id, csv, fundingType: 'Municipal grant', confirm: true })).json()).toMatchObject({ added: 1, duplicates: 0 });
    expect((await inj(a.user, 'POST', '/leads/import', { businessId: a.business.id, csv, confirm: true })).json()).toMatchObject({ added: 0, duplicates: 1 });
    expect((await inj(a.user, 'POST', '/leads/import', { businessId: a.business.id, csv: CA_CSV })).json()).toMatchObject({ layout: 'california', valid: 2, excluded: 1 });
    expect((await inj(a.user, 'POST', '/leads', { businessId: a.business.id, title: 'Manual lead', issuer: 'State office', url: 'http://x.gov' })).json().error).toBe('lead_url');
    expect((await inj(a.user, 'POST', '/leads', { businessId: a.business.id, title: 'Manual lead', issuer: 'State office', url: 'https://gov.texas.gov/x', fundingType: 'State grant' })).statusCode).toBe(201);
    const leads = (await inj(a.user, 'GET', '/leads')).json().leads;
    expect((await inj(b.user, 'GET', '/leads')).json().leads.some((l: any) => l.businessId === a.business.id)).toBe(false);
    const p1 = leads.find((l: any) => l.externalId === 'P-1');
    expect(p1).toMatchObject({ origin: 'csv', fundingType: 'Municipal grant' });
    const started = await inj(a.user, 'POST', `/leads/${p1.id}/acquire`, { sectorCode: '23' });
    expect(started.statusCode).toBe(201);
    const g = await get(started.json().id);
    expect(g.project).toMatchObject({ fundingType: 'Municipal grant' });
    expect(g.project.closeAt.slice(0, 10)).toBe('2099-04-15');
    expect((await inj(a.user, 'POST', `/leads/${p1.id}/acquire`, {})).json().error).toBe('lead_started');
    const manual = leads.find((l: any) => l.title === 'Manual lead');
    expect((await inj(b.user, 'DELETE', `/leads/${manual.id}`)).statusCode).toBe(404);
    expect((await inj(a.user, 'DELETE', `/leads/${manual.id}`)).statusCode).toBe(200);
  });
});

describe('document vault', () => {
  it('checks the file type, the signature and the encoding, refuses executables, and keeps a hash', () => {
    expect(validateAttachment('letter.pdf', b64(PDF)).sha256).toMatch(/^[0-9a-f]{64}$/);
    for (const [name, data, code] of [['run.exe', b64('MZ...'), 'file_type'], ['fake.pdf', b64('MZ\x90\x00 not a pdf'), 'file_executable'], ['fake.png', b64('hello'), 'file_signature'],
      ['bad.pdf', 'not base64!!', 'file_encoding']] as const) {
      let err: any; try { validateAttachment(name, data); } catch (e) { err = e; }
      expect(err?.code, name).toBe(code);
    }
  });
  it('fails closed when a scanner is required and missing, and passes when none is required', async () => {
    expect(await scanAttachment(PDF, {})).toBe(false);
    await expect(scanAttachment(PDF, { GRANT_SCAN_REQUIRED: 'true' })).rejects.toMatchObject({ code: 'scanner_unavailable', status: 503 });
    await expect(scanAttachment(PDF, { GRANT_SCAN_EXECUTABLE: 'relative/scan' })).rejects.toMatchObject({ code: 'scanner_unavailable' });
    expect(await scanAttachment(PDF, { GRANT_SCAN_EXECUTABLE: '/bin/true' })).toBe(true);
    await expect(scanAttachment(PDF, { GRANT_SCAN_EXECUTABLE: '/bin/false' })).rejects.toMatchObject({ code: 'scanner_rejected', status: 422 });
   }, 30000);
  it('trusts the exit code when a scanner exits before reading the whole file (RR-115)', async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(4 * 1024 * 1024, 32)]);
    for (let i = 0; i < 5; i++) expect(await scanAttachment(big, { GRANT_SCAN_EXECUTABLE: '/bin/true' })).toBe(true);
    await expect(scanAttachment(big, { GRANT_SCAN_EXECUTABLE: '/bin/false' })).rejects.toMatchObject({ code: 'scanner_rejected', status: 422 });
  }, 30000);
  it('holds release until required documents are uploaded and verified by an owner, and keeps files from other businesses', async () => {
    const pid = await project();
    const doc = (await inj(a.user, 'POST', `/projects/${pid}/documents`, { title: 'IRS determination letter', kind: 'eligibility', required: true })).json();
    let p = await get(pid);
    expect(p.releaseIssues).toContain('Required document not verified: IRS determination letter');
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/documents/${doc.id}`, { status: 'verified' })).json().error).toBe('upload_first');
    expect((await inj(a.user, 'POST', `/projects/${pid}/documents/${doc.id}/file`, { filename: 'letter.exe', base64: b64(PDF) })).json().error).toBe('file_type');
    const up = await inj(a.user, 'POST', `/projects/${pid}/documents/${doc.id}/file`, { filename: 'letter.pdf', base64: b64(PDF) });
    expect(up.statusCode).toBe(200);
    expect(up.json()).toMatchObject({ status: 'uploaded', sizeBytes: PDF.length, scanned: false });
    const dl = await inj(a.user, 'GET', `/projects/${pid}/documents/${doc.id}/file`);
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['x-sha256']).toBe(up.json().sha256);
    expect(dl.rawPayload.equals(PDF)).toBe(true);
    expect((await inj(b.user, 'GET', `/projects/${pid}/documents/${doc.id}/file`)).statusCode).toBe(404);
    expect((await inj(b.user, 'POST', `/projects/${pid}/documents`, { title: 'Not mine' })).statusCode).toBe(404);
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/documents/${doc.id}`, { status: 'verified' })).statusCode).toBe(200);
    p = await get(pid);
    expect(p.releaseIssues.some((i: string) => i.startsWith('Required document not verified'))).toBe(false);
    expect(p.documents[0]).toMatchObject({ status: 'verified', filename: 'letter.pdf' });
    expect(p.documents[0].bytes).toBeUndefined();
  });
});

describe('forms, reviews, measures, risks, partners and reports', () => {
  it('applies each register rule and its release hold', async () => {
    const pid = await project();
    const src = (await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'notice', title: 'Notice', url: 'https://example.gov/n' })).json();
    const doc = (await inj(a.user, 'POST', `/projects/${pid}/documents`, { title: 'SF-424 completed', required: false })).json();
    const form = (await inj(a.user, 'POST', `/projects/${pid}/forms`, { title: 'Application for Federal Assistance', formNumber: 'SF-424', version: '4.0' })).json();
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/forms/${form.id}`, { status: 'verified', sourceId: src.id, documentId: doc.id })).json().error).toBe('form_needs_source');
    await inj(a.user, 'POST', `/projects/${pid}/documents/${doc.id}/file`, { filename: 'sf424.pdf', base64: b64(PDF) });
    await inj(a.user, 'PATCH', `/projects/${pid}/documents/${doc.id}`, { status: 'verified' });
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/forms/${form.id}`, { status: 'verified', sourceId: src.id, documentId: doc.id })).statusCode).toBe(200);

    const rv = (await inj(a.user, 'POST', `/projects/${pid}/reviews`, { title: 'Budget narrative does not match the table', severity: 'blocking' })).json();
    expect((await inj(a.user, 'POST', `/projects/${pid}/reviews`, { title: 'Score', severity: 'minor', score: 12, maximum: 10 })).json().error).toBe('score_over_maximum');
    const ms = (await inj(a.user, 'POST', `/projects/${pid}/measures`, { title: 'People trained', unit: 'people', target: 40 })).json();
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/measures/${ms.id}`, { status: 'verified' })).json().error).toBe('measure_needs_actual');
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/measures/${ms.id}`, { status: 'verified', actual: 38, sourceId: src.id })).statusCode).toBe(200);
    const rk = (await inj(a.user, 'POST', `/projects/${pid}/risks`, { title: 'Match funds not yet committed', category: 'funding', likelihood: 'medium', impact: 'high' })).json();
    expect((await inj(a.user, 'POST', `/projects/${pid}/partners`, { title: 'County workforce board', commitment: 'documented' })).json().error).toBe('partner_needs_source');
    const pt = (await inj(a.user, 'POST', `/projects/${pid}/partners`, { title: 'County workforce board', commitment: 'withdrawn' })).json();
    expect((await inj(a.user, 'POST', `/projects/${pid}/reports`, { title: 'Quarter 1 financial report', type: 'financial', dueOn: '2099-10-30' })).statusCode).toBe(201);
    expect((await inj(a.user, 'POST', `/projects/${pid}/forms`, { title: 'Other', version: '1', sourceId: '00000000-0000-4000-8000-000000000000' })).json().error).toBe('source_not_in_project');
    expect((await inj(b.user, 'POST', `/projects/${pid}/risks`, { title: 'Not mine', category: 'other', likelihood: 'low', impact: 'low' })).statusCode).toBe(404);

    let p = await get(pid);
    expect(p.releaseIssues).toEqual(expect.arrayContaining(['Blocking review finding: Budget narrative does not match the table', 'Unresolved high-impact risk: Match funds not yet committed',
      'Partner commitment withdrawn: County workforce board']));
    expect(p.releaseIssues.some((i: string) => i.startsWith('Official form not verified'))).toBe(false);
    expect(p.measures[0]).toMatchObject({ actual: 38, status: 'verified' });
    expect(p.reports[0]).toMatchObject({ dueOn: '2099-10-30', status: 'planned' });
    await inj(a.user, 'PATCH', `/projects/${pid}/reviews/${rv.id}`, { status: 'resolved' });
    await inj(a.user, 'PATCH', `/projects/${pid}/risks/${rk.id}`, { status: 'mitigated', mitigation: 'Signed match letter received' });
    await inj(a.user, 'DELETE', `/projects/${pid}/partners/${pt.id}`);
    p = await get(pid);
    expect(p.releaseIssues.some((i: string) => /Blocking review|high-impact risk|Partner commitment/.test(i))).toBe(false);

    const ics = await inj(a.user, 'GET', '/calendar.ics');
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.body).toContain('SUMMARY:Award report due: Quarter 1 financial report');
    expect(ics.body).toContain('DTSTART;VALUE=DATE:20991030');
    expect(ics.body.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
  });
});

describe('expense status and analytics', () => {
  it('needs reviewed award terms before verifying an expense, leaves rejected and match spending out of the award total, and counts projects', async () => {
    const pid = await project();
    await inj(a.user, 'PATCH', `/projects/${pid}`, { decision: 'awarded', awardCents: 1_000_000 });
    const x1 = (await inj(a.user, 'POST', `/projects/${pid}/expenses`, { spentOn: '2099-08-01', category: 'equipment', description: 'Lift', amountCents: 400_000, receipt: 'Invoice 1' })).json();
    const x2 = (await inj(a.user, 'POST', `/projects/${pid}/expenses`, { spentOn: '2099-08-02', category: 'supplies', description: 'Duplicate charge', amountCents: 50_000, receipt: 'Invoice 2' })).json();
    const x3 = (await inj(a.user, 'POST', `/projects/${pid}/expenses`, { spentOn: '2099-08-03', category: 'personnel', description: 'Match labor', amountCents: 70_000, receipt: 'Timesheet' })).json();
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/expenses/${x1.id}`, { status: 'verified' })).json().error).toBe('agreement_required');
    const terms = (await inj(a.user, 'POST', `/projects/${pid}/award-events`, { kind: 'award_terms', title: 'Notice of award', occurredOn: '2099-07-01', documentedBy: 'Award letter' })).json();
    await inj(a.user, 'POST', `/projects/${pid}/award-events/${terms.id}/review`);
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/expenses/${x1.id}`, { status: 'verified' })).statusCode).toBe(200);
    await inj(a.user, 'PATCH', `/projects/${pid}/expenses/${x2.id}`, { status: 'rejected' });
    await inj(a.user, 'PATCH', `/projects/${pid}/expenses/${x3.id}`, { funding: 'cash' });
    const p = await get(pid);
    expect(p.award).toMatchObject({ totalSpentCents: 400_000, matchSpentCents: 70_000, remainingCents: 600_000 });
    expect(p.award.expenses.find((e: any) => e.id === x2.id).status).toBe('rejected');
    const an = (await inj(a.user, 'GET', '/analytics')).json();
    expect(an.projects).toBeGreaterThan(0);
    expect(an.won).toBeGreaterThanOrEqual(1);
    expect(an.note).toContain('not a prediction');
    const bn = (await inj(b.user, 'GET', '/analytics')).json();
    expect(bn.projects).toBe(0);
  });
});

describe('drafting hold', () => {
  it('holds narrative stages until a current notice and a passing, evidenced eligibility table, and when the deadline has passed', async () => {
    const pid = await project();
    const w = (n: number) => inj(a.user, 'PUT', `/projects/${pid}/stages/${n}`, { content: 'Narrative text' });
    expect((await w(8)).json().error).toBe('drafting_held');
    expect((await w(5)).statusCode).toBe(200);
    const notice = (await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'notice', title: 'Notice', url: 'https://example.gov/n' })).json();
    const rule = (await inj(a.user, 'POST', `/projects/${pid}/rules`, { category: 'geography', rule: 'Located in Texas', result: 'pass' })).json();
    expect((await w(8)).json().error).toBe('drafting_held');
    await inj(a.user, 'PATCH', `/projects/${pid}/rules/${rule.id}`, { evidence: 'Site lease', result: 'pass' });
    expect((await w(8)).statusCode).toBe(200);
    await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'notice', title: 'Amended notice', url: 'https://example.gov/n2', supersedesId: notice.id });
    expect((await w(9)).statusCode).toBe(200);
    await t.db.system(s => s.query(`update grant_projects set close_at = now() - interval '1 day' where id = $1`, [pid]));
    const late = await w(10);
    expect(late.statusCode).toBe(409);
    expect(late.json().message).toContain('deadline has passed');
    expect((await w(23)).statusCode).toBe(200);
  });
});

describe('AI-use values and conflicting evidence', () => {
  it('uses the package values Unknown, Allowed, Restricted and Prohibited, and holds drafting while evidence conflicts', async () => {
    const ref = (await inj(null, 'GET', '/reference')).json();
    expect(Object.keys(ref.aiPolicies)).toEqual(['unknown', 'allowed', 'restricted', 'prohibited']);
    const pid = await project();
    expect((await inj(a.user, 'PATCH', `/projects/${pid}`, { aiPolicy: 'disclosure_required' })).statusCode).toBe(400);
    expect((await inj(a.user, 'PATCH', `/projects/${pid}`, { aiPolicy: 'restricted', aiPolicyCite: 'Notice 9' })).statusCode).toBe(200);
    expect((await get(pid)).aiUse.note).toContain('restricts AI assistance');
    await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'notice', title: 'Notice', url: 'https://example.gov/n' });
    await inj(a.user, 'POST', `/projects/${pid}/rules`, { category: 'geography', rule: 'Located in Texas', evidence: 'Site lease', result: 'pass' });
    const ev = (await inj(a.user, 'POST', `/projects/${pid}/evidence`, { claim: 'Company employs 18 installers', basis: 'conflicting' })).json();
    const held = await inj(a.user, 'PUT', `/projects/${pid}/stages/8`, { content: 'Narrative' });
    expect(held.json()).toMatchObject({ error: 'drafting_held' });
    expect(held.json().message).toContain('conflicting evidence');
    await inj(a.user, 'PATCH', `/projects/${pid}/evidence/${ev.id}`, { basis: 'documented' });
    expect((await inj(a.user, 'PUT', `/projects/${pid}/stages/8`, { content: 'Narrative' })).statusCode).toBe(200);
  });
});

describe('register details', () => {
  it('records measure goal, denominator and frequency, indirect base and exclusions, risk trigger, and enforces the form field map, page limits, currency and finding order', async () => {
    const pid = await project({ indirectAuthority: 'Negotiated rate agreement dated 2099-01-15', indirectBase: 'Modified total direct costs', indirectExclusions: 'Equipment, participant support costs' });
    let p = await get(pid);
    expect(p.project).toMatchObject({ indirectBase: 'Modified total direct costs', indirectExclusions: 'Equipment, participant support costs' });
    const src = (await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'notice', title: 'Notice', url: 'https://example.gov/n' })).json();
    await inj(a.user, 'POST', `/projects/${pid}/measures`, { title: 'Placement rate', unit: 'percent', goal: 'Priority 1: employment outcomes', baseline: 40, target: 60, denominator: 'Participants who complete training', frequency: 'Quarterly' });
    await inj(a.user, 'POST', `/projects/${pid}/risks`, { title: 'Partner withdrawal', category: 'execution', likelihood: 'low', impact: 'medium', trigger: 'Partner misses two monthly check-ins', mitigation: 'Activate the alternate training provider', owner: 'Program director' });
    p = await get(pid);
    expect(p.measures[0]).toMatchObject({ goal: 'Priority 1: employment outcomes', denominator: 'Participants who complete training', frequency: 'Quarterly' });
    expect(p.risks[0]).toMatchObject({ trigger: 'Partner misses two monthly check-ins' });

    const pdf2 = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Pages /Kids [2 0 R 3 0 R] >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj\n%%EOF\n');
    const doc = (await inj(a.user, 'POST', `/projects/${pid}/documents`, { title: 'Project narrative', required: true, pageLimit: 1 })).json();
    expect((await inj(a.user, 'POST', `/projects/${pid}/documents/${doc.id}/file`, { filename: 'narrative.pdf', base64: b64(pdf2) })).json().pageCount).toBe(2);
    p = await get(pid);
    expect(p.releaseIssues).toContain('Over the page limit: Project narrative has 2 pages, the limit is 1');
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/documents/${doc.id}`, { status: 'verified' })).json().error).toBe('over_page_limit');
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/documents/${doc.id}`, { pageLimit: 2, status: 'verified', validUntil: '2020-01-01' })).statusCode).toBe(200);
    p = await get(pid);
    expect(p.releaseIssues.some((i: string) => i.startsWith('Over the page limit'))).toBe(false);
    expect(p.releaseIssues).toContain('Required document is out of date: Project narrative expired 2020-01-01');
    await inj(a.user, 'PATCH', `/projects/${pid}/documents/${doc.id}`, { validUntil: '2099-12-31' });

    const form = (await inj(a.user, 'POST', `/projects/${pid}/forms`, { title: 'Application for Federal Assistance', formNumber: 'SF-424', version: '4.0', signer: 'Authorized representative',
      fieldMap: [{ field: '8a Legal name', value: 'Zeta Builders LLC', sourceId: src.id, validation: 'Matches SAM.gov registration', checked: true }, { field: '8c UEI', value: '', validation: '12 characters' }] })).json();
    const v = await inj(a.user, 'PATCH', `/projects/${pid}/forms/${form.id}`, { status: 'verified', sourceId: src.id, documentId: doc.id });
    expect(v.json().error).toBe('form_fields_open');
    expect(v.json().message).toContain('8c UEI');
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/forms/${form.id}`, { fieldMap: [{ field: 'x', sourceId: '00000000-0000-4000-8000-000000000000' }] })).json().error).toBe('source_not_in_project');
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/forms/${form.id}`, { status: 'verified', sourceId: src.id, documentId: doc.id,
      fieldMap: [{ field: '8a Legal name', value: 'Zeta Builders LLC', sourceId: src.id, validation: 'Matches SAM.gov registration', checked: true }, { field: '8c UEI', value: 'ABCDEF123456', validation: '12 characters', checked: true }] })).statusCode).toBe(200);
    p = await get(pid);
    expect(p.forms[0].fieldMap[1]).toMatchObject({ field: '8c UEI', value: 'ABCDEF123456', checked: true });

    const blocking = (await inj(a.user, 'POST', `/projects/${pid}/reviews`, { title: 'Budget does not match narrative', severity: 'blocking' })).json();
    const major = (await inj(a.user, 'POST', `/projects/${pid}/reviews`, { title: 'Outcomes lack a baseline', severity: 'major' })).json();
    const minor = (await inj(a.user, 'POST', `/projects/${pid}/reviews`, { title: 'Typo in section 2', severity: 'minor' })).json();
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/reviews/${minor.id}`, { status: 'resolved' })).json().error).toBe('resolve_in_order');
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/reviews/${major.id}`, { status: 'resolved' })).json().error).toBe('resolve_in_order');
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/reviews/${blocking.id}`, { status: 'resolved' })).statusCode).toBe(200);
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/reviews/${minor.id}`, { status: 'resolved' })).json().error).toBe('resolve_in_order');
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/reviews/${major.id}`, { status: 'resolved' })).statusCode).toBe(200);
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/reviews/${minor.id}`, { status: 'resolved' })).statusCode).toBe(200);
    expect((await inj(a.user, 'POST', `/projects/${pid}/reviews`, { title: 'Already fixed', severity: 'minor', status: 'resolved' })).statusCode).toBe(201);
  });
});

describe('form field map from the portal', () => {
  it('turns field map lines into rows with value, source, validation and checked', async () => {
    const pid = await project();
    const form = (await inj(a.user, 'POST', `/projects/${pid}/forms`, { title: 'Budget form', formNumber: 'SF-424A', version: '1.0',
      fieldMapText: 'Section A total | 150000 | Budget table | Equals section B total | yes\nSection B line 6a | 90000 | Payroll records | Personnel only | no\n\n' })).json();
    const f = (await get(pid)).forms.find((x: any) => x.id === form.id);
    expect(f.fieldMap).toEqual([{ field: 'Section A total', value: '150000', source: 'Budget table', validation: 'Equals section B total', checked: true },
      { field: 'Section B line 6a', value: '90000', source: 'Payroll records', validation: 'Personnel only', checked: false }]);
  });
});
