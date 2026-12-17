import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ApiError, bad, notFound, forbidden } from '../../lib/errors.js';
import { GRANT_SECTORS, GRANT_APPLICANT_TYPES } from '../../lib/grants-data.js';
import { CALIFORNIA, FUNDING_TYPES, JURISDICTIONS, RESEARCH_DIRECTORIES, IMPORT_FIELDS, fetchFeed, normalizeFeed, parseCSV, searchLeads, validURL, type FeedDef, type Lead } from '../../lib/grant-feeds.js';
import { validateAttachment, scanAttachment, DocError } from '../../lib/grant-scanner.js';
import { startFromOpportunity } from './grants-registers.js';
import type { Tx } from '../../db.js';

// Grant Agent V4 package, remaining parts: jurisdiction directory, saved opportunities (manual, CSV import, operator feeds with the California
// dataset built in), the document vault with file checks, official forms, review findings, performance measures, risks, partner commitments,
// award reports, expense status, analytics and a calendar file.
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const opt = (n: number) => z.string().trim().max(n).optional();
const FEED_TTL_MS = 3600_000;

async function access(t: Tx, id: string) { if (!(await t.query('select app.grant_access($1) x', [id])).rows[0].x) throw notFound('grant_project'); }
async function manager(t: Tx, id: string, what: string) {
  const g = (await t.query('select business_id from grant_projects where id = $1', [id])).rows[0];
  if (!g) throw notFound('grant_project');
  if (!(await t.query('select app.biz_manage($1) x', [g.business_id])).rows[0].x) throw forbidden('owner_approval', `An owner or manager of the business ${what}.`);
}
async function inProject(t: Tx, tbl: 'grant_sources' | 'grant_documents', id: string | null | undefined, pid: string) {
  if (!id) return;
  if (!(await t.query(`select 1 from ${tbl} where id = $1 and project_id = $2`, [id, pid])).rowCount) throw bad(tbl === 'grant_sources' ? 'source_not_in_project' : 'document_not_in_project', 'Pick a source or document on this project.');
}
const toDate = (s: string | null | undefined) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s ?? '')); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const u = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s ?? '')); return u ? `${u[3]}-${u[1]!.padStart(2, '0')}-${u[2]!.padStart(2, '0')}` : undefined; };
const docErr = (e: unknown): never => { if (e instanceof DocError) throw new ApiError(e.status, e.code, e.message); throw e; };

