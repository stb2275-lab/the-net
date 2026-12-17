import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

// Grant Agent V4 package (Steven, 2026-12-17: "build your grant agent out with this"): acknowledgment, applicant types, NAICS sectors, the AI-use rule,
// the eligibility table, compliance matrix, evidence ledger, tasks, notice recheck, award record and Grants.gov search.
type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/grants' + url, headers: u ? u.auth : {}, payload: payload as any });
const get = async (pid: string) => (await inj(a.user, 'GET', `/projects/${pid}`)).json();

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Delta Contractors');
  b = await makeActiveMember(t, admin, 'Epsilon Outsider');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

async function project(extra: Record<string, unknown> = {}) {
  const r = await inj(a.user, 'POST', '/projects', { businessId: a.business.id, name: 'Registers project', funder: 'Test Funder', closeAt: '2099-06-01T17:00:00Z', ...extra });
  expect(r.statusCode).toBe(201);
  return r.json().id as string;
}

describe('assistance-only acknowledgment', () => {
  it('is required, versioned and recorded per person', async () => {
    const ref = (await inj(null, 'GET', '/reference')).json();
    expect(ref.advisory.title).toBe('Grant preparation assistance only');
    expect(ref.advisory.text).toContain('It is not a law firm, attorney, certified public accountant (CPA), tax adviser, or funding authority.');
    expect((await inj(a.user, 'GET', '/advisory')).json().acknowledged).toBe(false);
    const held = await inj(a.user, 'POST', '/projects', { businessId: a.business.id, name: 'Before acknowledging' });
    expect(held.statusCode).toBe(400);
    expect(held.json().error).toBe('advisory_required');
    expect((await inj(a.user, 'POST', '/advisory/ack', { version: '0.9' })).statusCode).toBe(400);
    expect((await inj(a.user, 'POST', '/advisory/ack', { version: ref.advisory.version })).statusCode).toBe(200);
    expect((await inj(a.user, 'GET', '/advisory')).json().acknowledged).toBe(true);
    expect((await inj(b.user, 'GET', '/advisory')).json().acknowledged).toBe(false);
  });
});

describe('industries, applicant types and tasks', () => {
  it('lists the 20 NAICS sectors plus a custom option and seeds standard and industry evidence tasks', async () => {
    const ref = (await inj(null, 'GET', '/reference')).json();
    expect(ref.sectors).toHaveLength(21);
    expect(ref.sectors.at(-1).code).toBe('CUSTOM');
    expect(ref.applicantTypes).toContain('Nonprofit');
    const pid = await project({ sectorCode: '23' });
    let p = await get(pid);
    expect(p.tasks.filter((x: any) => x.origin === 'standard').map((x: any) => x.title)).toEqual(expect.arrayContaining(ref.standardTasks));
    expect(p.tasks.some((x: any) => x.title === 'Industry evidence: Contractor licenses')).toBe(true);
    expect(p.sector.name).toBe('Construction');
    await inj(a.user, 'PATCH', `/projects/${pid}`, { sectorCode: 'CUSTOM', vocabulary: 'Flooring installation; square feet installed; moisture testing' });
    p = await get(pid);
    expect(p.project.vocabulary).toContain('moisture testing');
    expect(p.tasks.some((x: any) => x.title === 'Industry evidence: Exact notice criteria')).toBe(true);
    const tk = p.tasks.find((x: any) => x.origin === 'standard');
    expect((await inj(a.user, 'PATCH', `/projects/${pid}/tasks/${tk.id}`, { owner: 'Office manager', dueOn: '2099-05-01', done: true })).statusCode).toBe(200);
    expect((await inj(a.user, 'POST', `/projects/${pid}/tasks`, { title: 'Ask the funder about match timing', owner: 'Owner', dueOn: '2099-04-01' })).statusCode).toBe(201);
    p = await get(pid);
    expect(p.tasks.find((x: any) => x.id === tk.id)).toMatchObject({ owner: 'Office manager', dueOn: '2099-05-01', done: true });
    const cal = (await inj(a.user, 'GET', '/calendar')).json();
    expect(cal.due.some((d: any) => d.kind === 'task' && d.title === 'Ask the funder about match timing')).toBe(true);
  });
});

