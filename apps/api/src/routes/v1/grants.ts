import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { requireActiveMember } from '../../lib/guard.js';
import { createHash } from 'node:crypto';
import { GRANT_STAGES, PACKAGE_STAGES, SOURCE_KINDS, OFFICIAL_SOURCES, GRANT_AGENT_INSTRUCTIONS, GRANT_INDUSTRY_GUIDE, GRANT_VALIDATION_TESTS } from '../../lib/grants-data.js';
import { toDocx, toPdf, type Block } from '../../lib/docexport.js';
import type { Tx } from '../../db.js';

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
const money = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function load(t: Tx, id: string) {
  const g = (await t.query('select * from grant_projects where id = $1', [id])).rows[0];
  if (!g) throw notFound('grant_project');
  const sources = (await t.query(`select *, to_char(retrieved_on,'YYYY-MM-DD') rd from grant_sources where project_id = $1 order by added_at`, [id])).rows;
  const stages = (await t.query('select * from grant_stages where project_id = $1 order by n', [id])).rows;
  const lines = (await t.query('select * from grant_budget_lines where project_id = $1 order by added_at', [id])).rows;
  const changes = (await t.query('select * from grant_change_log where project_id = $1 order by at desc, id desc limit 200', [id])).rows;
  const conflicts = changes.filter((c: any) => c.kind === 'conflict' && !c.cleared_at);
  return { g, sources, stages, lines, changes, conflicts };
}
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

export function releaseIssues(p: { g: any; sources: any[]; stages: any[]; lines: any[]; conflicts?: any[] }) {
  const { g, sources, stages } = p; const out: string[] = [];
  for (const c of (p.conflicts ?? [])) out.push(`Conflict needs human review: ${c.summary}`);
  const st = (n: number) => stages.find(s => s.n === n);
  if (!sources.some(s => s.kind === 'notice')) out.push('The controlling funding notice has not been added.');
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
function readinessBlocks(p: { g: any; sources: any[]; stages: any[]; lines: any[]; changes?: any[]; conflicts?: any[] }): Block[] {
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
    { t: 'h', text: 'Budget summary' }, { t: 'table', rows: [['Measure', 'Amount'], ['Requested', money(b.requested)], ['Cash match', money(b.cash)], ['In-kind match', money(b.inKind)],
      ['Lines without evidence, excluded', money(b.unsupportedTotal)], ['Match required', b.matchRequired === null ? b.matchNote || 'None' : money(b.matchRequired)]] }];
}