// Simple registers with one shape each: columns come from a fixed map, never from the request.
type Reg = { table: string; body: z.ZodObject<any>; cols: Record<string, string>; prep?: (b: any) => any; check?: (t: Tx, pid: string, row: Record<string, any>) => Promise<void> };
const REGS: Record<string, Reg> = {
  forms: { table: 'grant_forms', body: z.object({ title: z.string().trim().min(2).max(200), formNumber: opt(60), version: z.string().trim().min(1).max(60), sourceId: uuid.optional().or(z.literal('')),
    documentId: uuid.optional().or(z.literal('')), required: z.boolean().default(true), status: z.enum(['missing', 'draft', 'verified', 'signed_externally']).default('missing'), signer: opt(160), notes: opt(2000),
    fieldMap: z.array(z.object({ field: z.string().trim().min(1).max(200), value: z.string().max(2000).default(''), sourceId: uuid.optional().or(z.literal('')), source: z.string().max(300).default(''), validation: z.string().max(300).default(''), checked: z.boolean().default(false) })).max(200).optional(),
    fieldMapText: z.string().max(40000).optional() }),
    cols: { title: 'title', formNumber: 'form_number', version: 'version', sourceId: 'source_id', documentId: 'document_id', required: 'required', status: 'status', signer: 'signer', notes: 'notes', fieldMap: 'field_map' },
    // The portal sends the field map as lines "field | value | source | validation rule | checked"; the API turns them into the same rows as fieldMap.
    prep: (b) => {
      if (b.fieldMapText === undefined) return b;
      const rows = String(b.fieldMapText).split(/\r?\n/).map(l => l.split('|').map(x => x.trim())).filter(c => c[0]).slice(0, 200)
        .map(([field, value = '', source = '', validation = '', checked = '']) => ({ field: field!.slice(0, 200), value: value.slice(0, 2000), source: source.slice(0, 300), validation: validation.slice(0, 300), checked: /^(yes|y|true|checked|x)$/i.test(checked) }));
      const { fieldMapText: _t, ...rest } = b; return { ...rest, fieldMap: rows };
    },
    check: async (t, pid, r) => {
      if (['verified', 'signed_externally'].includes(r.status)) {
        if (!r.source_id || !r.document_id) throw bad('form_needs_source', 'A verified official form needs its source and a verified document in the vault.');
        const d = (await t.query('select status from grant_documents where id = $1 and project_id = $2', [r.document_id, pid])).rows[0];
        if (!d || !['verified', 'signed_externally'].includes(d.status)) throw bad('form_needs_source', 'A verified official form needs its source and a verified document in the vault.');
        const map = (typeof r.field_map === 'string' ? JSON.parse(r.field_map) : r.field_map) ?? [];
        const open = map.filter((f: any) => !f.checked || !String(f.value ?? '').trim());
        if (open.length) throw bad('form_fields_open', `Check every mapped field before verifying the form. Open: ${open.slice(0, 5).map((f: any) => f.field).join(', ')}.`);
      }
      for (const f of ((typeof r.field_map === 'string' ? JSON.parse(r.field_map) : r.field_map) ?? []) as any[]) await inProject(t, 'grant_sources', f.sourceId || null, pid);
    } },
  reviews: { table: 'grant_reviews', body: z.object({ title: z.string().trim().min(2).max(300), criterion: opt(500), sourceId: uuid.optional().or(z.literal('')), location: opt(200),
    severity: z.enum(['blocking', 'major', 'minor']), status: z.enum(['open', 'resolved']).default('open'), owner: opt(160), score: z.number().min(0).optional(), maximum: z.number().positive().optional(), notes: opt(3000) }),
    cols: { title: 'title', criterion: 'criterion', sourceId: 'source_id', location: 'location', severity: 'severity', status: 'status', owner: 'owner', score: 'score', maximum: 'maximum', notes: 'notes' },
    check: async (t, pid, r) => {
      if (r.score != null && (r.maximum == null || Number(r.score) > Number(r.maximum))) throw bad('score_over_maximum', 'A score needs the rubric maximum and cannot exceed it.');
      // Findings are resolved in priority order: blocking, then major, then minor.
      if (r.status === 'resolved' && r.severity !== 'blocking') {
        const higher = r.severity === 'major' ? ['blocking'] : ['blocking', 'major'];
        const o = (await t.query(`select title from grant_reviews where project_id = $1 and status = 'open' and severity = any($2::text[]) and id is distinct from $3 limit 1`, [pid, higher, r.id ?? null])).rows[0];
        if (o) throw bad('resolve_in_order', `Resolve higher priority findings first: ${o.title}.`);
      }
    } },
  measures: { table: 'grant_measures', body: z.object({ title: z.string().trim().min(2).max(300), unit: z.string().trim().min(1).max(80), baseline: z.number().optional(), target: z.number().optional(),
    actual: z.number().optional(), period: opt(80), denominator: opt(200), frequency: opt(80), goal: opt(500), dueOn: day.optional().or(z.literal('')), sourceId: uuid.optional().or(z.literal('')), owner: opt(160), status: z.enum(['planned', 'measured', 'verified']).default('planned'), notes: opt(2000) }),
    cols: { title: 'title', unit: 'unit', baseline: 'baseline', target: 'target', actual: 'actual', period: 'period', denominator: 'denominator', frequency: 'frequency', goal: 'goal', dueOn: 'due_on', sourceId: 'source_id', owner: 'owner', status: 'status', notes: 'notes' },
    check: async (_t, _p, r) => { if (r.status === 'verified' && (r.actual == null || !r.source_id)) throw bad('measure_needs_actual', 'A verified measure needs the observed actual and its source.'); } },
  risks: { table: 'grant_risks', body: z.object({ title: z.string().trim().min(2).max(300), category: z.enum(['legal', 'regulatory', 'funding', 'execution', 'structural', 'data', 'other']),
    likelihood: z.enum(['low', 'medium', 'high']), impact: z.enum(['low', 'medium', 'high']), status: z.enum(['open', 'mitigated', 'accepted', 'closed']).default('open'), owner: opt(160),
    dueOn: day.optional().or(z.literal('')), mitigation: opt(2000), trigger: opt(1000), sourceId: uuid.optional().or(z.literal('')) }),
    cols: { title: 'title', trigger: 'trigger_text', category: 'category', likelihood: 'likelihood', impact: 'impact', status: 'status', owner: 'owner', dueOn: 'due_on', mitigation: 'mitigation', sourceId: 'source_id' } },
  partners: { table: 'grant_partners', body: z.object({ title: z.string().trim().min(2).max(200), role: opt(200), amountCents: z.number().int().min(0).optional(), sourceId: uuid.optional().or(z.literal('')),
    commitment: z.enum(['proposed', 'documented', 'withdrawn']).default('proposed'), owner: opt(160), notes: opt(2000) }),
    cols: { title: 'title', role: 'role', amountCents: 'amount_cents', sourceId: 'source_id', commitment: 'commitment', owner: 'owner', notes: 'notes' },
    check: async (_t, _p, r) => { if (r.commitment === 'documented' && !r.source_id) throw bad('partner_needs_source', 'A documented partner commitment needs its source.'); } },
  reports: { table: 'grant_reports', body: z.object({ title: z.string().trim().min(2).max(300), type: z.enum(['financial', 'performance', 'milestone', 'closeout', 'other']), period: opt(80),
    dueOn: day.optional().or(z.literal('')), sourceId: uuid.optional().or(z.literal('')), documentId: uuid.optional().or(z.literal('')),
    status: z.enum(['planned', 'draft', 'ready_for_review', 'filed_externally', 'accepted']).default('planned'), owner: opt(160), notes: opt(2000) }),
    cols: { title: 'title', type: 'type', period: 'period', dueOn: 'due_on', sourceId: 'source_id', documentId: 'document_id', status: 'status', owner: 'owner', notes: 'notes' } },
};