describe('eligibility', () => {
  it('stops a for-profit applicant on a nonprofit-only notice without a typed answer', async () => {
    const pid = await project({ applicantType: 'For-profit company', eligibleTypes: ['Nonprofit', 'Public charity'] });
    expect((await inj(a.user, 'PUT', `/projects/${pid}/stages/3`, { content: 'Checked the notice.', eligibility: 'pass' })).statusCode).toBe(200);
    let p = await get(pid);
    expect(p.stages[2].eligibility).toBe('fail');
    expect(p.eligibility.computed).toBe('fail');
    expect(p.releaseIssues.some((i: string) => i.includes('A for-profit applicant cannot proceed on this notice.'))).toBe(true);
    expect((await inj(a.user, 'PUT', `/projects/${pid}/stages/8`, { content: 'Statement of need' })).json().error).toBe('eligibility_failed');
    await inj(a.user, 'PATCH', `/projects/${pid}`, { applicantType: 'Nonprofit' });
    await inj(a.user, 'POST', `/projects/${pid}/rules`, { category: 'applicant_type', rule: 'Applicant must be a nonprofit', citation: 'Notice 2.1', evidence: 'IRS determination letter', result: 'pass' });
    p = await get(pid);
    expect(p.eligibility.typeStop).toBeNull();
    expect(p.stages[2].eligibility).toBe('pass');
    expect(p.stages[2].approved).toBe(false);
  });
  it('keeps one row per rule, needs a reason for a failed or inapplicable rule, and follows the rule table', async () => {
    const pid = await project();
    expect((await get(pid)).releaseIssues).toContain('Stage 3 needs a row for each mandatory eligibility rule, with its citation and result.');
    expect((await inj(a.user, 'POST', `/projects/${pid}/rules`, { category: 'match', rule: 'One to one cash match', result: 'fail' })).json().error).toBe('reason_required');
    const r1 = (await inj(a.user, 'POST', `/projects/${pid}/rules`, { category: 'registrations', rule: 'Active SAM.gov registration', citation: 'Notice 4.3', result: 'unresolved', cureDeadline: '2099-05-20' })).json();
    expect(r1.eligibility).toBe('unresolved');
    await inj(a.user, 'POST', `/projects/${pid}/rules`, { category: 'other', rule: 'Tribal consultation', result: 'inapplicable', reason: 'Project is not on tribal land' });
    expect((await inj(a.user, 'PUT', `/projects/${pid}/stages/3`, { content: 'Rule table complete.' })).statusCode).toBe(200);
    let p = await get(pid);
    expect(p.stages[2].eligibility).toBe('unresolved');
    expect(p.releaseIssues).toContain('Eligibility rule unresolved: Active SAM.gov registration (cure deadline 2099-05-20)');
    await inj(a.user, 'PATCH', `/projects/${pid}/rules/${r1.id}`, { result: 'pass', evidence: 'SAM.gov entity record active through 2100' });
    p = await get(pid);
    expect(p.stages[2].eligibility).toBe('pass');
    expect(p.rules.map((r: any) => r.result).sort()).toEqual(['inapplicable', 'pass']);
    const rd = (await inj(a.user, 'GET', `/projects/${pid}/readiness`)).json();
    expect(rd.blocks.some((x: any) => x.t === 'h' && x.text === 'Eligibility rules')).toBe(true);
  });
});

