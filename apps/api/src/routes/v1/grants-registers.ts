import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { requireActiveMember } from '../../lib/guard.js';
import { GRANT_ADVISORY, GRANT_SECTORS, GRANT_APPLICANT_TYPES } from '../../lib/grants-data.js';
import { requireAck, seedTasks, syncEligibility } from './grants.js';
import type { Tx } from '../../db.js';

// Grant agent registers from the Grant Agent V4 package: the assistance-only acknowledgment, Grants.gov search and one-step project start,
// the eligibility rule table, compliance matrix, evidence ledger, tasks, the notice recheck and the award record.
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const opt = (n: number) => z.string().trim().max(n).optional();
const CATS = ['personnel', 'fringe', 'travel', 'equipment', 'supplies', 'contractual', 'construction', 'other', 'indirect'] as const;
const GRANTS_GOV_SEARCH = 'https://api.grants.gov/v1/api/search2';

async function access(t: Tx, id: string) {
  if (!(await t.query('select app.grant_access($1) x', [id])).rows[0].x) throw notFound('grant_project');
}
async function manager(t: Tx, id: string, what: string) {
  const g = (await t.query('select business_id from grant_projects where id = $1', [id])).rows[0];
  if (!g) throw notFound('grant_project');
  if (!(await t.query('select app.biz_manage($1) x', [g.business_id])).rows[0].x) throw forbidden('owner_approval', `An owner or manager of the business ${what}.`);
}
// Build an update from the fields that were sent. Columns come from a fixed map, never from the request.
function sets(body: Record<string, unknown>, map: Record<string, string>, vals: unknown[]) {
  const out: string[] = [];
  for (const [k, col] of Object.entries(map)) if (body[k] !== undefined) { vals.push(body[k] === '' ? null : body[k]); out.push(`${col} = $${vals.length}`); }
  return out;
}
// Grants.gov dates come back as MM/DD/YYYY.
const usDate = (s: unknown) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s ?? '')); return m ? `${m[3]}-${m[1]}-${m[2]}` : null; };

const ruleBody = z.object({ category: z.enum(['applicant_type', 'beneficiaries', 'geography', 'purpose', 'expenses', 'match', 'registrations', 'duration', 'exclusions', 'other']),
  rule: z.string().trim().min(3).max(1000), citation: opt(300), evidence: opt(1000), result: z.enum(['pass', 'fail', 'unresolved', 'inapplicable']).default('unresolved'),
  reason: opt(1000), cureDeadline: day.optional().or(z.literal('')) });
const matrixBody = z.object({ refNo: opt(40), requirement: z.string().trim().min(3).max(2000), kind: z.enum(['eligibility_gate', 'scored', 'form', 'attachment', 'certification', 'format', 'other']),
  limitText: opt(300), owner: opt(160), responseSection: opt(200), evidence: opt(1000), dueOn: day.optional().or(z.literal('')), verification: opt(500),
  status: z.enum(['open', 'met', 'not_applicable']).default('open') });
const evidenceBody = z.object({ claimNo: opt(40), claim: z.string().trim().min(3).max(2000), sourceId: uuid.optional().or(z.literal('')), locator: opt(200),
  asOf: day.optional().or(z.literal('')), validUntil: day.optional().or(z.literal('')), geography: opt(160), unit: opt(80), population: opt(160), owner: opt(160),
  basis: z.enum(['documented', 'applicant_reported', 'conflicting', 'missing']), measure: z.enum(['measured', 'estimate', 'target']).default('measured') });

