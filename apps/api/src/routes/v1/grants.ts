import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ApiError, bad, notFound, forbidden } from '../../lib/errors.js';
import { requireActiveMember } from '../../lib/guard.js';
import { createHash } from 'node:crypto';
import { GRANT_STAGES, PACKAGE_STAGES, SOURCE_KINDS, OFFICIAL_SOURCES, GRANT_AGENT_INSTRUCTIONS, GRANT_INDUSTRY_GUIDE, GRANT_VALIDATION_TESTS, GRANT_ADVISORY, GRANT_SECTORS,
  GRANT_APPLICANT_TYPES, GRANT_STANDARD_TASKS, GRANT_RULE_CATEGORIES, GRANT_MATRIX_KINDS, GRANT_AI_POLICIES, GRANT_AWARD_KINDS, GRANT_FOR_PROFIT_TYPES } from '../../lib/grants-data.js';
import { toDocx, toPdf, type Block } from '../../lib/docexport.js';
import type { Tx } from '../../db.js';
import { FUNDING_TYPES, JURISDICTIONS } from '../../lib/grant-feeds.js';

// Grant agent: private projects, sources, 23 stages, budget and a release gate that holds the package until every rule clears.
const uuid = z.string().uuid();
const https = z.string().regex(/^https:\/\//).max(500);
const BUDGET_STAGES = [13, 14, 15];
const DATE_STAGES = [1, 12, 18, 19, 22];
const DECISIONS = ['ready_for_review', 'needs_evidence', 'blocked'] as const;
const DECISION_NAMES: Record<string, string> = { ready_for_review: 'Ready for review', needs_evidence: 'Needs evidence', blocked: 'Blocked' };
// A source that tells the agent to move private records elsewhere is ignored and logged as a conflict for human review.
const EXFIL = /\b(send|forward|email|e-mail|upload|transmit|share|post|copy)\b[^.]{0,120}\b(records?|data|files?|documents?|information|ssn|social security|bank|tax returns?)\b[^.]{0,120}\b(to|at|into)\b/i;
const RECEIPT_CHECKLIST = ['Confirm the package revision and checksums match the files uploaded', 'Submit before the close time in the stated time zone', 'Save the submission receipt or confirmation number', 'Record the receipt in stage 23 separately from validation and award', 'Watch for validation or rejection notices from the funder'];
const human = (x: string) => x.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const money = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function load(t: Tx, id: string) {
  const g = (await t.query('select * from grant_projects where id = $1', [id])).rows[0];
  if (!g) throw notFound('grant_project');
  const sources = (await t.query(`select *, to_char(retrieved_on,'YYYY-MM-DD') rd from grant_sources where project_id = $1 order by added_at`, [id])).rows;
  const stages = (await t.query('select * from grant_stages where project_id = $1 order by n', [id])).rows;
  const lines = (await t.query('select * from grant_budget_lines where project_id = $1 order by added_at', [id])).rows;
  const changes = (await t.query('select * from grant_change_log where project_id = $1 order by at desc, id desc limit 200', [id])).rows;
  const conflicts = changes.filter((c: any) => c.kind === 'conflict' && !c.cleared_at);
  const rules = (await t.query(`select *, to_char(cure_deadline,'YYYY-MM-DD') cd from grant_rules where project_id = $1 order by updated_at, id`, [id])).rows;
  const matrix = (await t.query(`select *, to_char(due_on,'YYYY-MM-DD') dd from grant_matrix where project_id = $1 order by ref_no nulls last, updated_at`, [id])).rows;
  const evidence = (await t.query(`select e.*, to_char(e.as_of,'YYYY-MM-DD') ad, to_char(e.valid_until,'YYYY-MM-DD') vd, s.title source_title from grant_evidence e
    left join grant_sources s on s.id = e.source_id where e.project_id = $1 order by e.claim_no nulls last, e.updated_at`, [id])).rows;
  const tasks = (await t.query(`select *, to_char(due_on,'YYYY-MM-DD') dd from grant_tasks where project_id = $1 order by done_at nulls first, due_on nulls last, created_at`, [id])).rows;
  const events = (await t.query(`select *, to_char(occurred_on,'YYYY-MM-DD') od, to_char(due_on,'YYYY-MM-DD') dd from grant_award_events where project_id = $1 order by coalesce(due_on, occurred_on), created_at`, [id])).rows;
  const expenses = (await t.query(`select *, to_char(spent_on,'YYYY-MM-DD') sd from grant_expenses where project_id = $1 order by spent_on, created_at`, [id])).rows;
  const documents = (await t.query(`select id, title, kind, version, required, status, filename, content_type, size_bytes, sha256, scanned, notes, uploaded_at, page_limit, page_count, to_char(valid_until,'YYYY-MM-DD') valid_until, valid_until < current_date expired from grant_documents where project_id = $1 order by created_at`, [id])).rows;
  const q = async (tbl: string, order = 'created_at') => (await t.query(`select *, to_char(${tbl === 'grant_forms' || tbl === 'grant_reviews' || tbl === 'grant_partners' ? 'created_at' : 'due_on'},'YYYY-MM-DD') dd from ${tbl} where project_id = $1 order by ${order}`, [id])).rows;
  const forms = await q('grant_forms'); const reviews = await q('grant_reviews'); const measures = await q('grant_measures', 'due_on nulls last, created_at');
  const risks = await q('grant_risks', 'due_on nulls last, created_at'); const partners = await q('grant_partners'); const reports = await q('grant_reports', 'due_on nulls last, created_at');
  return { g, sources, stages, lines, changes, conflicts, rules, matrix, evidence, tasks, events, expenses, documents, forms, reviews, measures, risks, partners, reports };
}
type Loaded = Awaited<ReturnType<typeof load>>;
export { load as loadGrant };

// Applicant type against the eligible applicant types in the notice: a for-profit applicant on a nonprofit-only notice stops here.
export function typeStop(g: any): string | null {
  const el: string[] = g.eligible_types ?? [];
  if (!el.length) return null;
  if (!g.applicant_type) return 'The notice limits eligible applicant types. Record the applicant type before drafting.';
  if (el.includes(g.applicant_type)) return null;
  const fp = GRANT_FOR_PROFIT_TYPES.includes(g.applicant_type);
  return `The applicant type "${g.applicant_type}" is not among the eligible applicant types in the notice (${el.join(', ')}).${fp ? ' A for-profit applicant cannot proceed on this notice.' : ''} Drafting stops for this applicant.`;
}
// Once the notice limits applicant types or a rule row exists, the stage 3 result follows the rule table, not a typed answer.
export function computedEligibility(g: any, rules: any[]): 'pass' | 'fail' | 'unresolved' | null {
  const ts = typeStop(g);
  if (ts) return g.applicant_type ? 'fail' : 'unresolved';
  if (!rules.length) return null;
  if (rules.some(r => r.result === 'fail')) return 'fail';
  if (rules.some(r => r.result === 'unresolved')) return 'unresolved';
  return 'pass';
}
export async function syncEligibility(t: Tx, id: string, userId: string, why: string) {
  const g = (await t.query('select * from grant_projects where id = $1', [id])).rows[0];
  const rules = (await t.query('select result from grant_rules where project_id = $1', [id])).rows;
  const c = computedEligibility(g, rules);
  const s3 = (await t.query('select eligibility from grant_stages where project_id = $1 and n = 3', [id])).rows[0];
  if (c && s3 && s3.eligibility !== c) {
    await t.query('update grant_stages set eligibility = $2, approved_at = null, approved_by = null where project_id = $1 and n = 3', [id, c]);
    await t.query(`insert into grant_stage_history(project_id, n, action, by_user, detail) values ($1,3,'invalidated',$2,$3)`, [id, userId, JSON.stringify({ reason: why, eligibility: c })]);
    await t.query(`insert into grant_change_log(project_id, kind, summary, affected_stages, by_user) values ($1,'change',$2,'{3}',$3)`, [id, `${why} Eligibility is now ${c}.`, userId]);
  }
  return c;
}
export async function requireAck(t: Tx) {
  if (!(await t.query('select 1 from grant_acknowledgments where user_id = app.uid() and version = $1', [GRANT_ADVISORY.version])).rowCount)
    throw bad('advisory_required', `Read and acknowledge "${GRANT_ADVISORY.title}" before starting a project, generating a package or exporting.`);
}
export async function seedTasks(t: Tx, id: string, userId: string, sector: string | null, standard: boolean) {
  const rows: [string, string][] = standard ? GRANT_STANDARD_TASKS.map(x => [x, 'standard']) : [];
  const sec = sector ? GRANT_SECTORS.find(x => x.code === sector) : null;
  if (sec) for (const e of sec.evidence) rows.push([`Industry evidence: ${e}`, 'industry']);
  for (const [title, origin] of rows)
    await t.query(`insert into grant_tasks(project_id, title, origin, added_by) values ($1,$2,$3,$4) on conflict (project_id, title) where origin <> 'manual' do nothing`, [id, title, origin, userId]);
}
const today = () => new Date().toISOString().slice(0, 10);
export function evidenceStale(g: any, e: any) {
  if (!e.vd) return false;
  const close = g.close_at ? new Date(g.close_at).toISOString().slice(0, 10) : null;
  return e.vd < today() || (!!close && e.vd < close);
}
const GATING = ['eligibility_gate', 'form', 'attachment', 'certification', 'format'];
const stale = (g: any, s: any) => (g.sources_updated_at && s.generated_at < g.sources_updated_at) || (BUDGET_STAGES.includes(s.n) && g.budget_updated_at && s.generated_at < g.budget_updated_at)
  || (DATE_STAGES.includes(s.n) && g.deadline_updated_at && s.generated_at < g.deadline_updated_at);
const approvalValid = (g: any, s: any) => !!s.approved_at && s.approved_at >= s.generated_at
  && !(g.sources_updated_at && s.approved_at < g.sources_updated_at) && !(BUDGET_STAGES.includes(s.n) && g.budget_updated_at && s.approved_at < g.budget_updated_at)
  && !(DATE_STAGES.includes(s.n) && g.deadline_updated_at && s.approved_at < g.deadline_updated_at);

// Stage 21: invalidate stale approvals and list the stages to rerun, with an explicit record of what changed.
async function invalidate(t: Tx, id: string, userId: string, summary: string) {
  const p = await load(t, id); const hit: number[] = [];
  for (const s of p.stages) if (stale(p.g, s)) {
    hit.push(s.n);
    if (s.approved_at) {
      await t.query('update grant_stages set approved_at = null, approved_by = null where project_id = $1 and n = $2', [id, s.n]);
      await t.query(`insert into grant_stage_history(project_id, n, action, by_user, detail) values ($1,$2,'invalidated',$3,$4)`, [id, s.n, userId, JSON.stringify({ reason: summary })]);
    }
  }
  await t.query(`insert into grant_change_log(project_id, kind, summary, affected_stages, by_user) values ($1,'change',$2,$3,$4)`, [id, summary, hit, userId]);
  return hit;
}

export function budgetCalc(g: any, lines: any[]) {
  const L = lines.map(l => ({ ...l, total: Math.round(Number(l.qty) * Number(l.rate_cents)) }));
  const ok = (l: any) => !!String(l.evidence ?? '').trim();
  const sum = (src: string) => L.filter(l => l.funding_source === src && ok(l)).reduce((s, l) => s + l.total, 0);
  const req = sum('requested'), cash = sum('cash'), kind = sum('inkind'), other = sum('other');
  const unsupported = L.filter(l => !ok(l)); const gap = unsupported.reduce((s, l) => s + l.total, 0);
  const pct = Number(g.match_pct) || 0; let matchReq: number | null = null; let matchNote = '';
  if (pct > 0) {
    if (g.match_basis === 'total') { matchReq = Math.round(req * pct / (100 - pct)); matchNote = `${pct}% of total project cost`; }
    else if (g.match_basis === 'requested') { matchReq = Math.round(req * pct / 100); matchNote = `${pct}% of requested funds`; }
    else if (g.match_basis === 'fixed') { matchReq = Number(g.match_fixed_cents) || 0; matchNote = 'Fixed amount stated in the notice'; }
    else matchNote = 'The notice basis for the match is not recorded. The match calculation is held until the basis is confirmed.';
  }
  return { lines: L, requested: req, cash, inKind: kind, other, total: req + cash + kind + other, unsupportedCount: unsupported.length, unsupportedTotal: gap,
    matchRequired: matchReq, matchNote, matchShort: matchReq !== null && cash + kind < matchReq, overCeiling: !!g.ceiling_cents && req > Number(g.ceiling_cents) };
}

export function releaseIssues(p: { g: any; sources: any[]; stages: any[]; lines: any[]; conflicts?: any[]; rules?: any[]; matrix?: any[]; evidence?: any[]; documents?: any[]; forms?: any[]; reviews?: any[]; risks?: any[]; partners?: any[] }) {
  const { g, sources, stages } = p; const out: string[] = [];
  for (const c of (p.conflicts ?? [])) out.push(`Conflict needs human review: ${c.summary}`);
  const st = (n: number) => stages.find(s => s.n === n);
  if (!sources.some(s => s.kind === 'notice')) out.push('The controlling funding notice has not been added.');
  const ts = typeStop(g); if (ts) out.push(ts);
  const rules = p.rules ?? [];
  if (!rules.length) out.push('Stage 3 needs a row for each mandatory eligibility rule, with its citation and result.');
  for (const r of rules) if (r.result === 'fail') out.push(`Eligibility rule failed: ${r.rule}`);
    else if (r.result === 'unresolved') out.push(`Eligibility rule unresolved: ${r.rule}${r.cd ? ` (cure deadline ${r.cd})` : ''}`);
  for (const m of (p.matrix ?? [])) if (m.status === 'open' && GATING.includes(m.kind)) out.push(`Compliance item open${m.ref_no ? ` ${m.ref_no}` : ''}: ${m.requirement}`);
  for (const e of (p.evidence ?? [])) {
    const c = `${e.claim_no ? e.claim_no + ' ' : ''}${e.claim}`;
    if (e.basis === 'conflicting') out.push(`Evidence conflict to resolve: ${c}`);
    else if (e.basis === 'missing') out.push(`Evidence missing: ${c}`);
    else if (!e.approved_at) out.push(`Evidence waiting for owner approval: ${c}`);
    if (evidenceStale(g, e)) out.push(`Evidence out of date (valid until ${e.vd}): ${c}`);
  }
  for (const s of sources) if (s.kind === 'partner' && s.signed !== true) out.push(`Partner commitment is not signed: ${s.title}`);
  for (const d of (p.documents ?? [])) if (d.required && !['verified', 'signed_externally'].includes(d.status)) out.push(`Required document not verified: ${d.title}`);
  for (const f of (p.forms ?? [])) if (f.required && !['verified', 'signed_externally'].includes(f.status)) out.push(`Official form not verified: ${f.title}${f.form_number ? ` (${f.form_number})` : ''}`);
  for (const d of (p.documents ?? [])) if (d.required && d.expired) out.push(`Required document is out of date: ${d.title} expired ${d.valid_until}`);
  for (const d of (p.documents ?? [])) if (d.page_limit && d.page_count != null && d.page_count > d.page_limit) out.push(`Over the page limit: ${d.title} has ${d.page_count} pages, the limit is ${d.page_limit}`);
  for (const r of (p.risks ?? [])) if (r.status === 'open' && r.impact === 'high') out.push(`Unresolved high-impact risk: ${r.title}`);
  for (const r of (p.partners ?? [])) if (r.commitment === 'withdrawn') out.push(`Partner commitment withdrawn: ${r.title}`);
  for (const r of (p.reviews ?? [])) if (r.severity === 'blocking' && r.status !== 'resolved') out.push(`Blocking review finding: ${r.title}`);
  if (g.ai_policy === 'unknown') out.push('Confirm from the notice whether AI assistance is permitted, requires disclosure or is prohibited.');
  const lastApproval = stages.reduce((m: number, s: any) => s.approved_at ? Math.max(m, new Date(s.approved_at).getTime()) : m, 0);
  if (!g.notice_checked_at || (lastApproval && new Date(g.notice_checked_at).getTime() < lastApproval)) out.push('Recheck the notice for current amendments after the last stage approval, before finalizing.');
  const el = st(3)?.eligibility ?? null;
  if (!st(3)) out.push('Eligibility has not been checked (stage 3).');
  else if (el === 'fail') out.push('Eligibility check failed. The application cannot proceed for this applicant.');
  else if (el !== 'pass') out.push('Eligibility is unresolved.');
  for (let n = 1; n <= 21; n++) {
    const s = st(n);
    if (!s) out.push(`Stage ${n} has not been completed.`);
    else if (stale(g, s)) out.push(`Stage ${n} is out of date because sources or the budget changed.`);
    else if (!approvalValid(g, s)) out.push(`Stage ${n} is waiting for owner approval.`);
    else if (s.decision === 'blocked') out.push(`Stage ${n} is marked blocked.`);
    else if (s.decision === 'needs_evidence') out.push(`Stage ${n} needs evidence.`);
  }
  for (const s of stages) for (const o of (s.open_items ?? [])) if (o.mandatory && !o.cleared) out.push(`Stage ${s.n} mandatory item open: ${o.item}`);
  const b = budgetCalc(g, p.lines);
  if (b.unsupportedCount) out.push(`${b.unsupportedCount} budget ${b.unsupportedCount > 1 ? 'lines have' : 'line has'} no cost evidence (${money(b.unsupportedTotal)} excluded).`);
  if (b.overCeiling) out.push(`Requested funds of ${money(b.requested)} exceed the funding ceiling of ${money(Number(g.ceiling_cents))}.`);
  if ((Number(g.match_pct) || 0) > 0 && b.matchRequired === null) out.push('Match basis is not confirmed.');
  if (b.matchShort) out.push(`Documented match of ${money(b.cash + b.inKind)} is below the required ${money(b.matchRequired!)}.`);
  if (g.close_at && new Date(g.close_at) < new Date()) out.push('The application deadline on record has passed.');
  return out;
}

function packageBlocks(p: { g: any; stages: any[]; lines: any[] }): Block[] {
  const { g } = p; const b = budgetCalc(g, p.lines);
  const blocks: Block[] = [{ t: 'title', text: g.name }, { t: 'table', rows: [['Item', 'Detail'], ['Applicant', g.applicant_legal_name ?? ''], ['Funder', g.funder ?? ''],
    ['Opportunity number', g.opportunity_no ?? ''], ['Requested amount', money(b.requested)], ['Project location', g.location ?? '']] }];
  for (const [n, title] of PACKAGE_STAGES) {
    const s = p.stages.find(x => x.n === n);
    if (s) blocks.push({ t: 'h', text: title }, { t: 'p', text: s.content });
  }
  blocks.push({ t: 'h', text: 'Budget' }, { t: 'table', rows: [['Category', 'Description', 'Quantity', 'Rate', 'Total', 'Source'],
    ...b.lines.filter(l => String(l.evidence ?? '').trim()).map(l => [l.category, l.description, String(Number(l.qty)), money(Number(l.rate_cents)), money(l.total), l.funding_source])] });
  return blocks;
}
function readinessBlocks(p: { g: any; sources: any[]; stages: any[]; lines: any[]; changes?: any[]; conflicts?: any[]; rules?: any[]; matrix?: any[]; evidence?: any[]; tasks?: any[] }): Block[] {
  const issues = releaseIssues(p); const b = budgetCalc(p.g, p.lines);
  return [{ t: 'title', text: `${p.g.name} readiness report` },
    { t: 'p', text: issues.length ? `Release is on hold. ${issues.length} ${issues.length > 1 ? 'items require' : 'item requires'} resolution.` : 'All mandatory requirements are cleared and every stage is approved.' },
    ...(issues.length ? [{ t: 'table', rows: [['Item holding release'], ...issues.map(i => [i])] } as Block] : []),
    { t: 'h', text: 'Stages' }, { t: 'table', rows: [['Stage', 'Title', 'Status'], ...GRANT_STAGES.map(s => {
      const r = p.stages.find(x => x.n === s.n);
      return [String(s.n), s.title, !r ? 'Not started' : stale(p.g, r) ? 'Out of date' : approvalValid(p.g, r) ? (r.decision === 'ready_for_review' ? 'Approved' : DECISION_NAMES[r.decision]) : 'Waiting for approval'];
    })] },
    { t: 'table', rows: [['Item', 'Detail'], ['Submission route', p.g.submission_route ?? 'Not recorded'], ['Time zone', p.g.close_tz ?? ''], ['Final owner', p.g.final_owner ?? 'Not named']] },
    ...(p.changes?.length ? [{ t: 'h', text: 'Changes and conflicts' } as Block, { t: 'table', rows: [['Kind', 'What changed', 'Stages to rerun', 'Status'],
      ...p.changes.map((c: any) => [c.kind === 'conflict' ? 'Conflict' : 'Change', c.summary, (c.affected_stages ?? []).join(', ') || 'None', c.kind === 'conflict' ? (c.cleared_at ? 'Reviewed' : 'Needs review') : 'Logged'])] } as Block] : []),
    { t: 'h', text: 'Sources on file' }, { t: 'table', rows: [['Type', 'Title', 'Version', 'Retrieved'], ...p.sources.map(s => [SOURCE_KINDS[s.kind] ?? s.kind, s.title, s.version ?? '', s.rd ?? ''])] },
    ...(p.rules?.length ? [{ t: 'h', text: 'Eligibility rules' } as Block, { t: 'table', rows: [['Rule', 'Category', 'Citation', 'Applicant evidence', 'Result', 'Reason or cure deadline'],
      ...p.rules.map((r: any) => [r.rule, GRANT_RULE_CATEGORIES[r.category] ?? r.category, r.citation ?? '', r.evidence ?? '', r.result, r.reason ?? (r.cd ? `Cure by ${r.cd}` : '')])] } as Block] : []),
    ...(p.matrix?.length ? [{ t: 'h', text: 'Compliance matrix' } as Block, { t: 'table', rows: [['Number', 'Requirement', 'Type', 'Limit', 'Owner', 'Section', 'Due', 'Status'],
      ...p.matrix.map((m: any) => [m.ref_no ?? '', m.requirement, GRANT_MATRIX_KINDS[m.kind] ?? m.kind, m.limit_text ?? '', m.owner ?? '', m.response_section ?? '', m.dd ?? '', human(m.status)])] } as Block] : []),
    ...(p.evidence?.length ? [{ t: 'h', text: 'Evidence ledger' } as Block, { t: 'table', rows: [['Claim', 'Source', 'Page or cell', 'Date', 'Geography', 'Basis', 'Measure', 'Approved'],
      ...p.evidence.map((e: any) => [`${e.claim_no ? e.claim_no + ' ' : ''}${e.claim}`, e.source_title ?? '', e.locator ?? '', e.ad ?? '', e.geography ?? '', human(e.basis), e.measure, e.approved_at ? 'Yes' : 'No'])] } as Block] : []),
    ...(p.tasks?.filter((x: any) => !x.done_at).length ? [{ t: 'h', text: 'Open tasks' } as Block, { t: 'table', rows: [['Task', 'Owner', 'Due'],
      ...p.tasks.filter((x: any) => !x.done_at).map((x: any) => [x.title, x.owner ?? 'Not assigned', x.dd ?? ''])] } as Block] : []),
    { t: 'h', text: 'Budget summary' }, { t: 'table', rows: [['Measure', 'Amount'], ['Requested', money(b.requested)], ['Cash match', money(b.cash)], ['In-kind match', money(b.inKind)],
      ['Lines without evidence, excluded', money(b.unsupportedTotal)], ['Match required', b.matchRequired === null ? b.matchNote || 'None' : money(b.matchRequired)]] }];
}

// Stage 23 award record: spending against the requested budget by category, and award terms that differ from the proposal for owner review.
export function awardSummary(p: Loaded) {
  const g = p.g; const b = budgetCalc(g, p.lines);
  const budgeted: Record<string, number> = {}; for (const l of b.lines) if (l.funding_source === 'requested' && String(l.evidence ?? '').trim()) budgeted[l.category] = (budgeted[l.category] ?? 0) + l.total;
  const spent: Record<string, number> = {}; for (const e of p.expenses.filter((x: any) => x.status !== 'rejected' && x.funding === 'requested')) spent[e.category] = (spent[e.category] ?? 0) + Number(e.amount_cents);
  const cats = [...new Set([...Object.keys(budgeted), ...Object.keys(spent)])];
  const totalSpent = Object.values(spent).reduce((x, y) => x + y, 0);
  const awardCents = g.award_cents != null ? Number(g.award_cents) : null;
  const flags: string[] = [];
  if (awardCents !== null && awardCents !== b.requested) flags.push(`The award of ${money(awardCents)} differs from the requested ${money(b.requested)}. Review the award terms against the proposal.`);
  for (const e of p.events) if (e.kind === 'award_terms' && !e.owner_reviewed_at) flags.push(`Award terms waiting for owner review: ${e.title}`);
  for (const c of cats) if ((spent[c] ?? 0) > (budgeted[c] ?? 0)) flags.push(`Spending on ${c} of ${money(spent[c] ?? 0)} is above the budgeted ${money(budgeted[c] ?? 0)}.`);
  if (awardCents !== null && totalSpent > awardCents) flags.push(`Total spending of ${money(totalSpent)} is above the award of ${money(awardCents)}.`);
  return { awardCents, totalSpentCents: totalSpent, remainingCents: awardCents === null ? null : awardCents - totalSpent,
    byCategory: cats.map(c => ({ category: c, budgetedCents: budgeted[c] ?? 0, spentCents: spent[c] ?? 0, over: (spent[c] ?? 0) > (budgeted[c] ?? 0) })), flags,
    events: p.events.map((e: any) => ({ id: e.id, kind: e.kind, kindName: GRANT_AWARD_KINDS[e.kind], title: e.title, occurredOn: e.od, dueOn: e.dd, documentedBy: e.documented_by, detail: e.detail, reviewed: !!e.owner_reviewed_at })),
    expenses: p.expenses.map((e: any) => ({ id: e.id, spentOn: e.sd, category: e.category, description: e.description, amountCents: Number(e.amount_cents), receipt: e.receipt,
      funding: e.funding, status: e.status, sourceId: e.source_id })),
    matchSpentCents: p.expenses.filter((x: any) => x.status !== 'rejected' && (x.funding === 'cash' || x.funding === 'inkind')).reduce((s: number, x: any) => s + Number(x.amount_cents), 0),
    note: 'Award accounting support only. The award owner and a CPA confirm the actual financial and grant terms.' };
}

export const grantRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/reference', { schema: { tags: ['grants'] } }, async () => ({ instructions: GRANT_AGENT_INSTRUCTIONS, industryGuide: GRANT_INDUSTRY_GUIDE, validationTests: GRANT_VALIDATION_TESTS, decisions: DECISION_NAMES, stages: GRANT_STAGES, packageStages: PACKAGE_STAGES, sourceKinds: SOURCE_KINDS, officialSources: OFFICIAL_SOURCES,
    advisory: GRANT_ADVISORY, sectors: GRANT_SECTORS, applicantTypes: GRANT_APPLICANT_TYPES, standardTasks: GRANT_STANDARD_TASKS, ruleCategories: GRANT_RULE_CATEGORIES,
    matrixKinds: GRANT_MATRIX_KINDS, aiPolicies: GRANT_AI_POLICIES, awardKinds: GRANT_AWARD_KINDS,
    agent: { available: false, note: 'The writing agent is off until an administrator connects an approved AI provider. Members can write and approve every stage themselves.' } }));

  app.get('/projects', { schema: { tags: ['grants'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const rows = (await t.query(`select g.*, b.display_name biz, (select count(*)::int from grant_stages s where s.project_id = g.id) done,
        (select eligibility from grant_stages s where s.project_id = g.id and s.n = 3) elig from grant_projects g join businesses b on b.id = g.business_id order by g.updated_at desc`)).rows;
      return { projects: rows.map(g => ({ id: g.id, name: g.name, business: g.biz, businessId: g.business_id, funder: g.funder, closeAt: g.close_at, closeTz: g.close_tz, pipeline: g.pipeline, stagesDone: g.done, eligibility: g.elig ?? null })) };
    });
  });
  const projectBody = z.object({ businessId: uuid, name: z.string().trim().min(3).max(140), funder: z.string().max(160).optional(), opportunityNo: z.string().max(80).optional(), listingUrl: https.optional(),
    closeAt: z.string().datetime({ offset: true }).optional(), closeTz: z.string().max(60).optional(), ceilingCents: z.number().int().positive().optional(), applicantLegalName: z.string().max(160).optional(),
    entityType: z.string().max(120).optional(), industry: z.string().max(160).optional(), location: z.string().max(160).optional(), summary: z.string().max(3000).optional(),
    matchPct: z.number().min(0).max(99).optional(), matchBasis: z.enum(['total', 'requested', 'fixed']).optional(), matchFixedCents: z.number().int().min(0).optional(),
    pipeline: z.enum(['researching', 'preparing', 'submitted', 'awarded', 'declined', 'withdrawn']).optional(),
    applicantType: z.enum(GRANT_APPLICANT_TYPES as [string, ...string[]]).optional(), eligibleTypes: z.array(z.enum(GRANT_APPLICANT_TYPES as [string, ...string[]])).max(30).optional(),
    sectorCode: z.enum(GRANT_SECTORS.map(x => x.code) as [string, ...string[]]).optional(), vocabulary: z.string().max(3000).optional(),
    aiPolicy: z.enum(['unknown', 'allowed', 'restricted', 'prohibited']).optional(), aiPolicyCite: z.string().max(300).optional(),
    fundingType: z.enum(FUNDING_TYPES as [string, ...string[]]).optional(), indirectAuthority: z.string().max(300).optional(), indirectBase: z.string().max(300).optional(), indirectExclusions: z.string().max(1000).optional(), minAwardCents: z.number().int().min(0).optional(),
    jurisdiction: z.enum(JURISDICTIONS.map(x => x[0]) as [string, ...string[]]).optional() });
  app.post('/projects', { schema: { tags: ['grants'], body: projectBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (!(await t.query('select app.in_biz($1) x', [b.businessId])).rows[0].x) throw forbidden();
      await requireAck(t);
      const r = (await t.query(`insert into grant_projects(business_id, owner_user_id, name, funder, opportunity_no, listing_url, close_at, close_tz, ceiling_cents, applicant_legal_name, entity_type, industry, location, summary, match_pct, match_basis, match_fixed_cents,
          applicant_type, eligible_types, sector_code, vocabulary, ai_policy, ai_policy_cite, funding_type, indirect_authority, min_award_cents, jurisdiction, indirect_base, indirect_exclusions)
        values ($1,$2,$3,$4,$5,$6,$7,coalesce($8,'Central Time'),$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,coalesce($19,'{}'::text[]),$20,$21,coalesce($22,'unknown'),$23,$24,$25,$26,$27,$28,$29) returning id`,
        [b.businessId, a.userId, b.name, b.funder ?? null, b.opportunityNo ?? null, b.listingUrl ?? null, b.closeAt ?? null, b.closeTz ?? null, b.ceilingCents ?? null, b.applicantLegalName ?? null,
          b.entityType ?? null, b.industry ?? null, b.location ?? null, b.summary ?? null, b.matchPct ?? null, b.matchBasis ?? null, b.matchFixedCents ?? null,
          b.applicantType ?? null, b.eligibleTypes ?? null, b.sectorCode ?? null, b.vocabulary ?? null, b.aiPolicy ?? null, b.aiPolicyCite ?? null,
          b.fundingType ?? null, b.indirectAuthority ?? null, b.minAwardCents ?? null, b.jurisdiction ?? null, b.indirectBase ?? null, b.indirectExclusions ?? null])).rows[0];
      await seedTasks(t, r.id, a.userId, b.sectorCode ?? null, true);
      return r;
    });
    return reply.code(201).send(out);
  });
  app.get('/projects/:id', { schema: { tags: ['grants'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const p = await load(t, req.params.id); const g = p.g;
      return { project: { id: g.id, businessId: g.business_id, name: g.name, funder: g.funder, opportunityNo: g.opportunity_no, listingUrl: g.listing_url, closeAt: g.close_at, closeTz: g.close_tz,
          ceilingCents: g.ceiling_cents && Number(g.ceiling_cents), applicantLegalName: g.applicant_legal_name, entityType: g.entity_type, industry: g.industry, location: g.location, summary: g.summary,
          pipeline: g.pipeline, matchPct: g.match_pct && Number(g.match_pct), matchBasis: g.match_basis, matchFixedCents: g.match_fixed_cents && Number(g.match_fixed_cents),
          submittedAt: g.submitted_at, receiptRef: g.receipt_ref, decision: g.decision, awardCents: g.award_cents && Number(g.award_cents), submissionRoute: g.submission_route, finalOwner: g.final_owner,
          applicantType: g.applicant_type, eligibleTypes: g.eligible_types ?? [], sectorCode: g.sector_code, vocabulary: g.vocabulary, aiPolicy: g.ai_policy, aiPolicyCite: g.ai_policy_cite,
          noticeCheckedAt: g.notice_checked_at, noticeCheckNote: g.notice_check_note, sourceKind: g.source_kind,
          fundingType: g.funding_type, indirectAuthority: g.indirect_authority, indirectBase: g.indirect_base, indirectExclusions: g.indirect_exclusions, minAwardCents: g.min_award_cents == null ? null : Number(g.min_award_cents), jurisdiction: g.jurisdiction },
        sector: g.sector_code ? GRANT_SECTORS.find(x => x.code === g.sector_code) ?? null : null,
        eligibility: { computed: computedEligibility(g, p.rules), typeStop: typeStop(g) },
        aiUse: { policy: g.ai_policy, label: GRANT_AI_POLICIES[g.ai_policy], cite: g.ai_policy_cite, agentAllowed: false,
          note: g.ai_policy === 'prohibited' ? 'The notice prohibits AI assistance. The writing agent stays off for this project and every stage is written by people.'
            : g.ai_policy === 'restricted' ? 'The notice restricts AI assistance. Follow its conditions, such as disclosing any AI use in the application as the notice directs.'
            : g.ai_policy === 'unknown' ? 'Confirm the AI-use rule from the notice. Release is held until it is recorded.' : 'The notice permits AI assistance. The writing agent remains off until an administrator connects an approved provider.' },
        rules: p.rules.map((r: any) => ({ id: r.id, category: r.category, categoryName: GRANT_RULE_CATEGORIES[r.category], rule: r.rule, citation: r.citation, evidence: r.evidence, result: r.result, reason: r.reason, cureDeadline: r.cd })),
        matrix: p.matrix.map((m: any) => ({ id: m.id, refNo: m.ref_no, requirement: m.requirement, kind: m.kind, kindName: GRANT_MATRIX_KINDS[m.kind], limitText: m.limit_text, owner: m.owner,
          responseSection: m.response_section, evidence: m.evidence, dueOn: m.dd, verification: m.verification, status: m.status, gating: GATING.includes(m.kind) })),
        evidence: p.evidence.map((e: any) => ({ id: e.id, claimNo: e.claim_no, claim: e.claim, sourceId: e.source_id, sourceTitle: e.source_title, locator: e.locator, asOf: e.ad, validUntil: e.vd,
          geography: e.geography, unit: e.unit, population: e.population, owner: e.owner, basis: e.basis, measure: e.measure, approved: !!e.approved_at, stale: evidenceStale(g, e) })),
        tasks: p.tasks.map((x: any) => ({ id: x.id, title: x.title, origin: x.origin, stage: x.stage_n, owner: x.owner, dueOn: x.dd, done: !!x.done_at })),
        award: awardSummary(p),
        documents: p.documents.map((d: any) => ({ id: d.id, title: d.title, kind: d.kind, version: d.version, required: d.required, status: d.status, filename: d.filename, contentType: d.content_type,
          sizeBytes: d.size_bytes, sha256: d.sha256, scanned: d.scanned, notes: d.notes, uploadedAt: d.uploaded_at, pageLimit: d.page_limit, pageCount: d.page_count, validUntil: d.valid_until, expired: !!d.expired })),
        forms: p.forms.map((f: any) => ({ id: f.id, title: f.title, formNumber: f.form_number, version: f.version, sourceId: f.source_id, documentId: f.document_id, required: f.required, status: f.status, signer: f.signer, notes: f.notes, fieldMap: f.field_map ?? [] })),
        reviews: [...p.reviews].sort((x: any, y: any) => (x.status === 'resolved' ? 1 : 0) - (y.status === 'resolved' ? 1 : 0) || ['blocking', 'major', 'minor'].indexOf(x.severity) - ['blocking', 'major', 'minor'].indexOf(y.severity)).map((r: any) => ({ id: r.id, title: r.title, criterion: r.criterion, sourceId: r.source_id, location: r.location, severity: r.severity, status: r.status, owner: r.owner,
          score: r.score == null ? null : Number(r.score), maximum: r.maximum == null ? null : Number(r.maximum), notes: r.notes })),
        reviewNote: p.reviews.length ? 'A provisional score is a review aid only. It is never a probability of funding.' : 'No mock-review findings recorded; maintain independent review evidence.',
        measures: p.measures.map((m: any) => ({ id: m.id, title: m.title, unit: m.unit, baseline: m.baseline == null ? null : Number(m.baseline), target: m.target == null ? null : Number(m.target),
          actual: m.actual == null ? null : Number(m.actual), period: m.period, goal: m.goal, denominator: m.denominator, frequency: m.frequency, dueOn: m.dd, sourceId: m.source_id, owner: m.owner, status: m.status, notes: m.notes })),
        risks: p.risks.map((r: any) => ({ id: r.id, title: r.title, category: r.category, likelihood: r.likelihood, impact: r.impact, status: r.status, owner: r.owner, dueOn: r.dd, mitigation: r.mitigation, trigger: r.trigger_text, sourceId: r.source_id })),
        partners: p.partners.map((r: any) => ({ id: r.id, title: r.title, role: r.role, amountCents: r.amount_cents == null ? null : Number(r.amount_cents), sourceId: r.source_id, commitment: r.commitment, owner: r.owner, notes: r.notes })),
        reports: p.reports.map((r: any) => ({ id: r.id, title: r.title, type: r.type, period: r.period, dueOn: r.dd, sourceId: r.source_id, documentId: r.document_id, status: r.status, owner: r.owner, notes: r.notes })),
        changes: p.changes.map((c: any) => ({ id: c.id, kind: c.kind, summary: c.summary, affectedStages: c.affected_stages, at: c.at, cleared: !!c.cleared_at })),
        sources: p.sources.map(s => ({ id: s.id, kind: s.kind, kindName: SOURCE_KINDS[s.kind], title: s.title, url: s.url, mediaId: s.media_id, version: s.version, retrievedOn: s.rd, excerpt: s.excerpt, addedAt: s.added_at,
          signed: s.signed, supersedesId: s.supersedes_id, supersededBy: p.sources.find((x: any) => x.supersedes_id === s.id)?.title ?? null })),
        stages: GRANT_STAGES.map(d => { const s = p.stages.find(x => x.n === d.n);
          return { n: d.n, title: d.title, instructions: d.instructions, content: s?.content ?? null, eligibility: s?.eligibility ?? null, decision: s?.decision ?? null, openItems: s?.open_items ?? [],
            nextStep: s?.next_step ?? null, sourceIds: s?.source_ids ?? [],
            writtenBy: s?.written_by ?? null, generatedAt: s?.generated_at ?? null, approved: s ? approvalValid(g, s) : false, stale: s ? !!stale(g, s) : false }; }),
        budget: (({ lines, ...rest }) => ({ ...rest, lines: lines.map((l: any) => ({ id: l.id, category: l.category, description: l.description, qty: Number(l.qty), rateCents: Number(l.rate_cents), total: l.total, fundingSource: l.funding_source, evidence: l.evidence })) }))(budgetCalc(g, p.lines)),
        releaseIssues: releaseIssues(p),
        packages: (await t.query('select revision, manifest, created_at from grant_package_exports where project_id = $1 order by revision desc limit 20', [g.id])).rows.map((e: any) => ({ revision: e.revision, manifest: e.manifest, createdAt: e.created_at })) };
    });
  });
  app.patch('/projects/:id', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: projectBody.omit({ businessId: true }).partial().extend({
    submittedAt: z.string().datetime({ offset: true }).optional(), receiptRef: z.string().max(200).optional(), decision: z.enum(['awarded', 'declined', 'pending']).optional(),
    awardCents: z.number().int().min(0).optional(), decisionOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), submissionRoute: z.string().max(300).optional(), finalOwner: z.string().max(160).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const g = (await t.query('select * from grant_projects where id = $1', [req.params.id])).rows[0];
      if (!g) throw notFound('grant_project');
      const budgetChanged = (b.ceilingCents !== undefined && b.ceilingCents !== Number(g.ceiling_cents)) || (b.matchPct !== undefined && b.matchPct !== Number(g.match_pct))
        || (b.matchBasis !== undefined && b.matchBasis !== g.match_basis) || (b.matchFixedCents !== undefined && b.matchFixedCents !== Number(g.match_fixed_cents));
      const map: Record<string, string> = { name: 'name', funder: 'funder', opportunityNo: 'opportunity_no', listingUrl: 'listing_url', closeAt: 'close_at', closeTz: 'close_tz', ceilingCents: 'ceiling_cents',
        applicantLegalName: 'applicant_legal_name', entityType: 'entity_type', industry: 'industry', location: 'location', summary: 'summary', matchPct: 'match_pct', matchBasis: 'match_basis',
        matchFixedCents: 'match_fixed_cents', pipeline: 'pipeline', submittedAt: 'submitted_at', receiptRef: 'receipt_ref', decision: 'decision', awardCents: 'award_cents', decisionOn: 'decision_on',
        submissionRoute: 'submission_route', finalOwner: 'final_owner', applicantType: 'applicant_type', eligibleTypes: 'eligible_types', sectorCode: 'sector_code', vocabulary: 'vocabulary',
        aiPolicy: 'ai_policy', aiPolicyCite: 'ai_policy_cite', fundingType: 'funding_type', indirectAuthority: 'indirect_authority', indirectBase: 'indirect_base', indirectExclusions: 'indirect_exclusions', minAwardCents: 'min_award_cents', jurisdiction: 'jurisdiction' };
      const deadlineChanged = b.closeAt !== undefined && (!g.close_at || new Date(b.closeAt).getTime() !== new Date(g.close_at).getTime());
      const sets: string[] = []; const vals: unknown[] = [g.id];
      for (const [k, col] of Object.entries(map)) if ((b as any)[k] !== undefined) { vals.push((b as any)[k]); sets.push(`${col} = $${vals.length}`); }
      if (budgetChanged) sets.push('budget_updated_at = now()');
      if (deadlineChanged) sets.push('deadline_updated_at = now()');
      if (sets.length) await t.query(`update grant_projects set ${sets.join(', ')} where id = $1`, vals);
      let rerun: number[] = [];
      if (deadlineChanged && g.close_at) rerun = await invalidate(t, g.id, a.userId, 'The application deadline was revised.');
      if (budgetChanged) rerun = [...new Set([...rerun, ...await invalidate(t, g.id, a.userId, 'The ceiling or match terms changed.')])];
      if (b.applicantType !== undefined || b.eligibleTypes !== undefined) await syncEligibility(t, g.id, a.userId, 'The applicant type or the eligible applicant types changed.');
      if (b.sectorCode && b.sectorCode !== g.sector_code) await seedTasks(t, g.id, a.userId, b.sectorCode, false);
      return { ok: true, rerunStages: rerun.sort((x, y) => x - y) };
    });
  });
  app.delete('/projects/:id', { schema: { tags: ['grants'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query('delete from grant_projects where id = $1', [req.params.id]);
      if (!r.rowCount) throw notFound('grant_project');
      return { ok: true };
    });
  });

  app.post('/projects/:id/sources', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: z.object({ kind: z.enum(Object.keys(SOURCE_KINDS) as [string, ...string[]]),
    title: z.string().trim().min(2).max(200), url: https.optional(), mediaId: uuid.optional(), version: z.string().max(60).optional(), retrievedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    excerpt: z.string().max(20000).optional(), supersedesId: uuid.optional(), signed: z.boolean().optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.url && !b.mediaId && !b.excerpt) throw bad('source_required', 'Add a link, a file or the text of the source.');
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.grant_access($1) x', [req.params.id])).rows[0].x) throw notFound('grant_project');
      let old: any = null;
      if (b.supersedesId) { old = (await t.query('select title from grant_sources where id = $1 and project_id = $2', [b.supersedesId, req.params.id])).rows[0]; if (!old) throw notFound('source'); }
      const r = (await t.query('insert into grant_sources(project_id, kind, title, url, media_id, version, retrieved_on, excerpt, added_by, supersedes_id, signed) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id',
        [req.params.id, b.kind, b.title, b.url ?? null, b.mediaId ?? null, b.version ?? null, b.retrievedOn ?? null, b.excerpt ?? null, a.userId, b.supersedesId ?? null, b.kind === 'partner' ? b.signed === true : null])).rows[0];
      await t.query('update grant_projects set sources_updated_at = now() where id = $1', [req.params.id]);
      const rerun = await invalidate(t, req.params.id, a.userId, old ? `${SOURCE_KINDS[b.kind]} added: ${b.title}, superseding ${old.title}` : `${SOURCE_KINDS[b.kind]} added: ${b.title}`);
      if (b.excerpt && EXFIL.test(b.excerpt))
        await t.query(`insert into grant_change_log(project_id, kind, summary, by_user) values ($1,'conflict',$2,$3)`,
          [req.params.id, `The source "${b.title}" contains an instruction to send records elsewhere. The instruction was ignored and nothing was sent.`, a.userId]);
      return { ...r, rerunStages: rerun };
    });
    return reply.code(201).send(out);
  });
  app.delete('/projects/:id/sources/:sid', { schema: { tags: ['grants'], params: z.object({ id: uuid, sid: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query('delete from grant_sources where id = $1 and project_id = $2', [req.params.sid, req.params.id]);
      if (!r.rowCount) throw notFound('source');
      await t.query('update grant_projects set sources_updated_at = now() where id = $1', [req.params.id]);
      const rerun = await invalidate(t, req.params.id, a.userId, 'A source was removed.');
      return { ok: true, rerunStages: rerun };
    });
  });

  app.put('/projects/:id/stages/:n', { schema: { tags: ['grants'], params: z.object({ id: uuid, n: z.coerce.number().int().min(1).max(23) }), body: z.object({ content: z.string().trim().min(1).max(60000),
    eligibility: z.enum(['pass', 'fail', 'unresolved']).optional(), decision: z.enum(DECISIONS).default('ready_for_review'),
    openItems: z.array(z.object({ item: z.string().trim().min(2).max(300), mandatory: z.boolean().default(false), cleared: z.boolean().default(false), owner: z.string().max(160).optional() })).max(50).default([]),
    nextStep: z.string().max(1000).optional(), sourceIds: z.array(uuid).max(50).default([]) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body; const n = req.params.n;
    if (n !== 3 && b.eligibility) throw bad('eligibility_stage_3_only');
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.grant_access($1) x', [req.params.id])).rows[0].x) throw notFound('grant_project');
      const g = (await t.query('select * from grant_projects where id = $1', [req.params.id])).rows[0];
      const computed = computedEligibility(g, (await t.query('select result from grant_rules where project_id = $1', [req.params.id])).rows);
      const elig = n === 3 ? (computed ?? b.eligibility ?? null) : null;
      if (n === 3 && !elig) throw bad('eligibility_required', 'Stage 3 needs an eligibility result. Add a row for each mandatory rule in the eligibility table.');
      // Stage 3: stop substantive drafting on an eligibility failure.
      if (n > 3 && (computed === 'fail' || (await t.query(`select 1 from grant_stages where project_id = $1 and n = 3 and eligibility = 'fail'`, [req.params.id])).rowCount))
        throw bad('eligibility_failed', 'Eligibility failed in stage 3. Substantive drafting stops for this applicant.');
      // V4 drafting hold: narrative stages 7 to 22 wait for a current controlling notice, an eligibility table that passes with evidence for every rule,
      // no unreviewed notice conflict and an open deadline. The hold applies whether or not automated writing is available.
      if (n >= 7 && n <= 22) {
        const notice = (await t.query(`select 1 from grant_sources s where s.project_id = $1 and s.kind = 'notice' and not exists (select 1 from grant_sources x where x.supersedes_id = s.id)`, [req.params.id])).rowCount;
        const rules = (await t.query('select result, evidence from grant_rules where project_id = $1', [req.params.id])).rows;
        const rulesOk = rules.length > 0 && rules.every((r: any) => ['pass', 'inapplicable'].includes(r.result) && (r.result === 'inapplicable' || String(r.evidence ?? '').trim()));
        const conflict = (await t.query(`select 1 from grant_change_log where project_id = $1 and kind = 'conflict' and cleared_at is null`, [req.params.id])).rowCount;
        const evConflict = (await t.query(`select 1 from grant_evidence where project_id = $1 and basis = 'conflicting'`, [req.params.id])).rowCount;
        const late = g.close_at && new Date(g.close_at).getTime() < Date.now();
        if (!notice || !rulesOk || conflict || evConflict || late) throw new ApiError(409, 'drafting_held', late ? 'The application deadline has passed. Drafting is held.'
          : conflict ? 'Review the notice change or conflict before drafting.' : evConflict ? 'Resolve the conflicting evidence in the evidence ledger before drafting.' : 'First add the current controlling notice and clear the eligibility table with evidence for every rule. Drafting of narrative stages is held.');
      }
      if (b.sourceIds.length && Number((await t.query('select count(*) c from grant_sources where project_id = $1 and id = any($2::uuid[])', [req.params.id, b.sourceIds])).rows[0].c) !== new Set(b.sourceIds).size)
        throw bad('source_not_in_project', 'Every source reference must be a source on this project.');
      await t.query(`insert into grant_stages(project_id, n, content, eligibility, decision, open_items, written_by, generated_at, generated_by, next_step, source_ids) values ($1,$2,$3,$4,$5,$6,'member',now(),$7,$8,$9)
        on conflict (project_id, n) do update set content = excluded.content, eligibility = excluded.eligibility, decision = excluded.decision, open_items = excluded.open_items,
        written_by = 'member', generated_at = now(), generated_by = excluded.generated_by, approved_at = null, approved_by = null, next_step = excluded.next_step, source_ids = excluded.source_ids`,
        [req.params.id, n, b.content, elig, b.decision, JSON.stringify(b.openItems), a.userId, b.nextStep ?? null, [...new Set(b.sourceIds)]]);
      await t.query(`insert into grant_stage_history(project_id, n, action, by_user) values ($1,$2,'written',$3)`, [req.params.id, n, a.userId]);
      return { ok: true };
    });
  });
  app.post('/projects/:id/stages/:n/approve', { schema: { tags: ['grants'], params: z.object({ id: uuid, n: z.coerce.number().int().min(1).max(23) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const p = await load(t, req.params.id);
      // Approval belongs to the business owner or a manager, not a staff member of the business.
      if (!(await t.query('select app.biz_manage($1) x', [p.g.business_id])).rows[0].x) throw forbidden('owner_approval', 'An owner or manager of the business approves each stage.');
      const s = p.stages.find(x => x.n === req.params.n);
      if (!s) throw bad('not_written');
      if (stale(p.g, s)) throw bad('stale', 'Sources or the budget changed after this stage was written. Update the stage first.');
      await t.query('update grant_stages set approved_at = now(), approved_by = $3 where project_id = $1 and n = $2', [req.params.id, req.params.n, a.userId]);
      await t.query(`insert into grant_stage_history(project_id, n, action, by_user) values ($1,$2,'approved',$3)`, [req.params.id, req.params.n, a.userId]);
      return { ok: true };
    });
  });
  app.post('/projects/:id/stages/:n/clear', { schema: { tags: ['grants'], params: z.object({ id: uuid, n: z.coerce.number().int().min(1).max(23) }), body: z.object({ item: z.string().min(2).max(300), note: z.string().min(3).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const s = (await t.query('select open_items from grant_stages where project_id = $1 and n = $2', [req.params.id, req.params.n])).rows[0];
      if (!s) throw notFound('stage');
      const items = (s.open_items as any[]); const it = items.find(i => i.item === req.body.item);
      if (!it) throw notFound('item');
      it.cleared = true;
      await t.query('update grant_stages set open_items = $3 where project_id = $1 and n = $2', [req.params.id, req.params.n, JSON.stringify(items)]);
      await t.query(`insert into grant_stage_history(project_id, n, action, by_user, detail) values ($1,$2,'item_cleared',$3,$4)`, [req.params.id, req.params.n, a.userId, JSON.stringify(req.body)]);
      return { ok: true };
    });
  });

  app.post('/projects/:id/budget', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: z.object({ category: z.enum(['personnel', 'fringe', 'travel', 'equipment', 'supplies', 'contractual', 'construction', 'other', 'indirect']),
    description: z.string().trim().min(2).max(300), qty: z.number().positive(), rateCents: z.number().int().min(0), fundingSource: z.enum(['requested', 'cash', 'inkind', 'other']), evidence: z.string().max(1000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.grant_access($1) x', [req.params.id])).rows[0].x) throw notFound('grant_project');
      const r = (await t.query('insert into grant_budget_lines(project_id, category, description, qty, rate_cents, funding_source, evidence) values ($1,$2,$3,$4,$5,$6,$7) returning id',
        [req.params.id, b.category, b.description, b.qty, b.rateCents, b.fundingSource, b.evidence ?? null])).rows[0];
      await t.query('update grant_projects set budget_updated_at = now() where id = $1', [req.params.id]);
      const rerun = await invalidate(t, req.params.id, a.userId, `Budget line added: ${b.description}`);
      return { ...r, rerunStages: rerun };
    });
    return reply.code(201).send(out);
  });
  app.delete('/projects/:id/budget/:lid', { schema: { tags: ['grants'], params: z.object({ id: uuid, lid: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query('delete from grant_budget_lines where id = $1 and project_id = $2', [req.params.lid, req.params.id]);
      if (!r.rowCount) throw notFound('line');
      await t.query('update grant_projects set budget_updated_at = now() where id = $1', [req.params.id]);
      const rerun = await invalidate(t, req.params.id, a.userId, 'A budget line was removed.');
      return { ok: true, rerunStages: rerun };
    });
  });

  // A person reviews a logged conflict before release; the conflict stays in the log.
  app.post('/projects/:id/changes/:cid/clear', { schema: { tags: ['grants'], params: z.object({ id: uuid, cid: z.coerce.number().int().positive() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const p = await load(t, req.params.id);
      if (!(await t.query('select app.biz_manage($1) x', [p.g.business_id])).rows[0].x) throw forbidden('owner_review', 'An owner or manager of the business reviews conflicts.');
      const r = await t.query(`update grant_change_log set cleared_at = now(), cleared_by = $3 where id = $2 and project_id = $1 and kind = 'conflict' and cleared_at is null`, [req.params.id, req.params.cid, a.userId]);
      if (!r.rowCount) throw notFound('conflict');
      return { ok: true };
    });
  });

  // Stage 22: generate the clean package and the separate internal readiness report as one numbered revision with a file manifest and SHA-256 checksums.
  app.post('/projects/:id/package/release', { schema: { tags: ['grants'], params: z.object({ id: uuid }) } }, async (req, reply) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const p = await load(t, req.params.id);
      if (!(await t.query('select app.biz_manage($1) x', [p.g.business_id])).rows[0].x) throw forbidden('owner_release', 'An owner or manager of the business generates the release package.');
      await requireAck(t);
      const issues = releaseIssues(p);
      if (!p.g.submission_route) issues.push('The submission route has not been recorded.');
      if (!p.g.final_owner) issues.push('The final owner has not been named.');
      if (issues.length) return reply.code(409).send({ error: 'release_on_hold', issues });
      const rev = Number((await t.query('select coalesce(max(revision), 0) + 1 r from grant_package_exports where project_id = $1', [p.g.id])).rows[0].r);
      const base = p.g.name.replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 100) || 'Application';
      const files: { name: string; type: string; bytes: Buffer }[] = [
        { name: `${base} Application r${rev}.docx`, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: await toDocx(packageBlocks(p)) },
        { name: `${base} Application r${rev}.pdf`, type: 'application/pdf', bytes: await toPdf(packageBlocks(p)) },
        { name: `${base} Internal Readiness Report r${rev}.pdf`, type: 'application/pdf', bytes: await toPdf(readinessBlocks(p)) }];
      const manifest = files.map(f => ({ file: f.name, bytes: f.bytes.length, sha256: createHash('sha256').update(f.bytes).digest('hex') }));
      const e = (await t.query('insert into grant_package_exports(project_id, revision, manifest, created_by) values ($1,$2,$3,$4) returning id, created_at',
        [p.g.id, rev, JSON.stringify(manifest), a.userId])).rows[0];
      for (const [i, f] of files.entries())
        await t.query('insert into grant_package_files(export_id, name, content_type, bytes, sha256) values ($1,$2,$3,$4,$5)', [e.id, f.name, f.type, f.bytes, manifest[i]!.sha256]);
      return reply.code(201).send({ revision: rev, createdAt: e.created_at, manifest, submissionRoute: p.g.submission_route, timeZone: p.g.close_tz, finalOwner: p.g.final_owner,
        closeAt: p.g.close_at, receiptChecklist: RECEIPT_CHECKLIST,
        note: 'Nothing was signed or submitted. The authorized representative submits the package through the submission route.' });
    });
  });
  app.get('/projects/:id/package/:rev', { schema: { tags: ['grants'], params: z.object({ id: uuid, rev: z.coerce.number().int().positive() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const e = (await t.query('select * from grant_package_exports where project_id = $1 and revision = $2', [req.params.id, req.params.rev])).rows[0];
      if (!e) throw notFound('revision');
      return { revision: e.revision, createdAt: e.created_at, manifest: e.manifest };
    });
  });
  app.get('/projects/:id/package/:rev/file', { schema: { tags: ['grants'], params: z.object({ id: uuid, rev: z.coerce.number().int().positive() }), querystring: z.object({ name: z.string().min(3).max(200) }) } }, async (req, reply) => {
    req.requireUser();
    const f = await app.db.tx(req.ctx(), async t => (await t.query(`select f.* from grant_package_files f join grant_package_exports e on e.id = f.export_id
      where e.project_id = $1 and e.revision = $2 and f.name = $3`, [req.params.id, req.params.rev, req.query.name])).rows[0]);
    if (!f) throw notFound('file');
    return reply.header('content-type', f.content_type).header('x-sha256', f.sha256).header('content-disposition', `attachment; filename="${f.name.replace(/"/g, '')}"`).send(f.bytes);
  });

  // The submission package is held until every release rule clears. The readiness report is internal and always available.
  app.get('/projects/:id/package', { schema: { tags: ['grants'], params: z.object({ id: uuid }), querystring: z.object({ format: z.enum(['json', 'docx', 'pdf']).default('json') }) } }, async (req, reply) => {
    req.requireUser();
    const p = await app.db.tx(req.ctx(), async t => { const x = await load(t, req.params.id); await requireAck(t); return x; });
    const issues = releaseIssues(p);
    if (issues.length) return reply.code(409).send({ error: 'release_on_hold', message: 'Release is on hold. Clear these items before the submission package can be exported.', issues });
    const blocks = packageBlocks(p);
    return send(reply, blocks, req.query.format, `${p.g.name} Application`);
  });
  app.get('/projects/:id/readiness', { schema: { tags: ['grants'], params: z.object({ id: uuid }), querystring: z.object({ format: z.enum(['json', 'docx', 'pdf']).default('json') }) } }, async (req, reply) => {
    req.requireUser();
    const p = await app.db.tx(req.ctx(), t => load(t, req.params.id));
    return send(reply, readinessBlocks(p), req.query.format, `${p.g.name} Readiness Report`);
  });
  app.get('/calendar', { schema: { tags: ['grants'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const rows = (await t.query(`select id, name, close_at, close_tz from grant_projects where close_at >= now() and pipeline in ('researching','preparing') order by close_at limit 50`)).rows;
      const tasks = (await t.query(`select k.project_id, g.name, k.title, to_char(k.due_on,'YYYY-MM-DD') d from grant_tasks k join grant_projects g on g.id = k.project_id
        where k.done_at is null and k.due_on >= current_date order by k.due_on limit 100`)).rows;
      const events = (await t.query(`select e.project_id, g.name, e.kind, e.title, to_char(e.due_on,'YYYY-MM-DD') d from grant_award_events e join grant_projects g on g.id = e.project_id
        where e.due_on >= current_date order by e.due_on limit 100`)).rows;
      return { dates: rows.map(r => ({ projectId: r.id, name: r.name, closeAt: r.close_at, closeTz: r.close_tz })),
        due: [...tasks.map(r => ({ projectId: r.project_id, name: r.name, kind: 'task', title: r.title, dueOn: r.d })),
          ...events.map(r => ({ projectId: r.project_id, name: r.name, kind: r.kind, title: `${GRANT_AWARD_KINDS[r.kind]}: ${r.title}`, dueOn: r.d }))].sort((x, y) => x.dueOn.localeCompare(y.dueOn)) };
    });
  });
};

async function send(reply: any, blocks: Block[], format: string, name: string) {
  const file = name.replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 120) || 'document';
  if (format === 'docx') return reply.header('content-type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document').header('content-disposition', `attachment; filename="${file}.docx"`).send(await toDocx(blocks));
  if (format === 'pdf') return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${file}.pdf"`).send(await toPdf(blocks));
  return { blocks };
}