describe('compliance matrix, evidence ledger and sources', () => {
  it('holds release on open gating items and unsupported claims, and an owner approves evidence', async () => {
    const pid = await project();
    await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'notice', title: 'Notice', url: 'https://example.gov/n' });
    const src = (await get(pid)).sources[0].id;
    const form = (await inj(a.user, 'POST', `/projects/${pid}/matrix`, { refNo: 'IV.2.a', requirement: 'SF-424 Application for Federal Assistance', kind: 'form', owner: 'Owner', dueOn: '2099-05-30' })).json();
    await inj(a.user, 'POST', `/projects/${pid}/matrix`, { refNo: 'V.1', requirement: 'Project narrative quality', kind: 'scored', limitText: '10 pages, 12 point font' });
    let p = await get(pid);
    expect(p.releaseIssues).toContain('Compliance item open IV.2.a: SF-424 Application for Federal Assistance');
    expect(p.releaseIssues.some((i: string) => i.includes('V.1'))).toBe(false);
    await inj(a.user, 'PATCH', `/projects/${pid}/matrix/${form.id}`, { status: 'met' });
    expect((await get(pid)).releaseIssues.some((i: string) => i.includes('IV.2.a'))).toBe(false);

    const c1 = (await inj(a.user, 'POST', `/projects/${pid}/evidence`, { claimNo: 'C1', claim: '42 percent of local households lack broadband', sourceId: src, locator: 'Table 3', basis: 'conflicting' })).json();
    const c2 = (await inj(a.user, 'POST', `/projects/${pid}/evidence`, { claimNo: 'C2', claim: 'Company employs 18 people', basis: 'documented', asOf: '2026-11-30', validUntil: '2020-01-01' })).json();
    p = await get(pid);
    expect(p.releaseIssues).toContain('Evidence conflict to resolve: C1 42 percent of local households lack broadband');
    expect(p.releaseIssues).toContain('Evidence waiting for owner approval: C2 Company employs 18 people');
    expect(p.releaseIssues).toContain('Evidence out of date (valid until 2020-01-01): C2 Company employs 18 people');
    expect((await inj(a.user, 'POST', `/projects/${pid}/evidence/${c1.id}/approve`)).json().error).toBe('evidence_not_supported');
    expect((await inj(b.user, 'POST', `/projects/${pid}/evidence/${c2.id}/approve`)).statusCode).toBe(404);
    expect((await inj(a.user, 'POST', `/projects/${pid}/evidence/${c2.id}/approve`)).statusCode).toBe(200);
    await inj(a.user, 'PATCH', `/projects/${pid}/evidence/${c2.id}`, { validUntil: '2099-12-31' });
    p = await get(pid);
    expect(p.evidence.find((e: any) => e.id === c2.id)).toMatchObject({ approved: false, stale: false });
    expect((await inj(a.user, 'POST', `/projects/${pid}/evidence`, { claim: 'Other project claim', basis: 'documented', sourceId: '00000000-0000-4000-8000-000000000000' })).json().error).toBe('source_not_in_project');

    const partner = (await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'partner', title: 'Workforce board letter', excerpt: 'Draft letter of support' })).json();
    expect((await get(pid)).releaseIssues).toContain('Partner commitment is not signed: Workforce board letter');
    await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'partner', title: 'Workforce board letter, signed', excerpt: 'Signed letter', signed: true, supersedesId: partner.id });
    await inj(a.user, 'DELETE', `/projects/${pid}/sources/${partner.id}`);
    p = await get(pid);
    expect(p.releaseIssues.some((i: string) => i.startsWith('Partner commitment is not signed'))).toBe(false);
    const rub = (await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'rubric', title: 'Rubric v1', url: 'https://example.gov/r1' })).json();
    await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'rubric', title: 'Rubric v2', url: 'https://example.gov/r2', supersedesId: rub.id });
    p = await get(pid);
    expect(p.sources.find((s: any) => s.id === rub.id).supersededBy).toBe('Rubric v2');
    expect(p.changes[0].summary).toBe('Scoring rubric added: Rubric v2, superseding Rubric v1');
    const rd = (await inj(a.user, 'GET', `/projects/${pid}/readiness`)).json();
    expect(rd.blocks.filter((x: any) => x.t === 'h').map((x: any) => x.text)).toEqual(expect.arrayContaining(['Compliance matrix', 'Evidence ledger', 'Open tasks']));
  });
  it('keeps the registers private to the business', async () => {
    const pid = await project();
    for (const [path, body] of [['rules', { category: 'other', rule: 'Not mine' }], ['matrix', { requirement: 'Not mine', kind: 'form' }], ['evidence', { claim: 'Not mine', basis: 'documented' }],
      ['tasks', { title: 'Not mine' }], ['award-events', { kind: 'receipt', title: 'Not mine', occurredOn: '2099-01-01' }], ['expenses', { spentOn: '2099-01-01', category: 'other', description: 'Not mine', amountCents: 100 }]] as const)
      expect((await inj(b.user, 'POST', `/projects/${pid}/${path}`, body)).statusCode).toBe(404);
    expect((await inj(b.user, 'POST', `/projects/${pid}/notice-check`, { note: 'Not mine' })).statusCode).toBe(404);
  });
});