async function feedDefs(t: Tx): Promise<FeedDef[]> {
  const rows = (await t.query('select * from grant_feeds where active order by name')).rows;
  return [CALIFORNIA, ...rows.map((r: any) => ({ id: r.id, name: r.name, fundingType: r.funding_type, format: r.format, url: r.url, source: r.source_url, itemsPath: r.items_path, fields: r.fields, include: r.include, tokenEnv: r.token_env }))];
}
async function storeCache(t: Tx, id: string, n: ReturnType<typeof normalizeFeed>) {
  await t.query(`insert into grant_feed_cache(feed_id, retrieved_at, records, excluded, invalid, source_rows, failed_at, error) values ($1, now(), $2, $3, $4, $5, null, null)
    on conflict (feed_id) do update set retrieved_at = now(), records = excluded.records, excluded = excluded.excluded, invalid = excluded.invalid, source_rows = excluded.source_rows, failed_at = null, error = null`,
    [id, JSON.stringify(n.results), n.excluded, n.invalid, n.sourceRows]);
}

export const grantCompleteRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/directory', { schema: { tags: ['grants'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => ({
      canManageFeeds: !!(await t.query(`select app.has_perm('agents.manage') x`)).rows[0].x,
      jurisdictions: JURISDICTIONS.map(([code, name]) => ({ code, name, directory: 'https://www.usa.gov/state-governments' })), researchDirectories: RESEARCH_DIRECTORIES, fundingTypes: FUNDING_TYPES,
      note: 'Direct grant offices vary by jurisdiction. The directory links to the official USAGov state and local listings; find the jurisdiction\'s own grant office there.',
      feeds: await Promise.all((await feedDefs(t)).map(async f => { const c = (await t.query('select retrieved_at, failed_at, error, jsonb_array_length(records) n from grant_feed_cache where feed_id = $1', [f.id])).rows[0];
        return { id: f.id, name: f.name, fundingType: f.fundingType, source: f.source, builtIn: !!f.builtIn, retrievedAt: c?.retrieved_at ?? null, records: c?.n ?? 0, lastError: c?.failed_at ? c.error : null }; })) }));
  });

  // Operator feeds, for administrators who manage agents.
  app.post('/feeds', { schema: { tags: ['grants'], body: z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/), name: z.string().trim().min(2).max(120), fundingType: z.enum(FUNDING_TYPES as [string, ...string[]]),
    format: z.enum(['csv', 'json']), url: z.string().max(1000), sourceUrl: z.string().max(1000).optional(), itemsPath: opt(200),
    fields: z.object({ id: z.string().min(1), title: z.string().min(1), issuer: z.string().min(1), sourceUrl: z.string().min(1), status: z.string().min(1) }).catchall(z.string()),
    includeField: opt(120), includeValues: z.array(z.string().max(120)).max(20).optional(), tokenEnv: z.string().regex(/^[A-Z][A-Z0-9_]{0,79}$/).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.id === CALIFORNIA.id) throw bad('feed_exists', 'That identifier is used by the built-in California feed.');
    if (!validURL(b.url) || (b.sourceUrl && !validURL(b.sourceUrl))) throw bad('feed_url', 'Feed and source links must be plain https addresses with a host name.');
    if (!!b.includeField !== !!b.includeValues?.length) throw bad('feed_include', 'Give both the field and the values to include, or neither.');
    await app.db.tx(req.ctx(), async t => {
      if (!(await t.query(`select app.has_perm('agents.manage') x`)).rows[0].x) throw forbidden();
      if ((await t.query('select 1 from grant_feeds where id = $1', [b.id])).rowCount) throw bad('feed_exists', 'A feed with that identifier exists.');
      if (Number((await t.query('select count(*) c from grant_feeds')).rows[0].c) >= 30) throw bad('feed_limit', 'Up to 30 feeds can be configured.');
      await t.query(`insert into grant_feeds(id, name, funding_type, format, url, source_url, items_path, fields, include, token_env, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [b.id, b.name, b.fundingType, b.format, b.url, b.sourceUrl ?? b.url, b.itemsPath ?? null, JSON.stringify(b.fields), b.includeField ? JSON.stringify({ field: b.includeField, values: b.includeValues }) : null, b.tokenEnv ?? null, a.userId]);
    });
    return reply.code(201).send({ id: b.id });
  });
  app.delete('/feeds/:fid', { schema: { tags: ['grants'], params: z.object({ fid: z.string().max(64) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query(`select app.has_perm('agents.manage') x`)).rows[0].x) throw forbidden();
      if (!(await t.query('delete from grant_feeds where id = $1', [req.params.fid])).rowCount) throw notFound('feed');
      await t.query('delete from grant_feed_cache where feed_id = $1', [req.params.fid]);
      return { ok: true };
    });
  });
  // An administrator can load a copy of a feed file downloaded from the official source when this server cannot reach it. The same mapping and checks apply.
  app.post('/feeds/:fid/load', { bodyLimit: 22 * 1024 * 1024, schema: { tags: ['grants'], params: z.object({ fid: z.string().max(64) }), body: z.object({ content: z.string().min(2).max(21 * 1024 * 1024) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query(`select app.has_perm('agents.manage') x`)).rows[0].x) throw forbidden();
      const f = (await feedDefs(t)).find(x => x.id === req.params.fid); if (!f) throw notFound('feed');
      let n; try { n = normalizeFeed(f, req.body.content); } catch (e: any) { throw bad('feed_invalid', String(e.message).slice(0, 250)); }
      await storeCache(t, f.id, n);
      return { ok: true, records: n.results.length, excluded: n.excluded, invalid: n.invalid, sourceRows: n.sourceRows };
    });
  });
  // Search a feed. A copy younger than an hour is used; otherwise the feed is fetched. When the fetch fails the last copy is used and the answer says so.
  app.get('/feeds/:fid/search', { schema: { tags: ['grants'], params: z.object({ fid: z.string().max(64) }), querystring: z.object({ keyword: z.string().max(120).default(''), refresh: z.enum(['0', '1']).default('0') }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const f = (await feedDefs(t)).find(x => x.id === req.params.fid); if (!f) throw notFound('feed');
      let c = (await t.query('select * from grant_feed_cache where feed_id = $1', [f.id])).rows[0];
      let message: string | null = null;
      const fresh = c?.retrieved_at && Date.now() - new Date(c.retrieved_at).getTime() < FEED_TTL_MS;
      if (!fresh || req.query.refresh === '1') {
        try { const n = normalizeFeed(f, await fetchFeed(f)); await storeCache(t, f.id, n); c = (await t.query('select * from grant_feed_cache where feed_id = $1', [f.id])).rows[0]; }
        catch (e: any) {
          const err = String(e?.message ?? 'unavailable').slice(0, 250);
          await t.query(`insert into grant_feed_cache(feed_id, failed_at, error) values ($1, now(), $2) on conflict (feed_id) do update set failed_at = now(), error = excluded.error`, [f.id, err]);
          message = c?.retrieved_at ? `${f.name} could not be refreshed (${err}). Showing the copy retrieved ${new Date(c.retrieved_at).toISOString().slice(0, 10)}; verify against the official source.`
            : `${f.name} could not be reached (${err}). Search the official source directly.`;
          c = (await t.query('select * from grant_feed_cache where feed_id = $1', [f.id])).rows[0];
        }
      }
      if (!c?.retrieved_at) return { available: false, feed: { id: f.id, name: f.name, source: f.source }, message, results: [] };
      const results = searchLeads(c.records as Lead[], req.query.keyword).slice(0, 100);
      return { available: true, feed: { id: f.id, name: f.name, source: f.source, fundingType: f.fundingType }, retrievedAt: c.retrieved_at, stale: !!message, message,
        excluded: c.excluded, note: 'Records are synopses from the source. Retrieve the controlling notice before relying on dates, eligibility or requirements.', results };
    });
  });

  // Saved opportunities.
  const leadBody = z.object({ businessId: uuid, title: z.string().trim().min(2).max(300), issuer: z.string().trim().min(1).max(300), number: opt(120), status: z.string().trim().min(1).max(60).default('Open'),
    fundingType: z.enum(FUNDING_TYPES as [string, ...string[]]).optional(), category: opt(500), eligibility: opt(5000), geography: opt(500), openDate: opt(40), closeDate: opt(40),
    url: z.string().max(1000), minAward: opt(60), maxAward: opt(60), description: opt(50000) });
  const insertLead = (t: Tx, userId: string, businessId: string, origin: string, l: Omit<Lead, 'fingerprint'>) => t.query(`insert into grant_leads(business_id, added_by, origin, external_id, title, issuer, number, status, funding_type,
      category, eligibility, geography, open_date, close_date, url, min_award, max_award, description) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
      on conflict (business_id, origin, external_id) do nothing returning id`, [businessId, userId, origin, l.externalId, l.title, l.issuer, l.number || null, l.status, l.fundingType || null,
    l.category || null, l.eligibility || null, l.geography || null, l.openDate || null, l.closeDate || null, l.url, l.minAward || null, l.maxAward || null, l.description || null]);
  async function inBiz(t: Tx, businessId: string) { if (!(await t.query('select app.in_biz($1) x', [businessId])).rows[0].x) throw forbidden(); }

  app.get('/leads', { schema: { tags: ['grants'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => ({ leads: (await t.query(`select l.*, b.display_name biz from grant_leads l join businesses b on b.id = l.business_id order by l.created_at desc limit 500`)).rows.map((l: any) => ({
      id: l.id, businessId: l.business_id, business: l.biz, origin: l.origin, externalId: l.external_id, title: l.title, issuer: l.issuer, number: l.number, status: l.status, fundingType: l.funding_type,
      category: l.category, eligibility: l.eligibility, geography: l.geography, openDate: l.open_date, closeDate: l.close_date, url: l.url, minAward: l.min_award, maxAward: l.max_award, projectId: l.project_id, sourceCheckedAt: l.source_checked_at })) }));
  });
  app.post('/leads', { schema: { tags: ['grants'], body: leadBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!validURL(b.url)) throw bad('lead_url', 'Give the official https link for the opportunity.');
    const out = await app.db.tx(req.ctx(), async t => {
      await inBiz(t, b.businessId);
      const r = (await insertLead(t, a.userId, b.businessId, 'manual', { externalId: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title: b.title, issuer: b.issuer, number: b.number ?? '',
        status: b.status, fundingType: b.fundingType ?? '', category: b.category ?? '', eligibility: b.eligibility ?? '', geography: b.geography ?? '', openDate: b.openDate ?? '', closeDate: b.closeDate ?? '',
        url: b.url, minAward: b.minAward ?? '', maxAward: b.maxAward ?? '', description: b.description ?? '' })).rows[0];
      return r;
    });
    return reply.code(201).send(out);
  });
  // CSV import: preview first, then confirm the same file. Plain headings, or the California dataset headings (loans left out).
  app.post('/leads/import', { bodyLimit: 6 * 1024 * 1024, schema: { tags: ['grants'], body: z.object({ businessId: uuid, csv: z.string().min(2).max(5 * 1024 * 1024),
    fundingType: z.enum(FUNDING_TYPES as [string, ...string[]]).default('Other financial assistance'), confirm: z.boolean().default(false) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    let head: string[]; try { head = Object.keys(parseCSV(b.csv.split(/\r?\n/).slice(0, 2).join('\n') + '\n', 1)[0] ?? {}); } catch { head = []; }
    const layout = head.includes('PortalID') && head.includes('GrantURL') ? 'california' : 'plain';
    const def = layout === 'california' ? { ...CALIFORNIA, fundingType: 'State grant' } : { format: 'csv' as const, fields: IMPORT_FIELDS, include: null, itemsPath: null, fundingType: b.fundingType };
    let n; try { n = normalizeFeed(def, b.csv); } catch (e: any) { throw bad('csv_invalid', `The file could not be imported: ${String(e.message).slice(0, 200)}. Use the headings ${Object.values(IMPORT_FIELDS).join(', ')}.`); }
    if (n.results.length > 2000) throw bad('csv_too_many', 'Import up to 2,000 opportunities at a time.');
    return app.db.tx(req.ctx(), async t => {
      await inBiz(t, b.businessId);
      if (!b.confirm) return { preview: true, layout, valid: n.results.length, excluded: n.excluded, invalid: n.invalid, sourceRows: n.sourceRows,
        rows: n.results.slice(0, 50).map(r => ({ externalId: r.externalId, title: r.title, issuer: r.issuer, status: r.status, closeDate: r.closeDate, url: r.url })),
        note: layout === 'california' ? 'California dataset layout recognized. Records that are not grants, such as loans, are left out.' : 'Rows without an id, title, issuer, status or https link are left out.' };
      let added = 0;
      for (const r of n.results) if ((await insertLead(t, a.userId, b.businessId, 'csv', r)).rowCount) added++;
      return { preview: false, layout, added, duplicates: n.results.length - added, excluded: n.excluded, invalid: n.invalid };
    });
  });
  app.post('/feeds/:fid/save', { schema: { tags: ['grants'], params: z.object({ fid: z.string().max(64) }), body: z.object({ businessId: uuid, externalId: z.string().min(1).max(160) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await inBiz(t, req.body.businessId);
      const f = (await feedDefs(t)).find(x => x.id === req.params.fid); if (!f) throw notFound('feed');
      const c = (await t.query('select records from grant_feed_cache where feed_id = $1', [f.id])).rows[0];
      const r = ((c?.records ?? []) as Lead[]).find(x => x.externalId === req.body.externalId); if (!r) throw notFound('feed_record');
      const ins = (await insertLead(t, a.userId, req.body.businessId, `feed:${f.id}`, r)).rows[0];
      return ins ?? (await t.query('select id from grant_leads where business_id = $1 and origin = $2 and external_id = $3', [req.body.businessId, `feed:${f.id}`, r.externalId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.delete('/leads/:lid', { schema: { tags: ['grants'], params: z.object({ lid: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('delete from grant_leads where id = $1', [req.params.lid])).rowCount) throw notFound('lead');
      return { ok: true };
    });
  });
  app.post('/leads/:lid/acquire', { schema: { tags: ['grants'], params: z.object({ lid: uuid }), body: z.object({ sectorCode: z.enum(GRANT_SECTORS.map(x => x.code) as [string, ...string[]]).optional(),
    applicantType: z.enum(GRANT_APPLICANT_TYPES as [string, ...string[]]).optional() }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      const l = (await t.query('select * from grant_leads where id = $1', [req.params.lid])).rows[0]; if (!l) throw notFound('lead');
      if (l.project_id && (await t.query('select 1 from grant_projects where id = $1', [l.project_id])).rowCount) throw bad('lead_started', 'A project was already started from this opportunity.');
      const r = await startFromOpportunity(t, a.userId, { businessId: l.business_id, title: String(l.title).slice(0, 140), number: l.number ?? undefined, agency: String(l.issuer).slice(0, 160),
        closeDate: toDate(l.close_date), url: String(l.url).slice(0, 400), sectorCode: req.body.sectorCode, applicantType: req.body.applicantType,
        source: l.origin === 'csv' ? 'csv' : l.origin.startsWith('feed:') ? 'feed' : 'manual', fundingType: l.funding_type ?? undefined });
      await t.query('update grant_leads set project_id = $2 where id = $1', [l.id, r.id]);
      return r;
    });
    return reply.code(201).send(out);
  });

  // Document vault with file checks.
  app.post('/projects/:id/documents', { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: z.object({ title: z.string().trim().min(2).max(200), kind: opt(80), version: opt(60),
    required: z.boolean().default(false), notes: opt(2000), pageLimit: z.number().int().positive().max(10000).optional(), validUntil: day.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      return (await t.query('insert into grant_documents(project_id, title, kind, version, required, notes, added_by, page_limit, valid_until) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id',
        [req.params.id, b.title, b.kind ?? null, b.version ?? null, b.required, b.notes ?? null, a.userId, b.pageLimit ?? null, b.validUntil ?? null])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/projects/:id/documents/:did/file', { bodyLimit: 8 * 1024 * 1024, schema: { tags: ['grants'], params: z.object({ id: uuid, did: uuid }), body: z.object({ filename: z.string().min(3).max(200), base64: z.string().min(4).max(7 * 1024 * 1024) }) } }, async (req) => {
    req.requireUser();
    let f; try { f = validateAttachment(req.body.filename, req.body.base64); } catch (e) { return docErr(e); }
    let scanned = false; try { scanned = await scanAttachment(f.bytes); } catch (e) { return docErr(e); }
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      // PDF page count from the page objects in the file; other types are counted by the member.
      const pages = f.ext === 'pdf' ? (f.bytes.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length : null;
      const r = await t.query(`update grant_documents set bytes = $3, filename = $4, content_type = $5, size_bytes = $6, sha256 = $7, scanned = $8, uploaded_at = now(), status = 'uploaded', page_count = $9
        where id = $1 and project_id = $2`, [req.params.did, req.params.id, f.bytes, f.name, f.contentType, f.bytes.length, f.sha256, scanned, pages]);
      if (!r.rowCount) throw notFound('document');
      return { ok: true, filename: f.name, sizeBytes: f.bytes.length, sha256: f.sha256, scanned, status: 'uploaded', pageCount: pages };
    });
  });
  app.get('/projects/:id/documents/:did/file', { schema: { tags: ['grants'], params: z.object({ id: uuid, did: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const d = await app.db.tx(req.ctx(), async t => (await t.query('select filename, content_type, bytes, sha256 from grant_documents where id = $1 and project_id = $2 and bytes is not null', [req.params.did, req.params.id])).rows[0]);
    if (!d) throw notFound('document');
    return reply.header('content-type', d.content_type).header('x-sha256', d.sha256).header('content-disposition', `attachment; filename="${String(d.filename).replace(/"/g, '')}"`).send(d.bytes);
  });
  app.patch('/projects/:id/documents/:did', { schema: { tags: ['grants'], params: z.object({ id: uuid, did: uuid }), body: z.object({ status: z.enum(['missing', 'uploaded', 'verified', 'signed_externally']).optional(),
    required: z.boolean().optional(), version: opt(60), notes: opt(2000), pageLimit: z.number().int().positive().max(10000).optional(), pageCount: z.number().int().min(0).optional(), validUntil: day.optional().or(z.literal('')) }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      if (b.status === 'verified' || b.status === 'signed_externally') await manager(t, req.params.id, 'verifies documents'); else await access(t, req.params.id);
      const d = (await t.query('select bytes is not null has, page_limit, page_count from grant_documents where id = $1 and project_id = $2', [req.params.did, req.params.id])).rows[0];
      if (!d) throw notFound('document');
      const lim = b.pageLimit ?? d.page_limit; const cnt = b.pageCount ?? d.page_count;
      if ((b.status === 'verified' || b.status === 'signed_externally') && lim && cnt != null && cnt > lim) throw bad('over_page_limit', `The file has ${cnt} pages and the limit is ${lim}.`);
      if (b.status && b.status !== 'missing' && !d.has) throw bad('upload_first', 'Upload the file before marking it uploaded, verified or signed.');
      if (b.status === 'missing') await t.query('update grant_documents set bytes = null, filename = null, content_type = null, size_bytes = null, sha256 = null, scanned = false, uploaded_at = null where id = $1', [req.params.did]);
      const sets: string[] = []; const vals: unknown[] = [req.params.did];
      for (const [k, c] of [['status', 'status'], ['required', 'required'], ['version', 'version'], ['notes', 'notes'], ['pageLimit', 'page_limit'], ['pageCount', 'page_count'], ['validUntil', 'valid_until']] as const) if (b[k] !== undefined) { vals.push(b[k] === '' ? null : b[k]); sets.push(`${c} = $${vals.length}`); }
      if (sets.length) await t.query(`update grant_documents set ${sets.join(', ')} where id = $1`, vals);
      return { ok: true };
    });
  });
  app.delete('/projects/:id/documents/:did', { schema: { tags: ['grants'], params: z.object({ id: uuid, did: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      if (!(await t.query('delete from grant_documents where id = $1 and project_id = $2', [req.params.did, req.params.id])).rowCount) throw notFound('document');
      return { ok: true };
    });
  });

  // Registers: forms, reviews, measures, risks, partners, reports.
  for (const [path, reg] of Object.entries(REGS)) {
    const fieldsToRow = (b: Record<string, any>) => { const row: Record<string, any> = {}; for (const [k, c] of Object.entries(reg.cols)) if (b[k] !== undefined) row[c] = b[k] === '' ? null : Array.isArray(b[k]) ? JSON.stringify(b[k]) : b[k]; return row; };
    app.post(`/projects/:id/${path}`, { schema: { tags: ['grants'], params: z.object({ id: uuid }), body: reg.body } }, async (req, reply) => {
      const a = req.requireUser(); const row = fieldsToRow(reg.prep ? reg.prep(req.body) : req.body as any);
      const out = await app.db.tx(req.ctx(), async t => {
        await access(t, req.params.id);
        await inProject(t, 'grant_sources', row.source_id, req.params.id); await inProject(t, 'grant_documents', row.document_id, req.params.id);
        if (reg.check) await reg.check(t, req.params.id, row);
        const cols = Object.keys(row); const vals = [req.params.id, a.userId, ...cols.map(c => row[c])];
        return (await t.query(`insert into ${reg.table}(project_id, added_by${cols.map(c => ', ' + c).join('')}) values ($1,$2${cols.map((_, i) => `,$${i + 3}`).join('')}) returning id`, vals)).rows[0];
      });
      return reply.code(201).send(out);
    });
    app.patch(`/projects/:id/${path}/:rid`, { schema: { tags: ['grants'], params: z.object({ id: uuid, rid: uuid }), body: reg.body.partial() } }, async (req) => {
      req.requireUser(); const row = fieldsToRow(reg.prep ? reg.prep(req.body) : req.body as any);
      return app.db.tx(req.ctx(), async t => {
        await access(t, req.params.id);
        const cur = (await t.query(`select * from ${reg.table} where id = $1 and project_id = $2`, [req.params.rid, req.params.id])).rows[0]; if (!cur) throw notFound(path);
        await inProject(t, 'grant_sources', row.source_id, req.params.id); await inProject(t, 'grant_documents', row.document_id, req.params.id);
        if (reg.check) await reg.check(t, req.params.id, { ...cur, ...row });
        const cols = Object.keys(row); if (!cols.length) return { ok: true };
        await t.query(`update ${reg.table} set ${cols.map((c, i) => `${c} = $${i + 3}`).join(', ')} where id = $1 and project_id = $2`, [req.params.rid, req.params.id, ...cols.map(c => row[c])]);
        return { ok: true };
      });
    });
    app.delete(`/projects/:id/${path}/:rid`, { schema: { tags: ['grants'], params: z.object({ id: uuid, rid: uuid }) } }, async (req) => {
      req.requireUser();
      return app.db.tx(req.ctx(), async t => {
        await access(t, req.params.id);
        if (!(await t.query(`delete from ${reg.table} where id = $1 and project_id = $2`, [req.params.rid, req.params.id])).rowCount) throw notFound(path);
        return { ok: true };
      });
    });
  }

  // Expense status. A verified expense needs award terms that an owner has reviewed.
  app.patch('/projects/:id/expenses/:xid', { schema: { tags: ['grants'], params: z.object({ id: uuid, xid: uuid }), body: z.object({ status: z.enum(['pending', 'verified', 'rejected']).optional(),
    funding: z.enum(['requested', 'cash', 'inkind', 'other']).optional(), sourceId: uuid.optional().or(z.literal('')) }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await access(t, req.params.id);
      await inProject(t, 'grant_sources', b.sourceId || null, req.params.id);
      if (b.status === 'verified' && !(await t.query(`select 1 from grant_award_events where project_id = $1 and kind = 'award_terms' and owner_reviewed_at is not null`, [req.params.id])).rowCount)
        throw bad('agreement_required', 'Record the award terms and have an owner review them before verifying expenses.');
      const sets: string[] = []; const vals: unknown[] = [req.params.xid, req.params.id];
      if (b.status) { vals.push(b.status); sets.push(`status = $${vals.length}`); }
      if (b.funding) { vals.push(b.funding); sets.push(`funding = $${vals.length}`); }
      if (b.sourceId !== undefined) { vals.push(b.sourceId || null); sets.push(`source_id = $${vals.length}`); }
      if (!sets.length) return { ok: true };
      if (!(await t.query(`update grant_expenses set ${sets.join(', ')} where id = $1 and project_id = $2`, vals)).rowCount) throw notFound('expense');
      return { ok: true };
    });
  });

  app.get('/analytics', { schema: { tags: ['grants'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const p = (await t.query(`select pipeline, count(*)::int n, coalesce(sum(award_cents) filter (where decision = 'awarded'), 0)::bigint awarded,
        count(*) filter (where decision = 'awarded')::int won, count(*) filter (where decision = 'declined')::int lost from grant_projects group by pipeline`)).rows;
      const total = p.reduce((s: number, r: any) => s + r.n, 0); const won = p.reduce((s: number, r: any) => s + r.won, 0); const lost = p.reduce((s: number, r: any) => s + r.lost, 0);
      const soon = Number((await t.query(`select count(*) c from grant_projects where close_at between now() and now() + interval '30 days' and pipeline in ('researching','preparing')`)).rows[0].c);
      const openTasks = Number((await t.query('select count(*) c from grant_tasks where done_at is null')).rows[0].c);
      const leads = Number((await t.query('select count(*) c from grant_leads')).rows[0].c);
      return { projects: total, byPipeline: Object.fromEntries(p.map((r: any) => [r.pipeline, r.n])), awardedCents: p.reduce((s: number, r: any) => s + Number(r.awarded), 0),
        decided: won + lost, won, declined: lost, winRatePct: won + lost ? Math.round((won / (won + lost)) * 1000) / 10 : null, deadlinesNext30Days: soon, openTasks, savedOpportunities: leads,
        note: 'Counts come from your own projects. A win rate describes past decisions only and is not a prediction.' };
    });
  });

  // Calendar file of deadlines, task and award dates, and report due dates, with iCalendar text escaped.
  app.get('/calendar.ics', { schema: { tags: ['grants'] } }, async (req, reply) => {
    req.requireUser();
    const rows = await app.db.tx(req.ctx(), async t => (await t.query(`
      select 'deadline-' || id id, to_char(close_at at time zone 'America/Chicago','YYYYMMDD') d, 'Application deadline: ' || name title, 'Verify the time and time zone in the controlling notice' descr from grant_projects where close_at is not null
      union all select 'task-' || k.id, to_char(k.due_on,'YYYYMMDD'), 'Grant task: ' || k.title, g.name from grant_tasks k join grant_projects g on g.id = k.project_id where k.due_on is not null and k.done_at is null
      union all select 'award-' || e.id, to_char(e.due_on,'YYYYMMDD'), e.title, g.name from grant_award_events e join grant_projects g on g.id = e.project_id where e.due_on is not null
      union all select 'report-' || r.id, to_char(r.due_on,'YYYYMMDD'), 'Award report due: ' || r.title, g.name from grant_reports r join grant_projects g on g.id = r.project_id where r.due_on is not null and r.status not in ('filed_externally','accepted')
      order by 2 limit 1000`)).rows);
    const esc = (s: string) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//THE NET//Grant agent//EN', 'CALSCALE:GREGORIAN',
      ...rows.flatMap((r: any) => ['BEGIN:VEVENT', `UID:${r.id}@thenetdfw.com`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${r.d}`, `SUMMARY:${esc(r.title)}`, `DESCRIPTION:${esc(r.descr)}`, 'END:VEVENT']), 'END:VCALENDAR'];
    return reply.header('content-type', 'text/calendar; charset=utf-8').header('content-disposition', 'attachment; filename="grant-dates.ics"').send(lines.join('\r\n') + '\r\n');
  });
};