export const grantRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/reference', { schema: { tags: ['grants'] } }, async () => ({ instructions: GRANT_AGENT_INSTRUCTIONS, industryGuide: GRANT_INDUSTRY_GUIDE, validationTests: GRANT_VALIDATION_TESTS, decisions: DECISION_NAMES, stages: GRANT_STAGES, packageStages: PACKAGE_STAGES, sourceKinds: SOURCE_KINDS, officialSources: OFFICIAL_SOURCES,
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
    pipeline: z.enum(['researching', 'preparing', 'submitted', 'awarded', 'declined', 'withdrawn']).optional() });
  app.post('/projects', { schema: { tags: ['grants'], body: projectBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (!(await t.query('select app.in_biz($1) x', [b.businessId])).rows[0].x) throw forbidden();
      return (await t.query(`insert into grant_projects(business_id, owner_user_id, name, funder, opportunity_no, listing_url, close_at, close_tz, ceiling_cents, applicant_legal_name, entity_type, industry, location, summary, match_pct, match_basis, match_fixed_cents)
        values ($1,$2,$3,$4,$5,$6,$7,coalesce($8,'Central Time'),$9,$10,$11,$12,$13,$14,$15,$16,$17) returning id`,
        [b.businessId, a.userId, b.name, b.funder ?? null, b.opportunityNo ?? null, b.listingUrl ?? null, b.closeAt ?? null, b.closeTz ?? null, b.ceilingCents ?? null, b.applicantLegalName ?? null,
          b.entityType ?? null, b.industry ?? null, b.location ?? null, b.summary ?? null, b.matchPct ?? null, b.matchBasis ?? null, b.matchFixedCents ?? null])).rows[0];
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
          submittedAt: g.submitted_at, receiptRef: g.receipt_ref, decision: g.decision, awardCents: g.award_cents && Number(g.award_cents), submissionRoute: g.submission_route, finalOwner: g.final_owner },
        changes: p.changes.map((c: any) => ({ id: c.id, kind: c.kind, summary: c.summary, affectedStages: c.affected_stages, at: c.at, cleared: !!c.cleared_at })),
        sources: p.sources.map(s => ({ id: s.id, kind: s.kind, kindName: SOURCE_KINDS[s.kind], title: s.title, url: s.url, mediaId: s.media_id, version: s.version, retrievedOn: s.rd, excerpt: s.excerpt, addedAt: s.added_at })),
        stages: GRANT_STAGES.map(d => { const s = p.stages.find(x => x.n === d.n);
          return { n: d.n, title: d.title, instructions: d.instructions, content: s?.content ?? null, eligibility: s?.eligibility ?? null, decision: s?.decision ?? null, openItems: s?.open_items ?? [],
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
        submissionRoute: 'submission_route', finalOwner: 'final_owner' };
      const deadlineChanged = b.closeAt !== undefined && (!g.close_at || new Date(b.closeAt).getTime() !== new Date(g.close_at).getTime());
      const sets: string[] = []; const vals: unknown[] = [g.id];
      for (const [k, col] of Object.entries(map)) if ((b as any)[k] !== undefined) { vals.push((b as any)[k]); sets.push(`${col} = $${vals.length}`); }
      if (budgetChanged) sets.push('budget_updated_at = now()');
      if (deadlineChanged) sets.push('deadline_updated_at = now()');
      if (sets.length) await t.query(`update grant_projects set ${sets.join(', ')} where id = $1`, vals);
      let rerun: number[] = [];
      if (deadlineChanged && g.close_at) rerun = await invalidate(t, g.id, a.userId, 'The application deadline was revised.');
      if (budgetChanged) rerun = [...new Set([...rerun, ...await invalidate(t, g.id, a.userId, 'The ceiling or match terms changed.')])];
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
    excerpt: z.string().max(20000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.url && !b.mediaId && !b.excerpt) throw bad('source_required', 'Add a link, a file or the text of the source.');
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.grant_access($1) x', [req.params.id])).rows[0].x) throw notFound('grant_project');
      const r = (await t.query('insert into grant_sources(project_id, kind, title, url, media_id, version, retrieved_on, excerpt, added_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id',
        [req.params.id, b.kind, b.title, b.url ?? null, b.mediaId ?? null, b.version ?? null, b.retrievedOn ?? null, b.excerpt ?? null, a.userId])).rows[0];
      await t.query('update grant_projects set sources_updated_at = now() where id = $1', [req.params.id]);
      const rerun = await invalidate(t, req.params.id, a.userId, `${SOURCE_KINDS[b.kind]} added: ${b.title}`);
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
    openItems: z.array(z.object({ item: z.string().trim().min(2).max(300), mandatory: z.boolean().default(false), cleared: z.boolean().default(false) })).max(50).default([]) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body; const n = req.params.n;
    if (n === 3 && !b.eligibility) throw bad('eligibility_required', 'Stage 3 needs an eligibility result of pass, fail or unresolved.');
    if (n !== 3 && b.eligibility) throw bad('eligibility_stage_3_only');
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.grant_access($1) x', [req.params.id])).rows[0].x) throw notFound('grant_project');
      // Stage 3: stop substantive drafting on an eligibility failure.
      if (n > 3 && (await t.query(`select 1 from grant_stages where project_id = $1 and n = 3 and eligibility = 'fail'`, [req.params.id])).rowCount)
        throw bad('eligibility_failed', 'Eligibility failed in stage 3. Substantive drafting stops for this applicant.');
      await t.query(`insert into grant_stages(project_id, n, content, eligibility, decision, open_items, written_by, generated_at, generated_by) values ($1,$2,$3,$4,$5,$6,'member',now(),$7)
        on conflict (project_id, n) do update set content = excluded.content, eligibility = excluded.eligibility, decision = excluded.decision, open_items = excluded.open_items,
        written_by = 'member', generated_at = now(), generated_by = excluded.generated_by, approved_at = null, approved_by = null`,
        [req.params.id, n, b.content, b.eligibility ?? null, b.decision, JSON.stringify(b.openItems), a.userId]);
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
    const p = await app.db.tx(req.ctx(), t => load(t, req.params.id));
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
      return { dates: rows.map(r => ({ projectId: r.id, name: r.name, closeAt: r.close_at, closeTz: r.close_tz })) };
    });
  });
};

async function send(reply: any, blocks: Block[], format: string, name: string) {
  const file = name.replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 120) || 'document';
  if (format === 'docx') return reply.header('content-type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document').header('content-disposition', `attachment; filename="${file}.docx"`).send(await toDocx(blocks));
  if (format === 'pdf') return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${file}.pdf"`).send(await toPdf(blocks));
  return { blocks };
}