describe('stage records, AI-use rule and notice recheck', () => {
  it('records source references, owners and the next step, and holds release until the AI rule and the notice recheck are recorded', async () => {
    const pid = await project();
    await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'notice', title: 'Notice', url: 'https://example.gov/n' });
    const src = (await get(pid)).sources[0].id;
    expect((await inj(a.user, 'PUT', `/projects/${pid}/stages/1`, { content: 'Source register built.', sourceIds: [src], nextStep: 'Request the FAQ from the program officer',
      openItems: [{ item: 'FAQ document', mandatory: true, owner: 'Grant lead' }] })).statusCode).toBe(200);
    expect((await inj(a.user, 'PUT', `/projects/${pid}/stages/2`, { content: 'x', sourceIds: ['00000000-0000-4000-8000-000000000000'] })).json().error).toBe('source_not_in_project');
    let p = await get(pid);
    expect(p.stages[0]).toMatchObject({ nextStep: 'Request the FAQ from the program officer', sourceIds: [src] });
    expect(p.stages[0].openItems[0].owner).toBe('Grant lead');
    expect(p.releaseIssues).toContain('Confirm from the notice whether AI assistance is permitted, requires disclosure or is prohibited.');
    expect(p.releaseIssues).toContain('Recheck the notice for current amendments after the last stage approval, before finalizing.');
    await inj(a.user, 'PATCH', `/projects/${pid}`, { aiPolicy: 'prohibited', aiPolicyCite: 'Notice section 8.4' });
    p = await get(pid);
    expect(p.aiUse).toMatchObject({ policy: 'prohibited', agentAllowed: false, cite: 'Notice section 8.4' });
    expect(p.aiUse.note).toContain('prohibits AI assistance');
    expect(p.releaseIssues.some((i: string) => i.startsWith('Confirm from the notice whether AI'))).toBe(false);
    await inj(a.user, 'POST', `/projects/${pid}/stages/1/approve`);
    expect((await get(pid)).stages[0].approved).toBe(true);
    const chk = (await inj(a.user, 'POST', `/projects/${pid}/notice-check`, { amendmentFound: true, note: 'Amendment 1 moved the deadline' })).json();
    expect(chk.rerunStages).toEqual([1]);
    p = await get(pid);
    expect(p.stages[0].approved).toBe(false);
    expect(p.project.noticeCheckNote).toBe('Amendment 1 moved the deadline');
    expect(p.changes[0].summary).toContain('an amendment was found');
  });
});