// One step from an opportunity to a project: the project, a synopsis source marked as not controlling, an unresolved eligibility rule, the standard tasks and any industry evidence tasks.
export async function startFromOpportunity(t: Tx, userId: string, b: { businessId: string; title: string; number?: string; agency?: string; closeDate?: string; url?: string;
  sectorCode?: string; applicantType?: string; source: 'grants_gov' | 'manual' | 'csv' | 'feed'; fundingType?: string }) {
  const a = { userId };
  await requireActiveMember(t);
  if (!(await t.query('select app.in_biz($1) x', [b.businessId])).rows[0].x) throw forbidden();
  await requireAck(t);
  const biz = (await t.query('select display_name from businesses where id = $1', [b.businessId])).rows[0];
  const g = (await t.query(`insert into grant_projects(business_id, owner_user_id, name, funder, opportunity_no, listing_url, close_at, applicant_legal_name, sector_code, applicant_type, source_kind, funding_type)
    values ($1,$2,$3,$4,$5,$6,$7::date + time '23:59' at time zone 'America/Chicago',$8,$9,$10,$11,$12) returning id`,
    [b.businessId, a.userId, b.title, b.agency ?? null, b.number ?? null, b.url ?? null, b.closeDate ?? null, biz?.display_name ?? null, b.sectorCode ?? null, b.applicantType ?? null, b.source, b.fundingType ?? null])).rows[0];
  const s = (await t.query(`insert into grant_sources(project_id, kind, title, url, retrieved_on, excerpt, added_by) values ($1,'other',$2,$3,current_date,$4,$5) returning id`,
    [g.id, b.source === 'grants_gov' ? 'Grants.gov synopsis (not the controlling notice)' : b.source === 'feed' ? 'Connected source synopsis (not the controlling notice)' : 'Saved funder research lead (not the controlling notice)', b.url ?? null,
      'Discovery snapshot only. Retrieve the controlling notice and amendments. Dates, eligibility and requirements must be verified.', a.userId])).rows[0];
  await t.query(`insert into grant_rules(project_id, category, rule, citation, result, added_by) values ($1,'applicant_type','Confirm applicant eligibility against the controlling notice',
    'The synopsis is not the controlling notice. Verify against the full notice.','unresolved',$2)`, [g.id, a.userId]);
  await seedTasks(t, g.id, a.userId, b.sectorCode ?? null, true);
  await t.query('update grant_projects set sources_updated_at = now() where id = $1', [g.id]);
  return { id: g.id as string, sourceId: s.id as string };
}