describe('award record', () => {
  it('keeps the receipt apart, needs documentation for deadlines and terms, and flags changed terms and overspending', async () => {
    const pid = await project();
    await inj(a.user, 'POST', `/projects/${pid}/budget`, { category: 'equipment', description: 'Lift', qty: 1, rateCents: 1_000_000, fundingSource: 'requested', evidence: 'Vendor quote' });
    expect((await inj(a.user, 'POST', `/projects/${pid}/award-events`, { kind: 'receipt', title: 'Grants.gov tracking number GRANT0001' })).json().error).toBe('date_required');
    expect((await inj(a.user, 'POST', `/projects/${pid}/award-events`, { kind: 'receipt', title: 'Grants.gov tracking number GRANT0001', occurredOn: '2099-05-30' })).statusCode).toBe(201);
    expect((await inj(a.user, 'POST', `/projects/${pid}/award-events`, { kind: 'report_due', title: 'First quarterly report', dueOn: '2099-10-15' })).json().error).toBe('documentation_required');
    await inj(a.user, 'POST', `/projects/${pid}/award-events`, { kind: 'report_due', title: 'First quarterly report', dueOn: '2099-10-15', documentedBy: 'Award letter section 5' });
    const terms = (await inj(a.user, 'POST', `/projects/${pid}/award-events`, { kind: 'award_terms', title: 'Award reduced to $8,000', occurredOn: '2099-07-01', documentedBy: 'Notice of award' })).json();
    await inj(a.user, 'PATCH', `/projects/${pid}`, { decision: 'awarded', awardCents: 800_000 });
    await inj(a.user, 'POST', `/projects/${pid}/expenses`, { spentOn: '2099-08-01', category: 'equipment', description: 'Lift purchase', amountCents: 1_050_000, receipt: 'Invoice 7781' });
    let p = await get(pid);
    expect(p.award).toMatchObject({ awardCents: 800_000, totalSpentCents: 1_050_000, remainingCents: -250_000 });
    expect(p.award.byCategory).toEqual([{ category: 'equipment', budgetedCents: 1_000_000, spentCents: 1_050_000, over: true }]);
    expect(p.award.flags).toEqual(expect.arrayContaining(['The award of $8,000.00 differs from the requested $10,000.00. Review the award terms against the proposal.',
      'Award terms waiting for owner review: Award reduced to $8,000', 'Spending on equipment of $10,500.00 is above the budgeted $10,000.00.', 'Total spending of $10,500.00 is above the award of $8,000.00.']));
    expect(p.award.events.find((e: any) => e.kind === 'receipt').kindName).toBe('Submission receipt (applicant provided)');
    expect((await inj(a.user, 'POST', `/projects/${pid}/award-events/${terms.id}/review`)).statusCode).toBe(200);
    p = await get(pid);
    expect(p.award.flags.some((f: string) => f.startsWith('Award terms waiting'))).toBe(false);
    const cal = (await inj(a.user, 'GET', '/calendar')).json();
    expect(cal.due.some((d: any) => d.kind === 'report_due' && d.dueOn === '2099-10-15')).toBe(true);
  });
});

describe('finding and starting an opportunity', () => {
  it('searches Grants.gov and says so plainly when it cannot be reached', async () => {
    const r = (await inj(a.user, 'GET', '/discover?keyword=workforce%20training')).json();
    expect(r.source).toBe('Grants.gov');
    expect(Array.isArray(r.results)).toBe(true);
    if (!r.available) { expect(r.results).toEqual([]); expect(r.message).toContain('Grants.gov'); }
    else expect(r.note).toContain('controlling notice');
  });
  it('starts a project in one step with a synopsis source, an unresolved eligibility rule and the opening tasks', async () => {
    const body = { businessId: b.business.id, title: 'Rural Business Development Grants', number: 'RD-RBS-99-01', agency: 'USDA Rural Development', closeDate: '2099-03-31',
      url: 'https://www.grants.gov/search-results-detail/999999', sectorCode: '11' };
    expect((await inj(b.user, 'POST', '/acquire', body)).json().error).toBe('advisory_required');
    await inj(b.user, 'POST', '/advisory/ack', { version: '1.0' });
    const r = await inj(b.user, 'POST', '/acquire', body);
    expect(r.statusCode).toBe(201);
    const p = (await inj(b.user, 'GET', `/projects/${r.json().id}`)).json();
    expect(p.project).toMatchObject({ name: 'Rural Business Development Grants', opportunityNo: 'RD-RBS-99-01', funder: 'USDA Rural Development', sourceKind: 'grants_gov' });
    expect(p.sources[0]).toMatchObject({ kind: 'other', title: 'Grants.gov synopsis (not the controlling notice)' });
    expect(p.rules).toHaveLength(1);
    expect(p.rules[0].result).toBe('unresolved');
    expect(p.tasks.filter((x: any) => x.origin === 'standard')).toHaveLength(5);
    expect(p.tasks.some((x: any) => x.title === 'Industry evidence: Land or water rights')).toBe(true);
    expect(p.releaseIssues).toContain('The controlling funding notice has not been added.');
    expect((await inj(a.user, 'GET', `/projects/${r.json().id}`)).statusCode).toBe(404);
  });
});