export const grantRegisterRoutes: FastifyPluginAsyncZod = async (app) => {
  // Assistance-only notice. Each person acknowledges the current version before starting a project, generating a package or exporting.
  app.get('/advisory', { schema: { tags: ['grants'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select acknowledged_at from grant_acknowledgments where user_id = app.uid() and version = $1', [GRANT_ADVISORY.version])).rows[0];
      return { ...GRANT_ADVISORY, acknowledged: !!r, acknowledgedAt: r?.acknowledged_at ?? null };
    });
  });
  app.post('/advisory/ack', { schema: { tags: ['grants'], body: z.object({ version: z.string().max(20) }) } }, async (req) => {
    const a = req.requireUser();
    if (req.body.version !== GRANT_ADVISORY.version) throw bad('advisory_version', 'A newer version of the notice is in effect. Read it again before acknowledging.');
    return app.db.tx(req.ctx(), async t => {
      await t.query('insert into grant_acknowledgments(user_id, version) values ($1,$2) on conflict do nothing', [a.userId, GRANT_ADVISORY.version]);
      return { ok: true, version: GRANT_ADVISORY.version };
    });
  });

  // Search the official Grants.gov listing (free, no key). When it cannot be reached the answer says so; nothing is invented in its place.
  app.get('/discover', { schema: { tags: ['grants'], querystring: z.object({ keyword: z.string().trim().min(2).max(120), status: z.enum(['posted', 'forecasted', 'both']).default('posted'),
    rows: z.coerce.number().int().min(1).max(50).default(20) }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    const oppStatuses = q.status === 'both' ? 'forecasted|posted' : q.status;
    try {
      const res = await fetch(GRANTS_GOV_SEARCH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keyword: q.keyword, oppStatuses, rows: q.rows }),
        signal: AbortSignal.timeout(15000) });
      if (!res.ok) return { available: false, source: 'Grants.gov', message: `Grants.gov answered with status ${res.status}. Search the official site directly and add the notice by hand.`, results: [] };
      const j: any = await res.json();
      const hits: any[] = j?.data?.oppHits ?? [];
      return { available: true, source: 'Grants.gov', hitCount: Number(j?.data?.hitCount ?? hits.length),
        note: 'Search results are synopses. Retrieve the controlling notice and amendments before relying on dates, eligibility or requirements.',
        results: hits.map(h => ({ id: String(h.id ?? ''), number: String(h.number ?? ''), title: String(h.title ?? ''), agency: String(h.agency ?? h.agencyCode ?? ''),
          openDate: usDate(h.openDate), closeDate: usDate(h.closeDate), status: String(h.oppStatus ?? ''),
          url: h.id ? `https://www.grants.gov/search-results-detail/${encodeURIComponent(String(h.id))}` : null })) };
    } catch {
      return { available: false, source: 'Grants.gov', message: 'Grants.gov could not be reached from this server. Search the official site directly and add the notice by hand.', results: [] };
    }
  });

  // One step from a search result to a project: the project, a synopsis source marked as not controlling, an unresolved eligibility rule, the standard tasks and any industry evidence tasks.
  app.post('/acquire', { schema: { tags: ['grants'], body: z.object({ businessId: uuid, title: z.string().trim().min(3).max(140), number: opt(80), agency: opt(160),
    closeDate: day.optional(), url: z.string().regex(/^https:\/\//).max(400).optional(), sectorCode: z.enum(GRANT_SECTORS.map(x => x.code) as [string, ...string[]]).optional(),
    applicantType: z.enum(GRANT_APPLICANT_TYPES as [string, ...string[]]).optional(), source: z.enum(['grants_gov', 'manual']).default('grants_gov') }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), t => startFromOpportunity(t, a.userId, b));
    return reply.code(201).send(out);
  });

  // Notice recheck before finalizing. A new amendment marks every stage written before it out of date.
  app.post('/projects/:id/notice-check', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: z.object({ amendmentFound: z.boolean().default(false), note: z.string().trim().min(3).max(1000) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      await t.query(`update grant_projects set notice_checked_at = now(), notice_check_note = $2${b.amendmentFound ? ', sources_updated_at = now()' : ''} where id = $1`, [req.params.id, b.note]);
      await t.query(`insert into grant_change_log(project_id, kind, summary, by_user) values ($1,'change',$2,$3)`,
        [req.params.id, `${b.amendmentFound ? 'Notice rechecked; an amendment was found' : 'Notice rechecked; no new amendment'}: ${b.note}`, a.userId]);
      let rerun: number[] = [];
      if (b.amendmentFound) {
        const st = (await t.query('select n, approved_at from grant_stages where project_id = $1', [req.params.id])).rows;
        rerun = st.map((s: any) => s.n).sort((x: number, y: number) => x - y);
        await t.query('update grant_stages set approved_at = null, approved_by = null where project_id = $1 and approved_at is not null', [req.params.id]);
      }
      return { ok: true, rerunStages: rerun };
    });
  });

  // Stage 3 eligibility table, one row per mandatory rule.
  app.post('/projects/:id/rules', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: ruleBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (['fail', 'inapplicable'].includes(b.result) && !b.reason) throw bad('reason_required', 'Give the reason for a failed or inapplicable rule.');
    const out = await app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      const r = (await t.query(`insert into grant_rules(project_id, category, rule, citation, evidence, result, reason, cure_deadline, added_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [req.params.id, b.category, b.rule, b.citation ?? null, b.evidence ?? null, b.result, b.reason ?? null, b.cureDeadline || null, a.userId])).rows[0];
      const eligibility = await syncEligibility(t, req.params.id, a.userId, `Eligibility rule added: ${b.rule}.`);
      return { ...r, eligibility };
    });
    return reply.code(201).send(out);
  });
  app.patch('/projects/:id/rules/:rid', { schema: { tags: ['grants'], params: z.object({ id: uuid, rid: uuid }), body: ruleBody.partial() } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      const vals: unknown[] = [req.params.rid, req.params.id];
      const s = sets(b, { category: 'category', rule: 'rule', citation: 'citation', evidence: 'evidence', result: 'result', reason: 'reason', cureDeadline: 'cure_deadline' }, vals);
      const cur = (await t.query('select * from grant_rules where id = $1 and project_id = $2', [req.params.rid, req.params.id])).rows[0];
      if (!cur) throw notFound('rule');
      const result = b.result ?? cur.result; const reason = b.reason !== undefined ? b.reason : cur.reason;
      if (['fail', 'inapplicable'].includes(result) && !reason) throw bad('reason_required', 'Give the reason for a failed or inapplicable rule.');
      if (s.length) await t.query(`update grant_rules set ${s.join(', ')}, updated_at = now() where id = $1 and project_id = $2`, vals);
      const eligibility = await syncEligibility(t, req.params.id, a.userId, `Eligibility rule updated: ${b.rule ?? cur.rule}.`);
      return { ok: true, eligibility };
    });
  });
  app.delete('/projects/:id/rules/:rid', { schema: { tags: ['grants'], params: z.object({ id: uuid, rid: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      const r = await t.query('delete from grant_rules where id = $1 and project_id = $2 returning rule', [req.params.rid, req.params.id]);
      if (!r.rowCount) throw notFound('rule');
      const eligibility = await syncEligibility(t, req.params.id, a.userId, `Eligibility rule removed: ${r.rows[0].rule}.`);
      return { ok: true, eligibility };
    });
  });

  // Stage 4 compliance matrix: every shall, must, form, attachment, certification, limit and scoring criterion with its original number.
  app.post('/projects/:id/matrix', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: matrixBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      return (await t.query(`insert into grant_matrix(project_id, ref_no, requirement, kind, limit_text, owner, response_section, evidence, due_on, verification, status, added_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`, [req.params.id, b.refNo ?? null, b.requirement, b.kind, b.limitText ?? null, b.owner ?? null, b.responseSection ?? null,
        b.evidence ?? null, b.dueOn || null, b.verification ?? null, b.status, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.patch('/projects/:id/matrix/:mid', { schema: { tags: ['grants'], params: z.object({ id: uuid, mid: uuid }), body: matrixBody.partial() } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      const vals: unknown[] = [req.params.mid, req.params.id];
      const s = sets(req.body, { refNo: 'ref_no', requirement: 'requirement', kind: 'kind', limitText: 'limit_text', owner: 'owner', responseSection: 'response_section', evidence: 'evidence',
        dueOn: 'due_on', verification: 'verification', status: 'status' }, vals);
      const r = await t.query(`update grant_matrix set ${[...s, 'updated_at = now()'].join(', ')} where id = $1 and project_id = $2`, vals);
      if (!r.rowCount) throw notFound('matrix_item');
      return { ok: true };
    });
  });
  app.delete('/projects/:id/matrix/:mid', { schema: { tags: ['grants'], params: z.object({ id: uuid, mid: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      if (!(await t.query('delete from grant_matrix where id = $1 and project_id = $2', [req.params.mid, req.params.id])).rowCount) throw notFound('matrix_item');
      return { ok: true };
    });
  });

  // Stage 6 evidence ledger. A change to a claim clears its approval; an owner or manager approves each claim.
  app.post('/projects/:id/evidence', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: evidenceBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      if (b.sourceId && !(await t.query('select 1 from grant_sources where id = $1 and project_id = $2', [b.sourceId, req.params.id])).rowCount) throw bad('source_not_in_project');
      return (await t.query(`insert into grant_evidence(project_id, claim_no, claim, source_id, locator, as_of, valid_until, geography, unit, population, owner, basis, measure, added_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`, [req.params.id, b.claimNo ?? null, b.claim, b.sourceId || null, b.locator ?? null, b.asOf || null,
        b.validUntil || null, b.geography ?? null, b.unit ?? null, b.population ?? null, b.owner ?? null, b.basis, b.measure, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.patch('/projects/:id/evidence/:eid', { schema: { tags: ['grants'], params: z.object({ id: uuid, eid: uuid }), body: evidenceBody.partial() } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      if (b.sourceId && !(await t.query('select 1 from grant_sources where id = $1 and project_id = $2', [b.sourceId, req.params.id])).rowCount) throw bad('source_not_in_project');
      const vals: unknown[] = [req.params.eid, req.params.id];
      const s = sets(b, { claimNo: 'claim_no', claim: 'claim', sourceId: 'source_id', locator: 'locator', asOf: 'as_of', validUntil: 'valid_until', geography: 'geography', unit: 'unit',
        population: 'population', owner: 'owner', basis: 'basis', measure: 'measure' }, vals);
      const r = await t.query(`update grant_evidence set ${[...s, 'approved_at = null', 'approved_by = null', 'updated_at = now()'].join(', ')} where id = $1 and project_id = $2`, vals);
      if (!r.rowCount) throw notFound('evidence');
      return { ok: true };
    });
  });
  app.post('/projects/:id/evidence/:eid/approve', { schema: { tags: ['grants'], params: z.object({ id: uuid, eid: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.id, 'approves evidence');
      const e = (await t.query('select basis from grant_evidence where id = $1 and project_id = $2', [req.params.eid, req.params.id])).rows[0];
      if (!e) throw notFound('evidence');
      if (e.basis === 'conflicting' || e.basis === 'missing') throw bad('evidence_not_supported', 'Resolve the conflict or add the missing evidence before approving this claim.');
      await t.query('update grant_evidence set approved_at = now(), approved_by = $3 where id = $1 and project_id = $2', [req.params.eid, req.params.id, a.userId]);
      return { ok: true };
    });
  });
  app.delete('/projects/:id/evidence/:eid', { schema: { tags: ['grants'], params: z.object({ id: uuid, eid: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      if (!(await t.query('delete from grant_evidence where id = $1 and project_id = $2', [req.params.eid, req.params.id])).rowCount) throw notFound('evidence');
      return { ok: true };
    });
  });

  // Tasks: unanswered items with owners and due dates.
  app.post('/projects/:id/tasks', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: z.object({ title: z.string().trim().min(2).max(300), owner: opt(160),
    dueOn: day.optional().or(z.literal('')), stage: z.number().int().min(1).max(23).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      return (await t.query(`insert into grant_tasks(project_id, title, owner, due_on, stage_n, added_by) values ($1,$2,$3,$4,$5,$6) returning id`,
        [req.params.id, b.title, b.owner ?? null, b.dueOn || null, b.stage ?? null, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.patch('/projects/:id/tasks/:tid', { schema: { tags: ['grants'], params: z.object({ id: uuid, tid: uuid }), body: z.object({ owner: opt(160), dueOn: day.optional().or(z.literal('')),
    done: z.boolean().optional() }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      const vals: unknown[] = [req.params.tid, req.params.id];
      const s = sets(b, { owner: 'owner', dueOn: 'due_on' }, vals);
      if (b.done !== undefined) s.push(b.done ? 'done_at = coalesce(done_at, now())' : 'done_at = null');
      if (!s.length) return { ok: true };
      const r = await t.query(`update grant_tasks set ${s.join(', ')} where id = $1 and project_id = $2`, vals);
      if (!r.rowCount) throw notFound('task');
      return { ok: true };
    });
  });
  app.delete('/projects/:id/tasks/:tid', { schema: { tags: ['grants'], params: z.object({ id: uuid, tid: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      if (!(await t.query('delete from grant_tasks where id = $1 and project_id = $2', [req.params.tid, req.params.id])).rowCount) throw notFound('task');
      return { ok: true };
    });
  });

  // Stage 23 award record: receipt kept apart from validation and award, documented deadlines only, award terms for owner review, expenses.
  app.post('/projects/:id/award-events', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: z.object({ kind: z.enum(['receipt', 'validation', 'clarification', 'decision', 'debrief', 'appeal', 'award_terms', 'report_due', 'other']),
    title: z.string().trim().min(2).max(300), occurredOn: day.optional().or(z.literal('')), dueOn: day.optional().or(z.literal('')), documentedBy: opt(300), detail: opt(3000) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.occurredOn && !b.dueOn) throw bad('date_required', 'Give the date it happened or the documented due date.');
    if (['clarification', 'debrief', 'appeal', 'report_due', 'award_terms'].includes(b.kind) && !b.documentedBy) throw bad('documentation_required', 'Name the funder document that states this date or term.');
    const out = await app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      return (await t.query(`insert into grant_award_events(project_id, kind, title, occurred_on, due_on, documented_by, detail, added_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [req.params.id, b.kind, b.title, b.occurredOn || null, b.dueOn || null, b.documentedBy ?? null, b.detail ?? null, a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/projects/:id/award-events/:aid/review', { schema: { tags: ['grants'], params: z.object({ id: uuid, aid: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.id, 'reviews award terms');
      if (!(await t.query('update grant_award_events set owner_reviewed_at = now() where id = $1 and project_id = $2', [req.params.aid, req.params.id])).rowCount) throw notFound('award_event');
      return { ok: true };
    });
  });
  app.delete('/projects/:id/award-events/:aid', { schema: { tags: ['grants'], params: z.object({ id: uuid, aid: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      if (!(await t.query('delete from grant_award_events where id = $1 and project_id = $2', [req.params.aid, req.params.id])).rowCount) throw notFound('award_event');
      return { ok: true };
    });
  });
  app.post('/projects/:id/expenses', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: z.object({ spentOn: day, category: z.enum(CATS),
    description: z.string().trim().min(2).max(300), amountCents: z.number().int().positive(), receipt: opt(300),
    funding: z.enum(['requested', 'cash', 'inkind', 'other']).default('requested') }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      return (await t.query(`insert into grant_expenses(project_id, spent_on, category, description, amount_cents, receipt, added_by, funding) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [req.params.id, b.spentOn, b.category, b.description, b.amountCents, b.receipt ?? null, a.userId, b.funding])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.delete('/projects/:id/expenses/:xid', { schema: { tags: ['grants'], params: z.object({ id: uuid, xid: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      if (!(await t.query('delete from grant_expenses where id = $1 and project_id = $2', [req.params.xid, req.params.id])).rowCount) throw notFound('expense');
      return { ok: true };
    });
  });
};
