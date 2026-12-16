import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { parseCsv, toCsv } from '../../lib/csv.js';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import type { Tx } from '../../db.js';
import { emit } from '../../lib/workflows/engine.js';
import { ensurePipeline } from './crm.js';

// Texas business marketing (Steven 2026-12-16: "in the CRM make sure we can market all buisness in the texas area"; card answer
// "Texas public list plus regions"). The business loads a list it has the right to use into its own private CRM as companies,
// then picks businesses by state, county, city, ZIP, NAICS or a saved region, adds them to the Prospecting pipeline or exports them.
// The Texas Comptroller's Active Sales Tax Permit Holders file has no email addresses or phone numbers, so nothing here sends anything.

const uuid = z.string().uuid();
const P = z.object({ businessId: uuid });
export const TX_FIELDS = ['taxpayer_number', 'outlet_number', 'name', 'street', 'city', 'state', 'zip', 'county', 'naics', 'phone', 'website'] as const;
type Field = typeof TX_FIELDS[number];
// Header names are compared after lower-casing and removing everything but letters and digits.
const ALIASES: Record<Field, string[]> = {
  taxpayer_number: ['taxpayernumber', 'taxpayerid', 'taxid'],
  outlet_number: ['outletnumber', 'locationnumber'],
  name: ['outletname', 'taxpayername', 'name', 'business', 'businessname', 'company', 'companyname'],
  street: ['outletaddress', 'taxpayeraddress', 'address', 'streetaddress', 'street'],
  city: ['outletcity', 'taxpayercity', 'city'],
  state: ['outletstate', 'taxpayerstate', 'state'],
  zip: ['outletzipcode', 'taxpayerzipcode', 'zip', 'zipcode', 'postalcode'],
  county: ['outletcountycode', 'taxpayercountycode', 'county', 'countycode', 'countyname'],
  naics: ['outletnaicscode', 'naicscode', 'naics'],
  phone: ['phone', 'telephone', 'phonenumber'],
  website: ['website', 'url', 'web'],
};
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');
const mappingSchema = z.record(z.enum(TX_FIELDS), z.number().int().min(0).max(200));

async function role(t: Tx, businessId: string) {
  const r = (await t.query('select app.biz_role($1) as r, app.admin_granted($1) as g', [businessId])).rows[0];
  if (!r.r && !r.g) throw forbidden();
  return r.r as string | null;
}
async function ownerOrManager(t: Tx, businessId: string) {
  const r = await role(t, businessId);
  if (!['owner', 'manager'].includes(r ?? '')) throw forbidden('crm_texas_owner_manager', 'Owners and managers load lists and change regions.');
}

export function guessMapping(header: string[]) {
  const h = header.map(norm); const m: Partial<Record<Field, number>> = {};
  for (const f of TX_FIELDS) for (const a of ALIASES[f]) { const i = h.indexOf(a); if (i >= 0 && m[f] == null) { m[f] = i; break; } }
  return m;
}

type Parsed = { row: number; externalId: string | null; name: string; street: string | null; city: string | null; state: string | null; zip: string | null;
  county: string | null; naics: string | null; phone: string | null; website: string | null; problems: string[] };

function readRows(csv: string, mapping?: Partial<Record<Field, number>>) {
  let rows: string[][];
  try { rows = parseCsv(csv); } catch { throw bad('import_too_large', 'Load up to 5,000 rows at a time. Split a larger file and load each part.'); }
  if (rows.length < 2) throw bad('import_empty', 'The file needs a header row and at least one business.');
  const header = rows[0]!;
  const map = mapping ?? guessMapping(header);
  const out: Parsed[] = [];
  for (const [n, r] of rows.slice(1).entries()) {
    const get = (f: Field) => { const i = map[f]; return i != null ? (r[i] ?? '').trim().replace(/\s+/g, ' ') : ''; };
    const problems: string[] = [];
    const name = get('name').slice(0, 200);
    if (!name) problems.push('no business name');
    let zip = get('zip').replace(/\s/g, '');
    if (/^\d{9}$/.test(zip)) zip = zip.slice(0, 5) + '-' + zip.slice(5);
    if (zip && !/^\d{5}(-\d{4})?$/.test(zip)) { problems.push('ZIP code is not 5 or 9 digits'); zip = ''; }
    const naics = get('naics').replace(/\D/g, '');
    const naicsOk = /^\d{2,6}$/.test(naics);
    if (get('naics') && !naicsOk) problems.push('NAICS code is not 2 to 6 digits');
    const tp = get('taxpayer_number'); const outlet = get('outlet_number');
    out.push({ row: n + 2, externalId: tp ? (outlet ? `${tp}-${outlet}` : tp).slice(0, 60) : null, name,
      street: get('street').slice(0, 200) || null, city: get('city').slice(0, 80) || null, state: get('state').toUpperCase().slice(0, 20) || null,
      zip: zip || null, county: get('county').slice(0, 60) || null, naics: naicsOk ? naics : null, phone: get('phone').slice(0, 30) || null,
      website: get('website').slice(0, 200) || null, problems });
  }
  return { header, mapping: map, rows: out };
}

// Query strings carry 'true' and 'false'; z.coerce.boolean would read 'false' as true. JSON bodies carry real booleans.
const flag = z.union([z.boolean(), z.enum(['true', 'false', '1', '0']).transform(v => v === 'true' || v === '1')]);
const filterSchema = z.object({
  state: z.string().max(20).optional(), county: z.string().max(400).optional(), city: z.string().max(400).optional(), zip: z.string().max(400).optional(),
  naics: z.string().max(60).optional(), q: z.string().max(100).optional(), regionId: uuid.optional(), listSource: z.string().max(120).optional(),
  includeDoNotContact: flag.default(false), onlyDoNotContact: flag.default(false), onlyListed: flag.default(true),
});
type Filter = z.infer<typeof filterSchema>;
const list = (s?: string) => (s ?? '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 100);

async function whereFor(t: Tx, businessId: string, f: Filter) {
  const w: string[] = ['c.business_id = $1', 'c.archived_at is null']; const v: unknown[] = [businessId];
  const add = (sql: string, val: unknown) => { v.push(val); w.push(sql.replace(/\?/g, `$${v.length}`)); };
  if (f.onlyListed) w.push('c.list_source is not null');
  if (f.onlyDoNotContact) w.push('c.do_not_contact');
  else if (!f.includeDoNotContact) w.push('not c.do_not_contact');
  if (f.state) add('upper(c.state) = upper(?)', f.state);
  if (list(f.county).length) add('lower(c.county) = any(?)', list(f.county).map(x => x.toLowerCase()));
  if (list(f.city).length) add('lower(c.city) = any(?)', list(f.city).map(x => x.toLowerCase()));
  if (list(f.zip).length) add('c.zip like any(?)', list(f.zip).map(x => x.replace(/[^0-9-]/g, '') + '%'));
  if (f.naics) add("c.naics like any(?)", list(f.naics).map(x => x.replace(/\D/g, '') + '%'));
  if (f.q) add("c.name ilike ?", '%' + f.q.replace(/[\\%_]/g, m => '\\' + m) + '%');
  if (f.listSource) add('c.list_source = ?', f.listSource);
  if (f.regionId) {
    const r = (await t.query('select * from crm_regions where id = $1 and business_id = $2', [f.regionId, businessId])).rows[0];
    if (!r) throw notFound('region');
    v.push(r.counties.map((x: string) => x.toLowerCase())); const a = v.length;
    v.push(r.cities.map((x: string) => x.toLowerCase())); const b = v.length;
    v.push(r.zip_prefixes.map((x: string) => x + '%')); const c = v.length;
    w.push(`(lower(c.county) = any($${a}) or lower(c.city) = any($${b}) or c.zip like any($${c}))`);
  }
  return { where: w.join(' and '), values: v };
}

const companyView = (c: any) => ({ id: c.id, name: c.name, street: c.street, city: c.city, county: c.county, state: c.state, zip: c.zip, naics: c.naics,
  phone: c.phone, website: c.website, externalId: c.external_id, listSource: c.list_source, doNotContact: c.do_not_contact, doNotContactReason: c.do_not_contact_reason,
  inProspecting: !!c.in_prospecting, createdAt: c.created_at });
const regionView = (r: any) => ({ id: r.id, name: r.name, counties: r.counties, cities: r.cities, zipPrefixes: r.zip_prefixes, createdAt: r.created_at, updatedAt: r.updated_at });

export const crmTexasRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---------------------------------------------------------------- loading a list
  app.post('/:businessId/texas/import/preview', { bodyLimit: 4_500_000, config: { rateLimit: { max: 40, timeWindow: '1 hour' } }, schema: { tags: ['crm'], params: P,
    body: z.object({ csv: z.string().max(4_000_000), mapping: mappingSchema.optional() }) } }, async (req) => {
    req.requireUser();
    const parsed = readRows(req.body.csv, req.body.mapping);
    return app.db.tx(req.ctx(), async t => {
      await ownerOrManager(t, req.params.businessId);
      const ids = parsed.rows.map(r => r.externalId).filter(Boolean) as string[];
      const existing = ids.length ? new Set((await t.query('select external_id from crm_companies where business_id = $1 and external_id = any($2)', [req.params.businessId, ids])).rows.map(x => x.external_id)) : new Set();
      const seen = new Set<string>(); let inFile = 0;
      for (const r of parsed.rows) { const k = r.externalId ?? `${r.name.toLowerCase()}|${r.zip ?? ''}`; if (seen.has(k)) inFile++; seen.add(k); }
      return { header: parsed.header, mapping: parsed.mapping, fields: TX_FIELDS, total: parsed.rows.length,
        usable: parsed.rows.filter(r => r.name).length, withProblems: parsed.rows.filter(r => r.problems.length).length,
        alreadyLoaded: parsed.rows.filter(r => r.externalId && existing.has(r.externalId)).length, duplicateInFile: inFile,
        hasEmailColumn: parsed.header.some(h => /e-?mail/i.test(h)), sample: parsed.rows.slice(0, 25) };
    });
  });

  app.post('/:businessId/texas/import/commit', { bodyLimit: 4_500_000, config: { rateLimit: { max: 40, timeWindow: '1 hour' } }, schema: { tags: ['crm'], params: P,
    body: z.object({ csv: z.string().max(4_000_000), mapping: mappingSchema.optional(), listSource: z.string().trim().min(1).max(120),
      rightToUse: z.literal(true) }) } }, async (req) => {
    const a = req.requireUser();
    const parsed = readRows(req.body.csv, req.body.mapping);
    return app.db.tx(req.ctx(), async t => {
      await ownerOrManager(t, req.params.businessId);
      let created = 0, updated = 0, skipped = 0; const seen = new Set<string>();
      for (const r of parsed.rows) {
        if (!r.name) { skipped++; continue; }
        const key = r.externalId ?? `${r.name.toLowerCase()}|${r.zip ?? ''}`;
        if (seen.has(key)) { skipped++; continue; } seen.add(key);
        const prior = r.externalId
          ? (await t.query('select id from crm_companies where business_id = $1 and external_id = $2', [req.params.businessId, r.externalId])).rows[0]
          : (await t.query('select id from crm_companies where business_id = $1 and lower(name) = lower($2) and coalesce(zip, \'\') = $3 and archived_at is null limit 1', [req.params.businessId, r.name, r.zip ?? ''])).rows[0];
        // A reload refreshes the address fields. It never clears do-not-contact, tags, owner or notes.
        if (prior) {
          await t.query(`update crm_companies set name = $3, street = coalesce($4, street), city = coalesce($5, city), state = coalesce($6, state), zip = coalesce($7, zip),
            county = coalesce($8, county), naics = coalesce($9, naics), phone = coalesce(phone, $10), website = coalesce(website, $11), list_source = $12,
            external_id = coalesce(external_id, $13), address = concat_ws(', ', coalesce($4, street), coalesce($5, city), concat_ws(' ', coalesce($6, state), coalesce($7, zip)))
            where id = $1 and business_id = $2`, [prior.id, req.params.businessId, r.name, r.street, r.city, r.state, r.zip, r.county, r.naics, r.phone, r.website, req.body.listSource, r.externalId]);
          updated++;
        } else {
          await t.query(`insert into crm_companies(business_id, name, street, city, state, zip, county, naics, phone, website, list_source, external_id, address, tags, owner_user_id, created_by)
            values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, nullif(concat_ws(', ', $3::text, $4::text, nullif(concat_ws(' ', $5::text, $6::text), '')), ''), $13, null, $14)`,
            [req.params.businessId, r.name, r.street, r.city, r.state, r.zip, r.county, r.naics, r.phone, r.website, req.body.listSource, r.externalId,
              r.state?.toUpperCase() === 'TX' ? ['Texas list'] : ['Business list'], a.userId]);
          created++;
        }
      }
      await audit(t, { actor: a.userId, action: 'crm.texas_import', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId,
        detail: { created, updated, skipped, listSource: req.body.listSource } });
      return { created, updated, skipped };
    });
  });

  // ---------------------------------------------------------------- picking businesses
  app.get('/:businessId/texas', { schema: { tags: ['crm'], params: P, querystring: filterSchema.extend({ limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const { where, values } = await whereFor(t, req.params.businessId, req.query);
      const n = values.length;
      const items = await t.query(`select c.*, exists(select 1 from crm_opportunities o join crm_pipelines p on p.id = o.pipeline_id
          where o.company_id = c.id and p.kind = 'prospecting' and o.status = 'open') in_prospecting
        from crm_companies c where ${where} order by c.name, c.id limit $${n + 1} offset $${n + 2}`, [...values, req.query.limit, req.query.offset]);
      const total = (await t.query(`select count(*)::int n from crm_companies c where ${where}`, values)).rows[0].n;
      const byCounty = (await t.query(`select coalesce(c.county, '') k, count(*)::int n from crm_companies c where ${where} group by 1 order by 2 desc, 1 limit 60`, values)).rows;
      const byCity = (await t.query(`select coalesce(c.city, '') k, count(*)::int n from crm_companies c where ${where} group by 1 order by 2 desc, 1 limit 60`, values)).rows;
      return { total, items: items.rows.map(companyView), byCounty: byCounty.map(x => ({ county: x.k, count: x.n })), byCity: byCity.map(x => ({ city: x.k, count: x.n })) };
    });
  });

  // Counties, cities and ZIP prefixes that appear in the business's own loaded list, for building regions.
  app.get('/:businessId/texas/places', { schema: { tags: ['crm'], params: P, querystring: z.object({ state: z.string().max(20).optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const s = req.query.state ?? null;
      const q = (col: string) => t.query(`select ${col} k, count(*)::int n from crm_companies where business_id = $1 and archived_at is null and list_source is not null
        and ${col} is not null and ($2::text is null or upper(state) = upper($2)) group by 1 order by 1 limit 2000`, [req.params.businessId, s]);
      // One transaction client runs one query at a time.
      const counties = await q('county'); const cities = await q('city'); const zips = await q('left(zip, 3)');
      const sources = await t.query('select list_source k, count(*)::int n from crm_companies where business_id = $1 and list_source is not null and archived_at is null group by 1 order by 1', [req.params.businessId]);
      return { counties: counties.rows.map(x => ({ value: x.k, count: x.n })), cities: cities.rows.map(x => ({ value: x.k, count: x.n })),
        zipPrefixes: zips.rows.map(x => ({ value: x.k, count: x.n })), listSources: sources.rows.map(x => ({ value: x.k, count: x.n })) };
    });
  });

  app.get('/:businessId/texas/export.csv', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } }, schema: { tags: ['crm'], params: P, querystring: filterSchema } }, async (req, reply) => {
    const a = req.requireUser();
    const csv = await app.db.tx(req.ctx(), async t => {
      await ownerOrManager(t, req.params.businessId);
      // Do-not-contact businesses never leave in an export, whatever the filter says.
      const { where, values } = await whereFor(t, req.params.businessId, { ...req.query, includeDoNotContact: false, onlyDoNotContact: false });
      const r = await t.query(`select c.* from crm_companies c where ${where} order by c.name, c.id limit 50000`, values);
      await audit(t, { actor: a.userId, action: 'crm.texas_export', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId, detail: { rows: r.rowCount } });
      return toCsv(['Business name', 'Street', 'City', 'County', 'State', 'ZIP', 'NAICS', 'Phone', 'Website', 'List'],
        r.rows.map(c => [c.name, c.street, c.city, c.county, c.state, c.zip, c.naics, c.phone, c.website, c.list_source]));
    });
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="business-list.csv"').send(csv);
  });

  // ---------------------------------------------------------------- acting on the picked businesses
  const pick = z.object({ companyIds: z.array(uuid).min(1).max(500).optional(), filter: filterSchema.optional() })
    .refine(x => !!x.companyIds !== !!x.filter, { message: 'Send either companyIds or filter.' });
  async function picked(t: Tx, businessId: string, b: z.infer<typeof pick>, max: number) {
    if (b.companyIds) return (await t.query('select * from crm_companies where business_id = $1 and id = any($2) and archived_at is null', [businessId, b.companyIds])).rows;
    const { where, values } = await whereFor(t, businessId, b.filter!);
    return (await t.query(`select c.* from crm_companies c where ${where} order by c.name, c.id limit ${max + 1}`, values)).rows;
  }

  app.post('/:businessId/texas/prospect', { schema: { tags: ['crm'], params: P, body: pick } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await ownerOrManager(t, req.params.businessId);
      const rows = await picked(t, req.params.businessId, req.body, 2000);
      if (rows.length > 2000) throw bad('too_many', 'Add up to 2,000 businesses at a time. Narrow the filter.');
      const pipe = await ensurePipeline(t, req.params.businessId, 'prospecting');
      const first = pipe.stages[0];
      let added = 0, already = 0, doNotContact = 0;
      for (const c of rows) {
        if (c.do_not_contact) { doNotContact++; continue; }
        const open = (await t.query("select 1 from crm_opportunities where business_id = $1 and pipeline_id = $2 and company_id = $3 and status = 'open' limit 1", [req.params.businessId, pipe.id, c.id])).rowCount;
        if (open) { already++; continue; }
        const o = await t.query(`insert into crm_opportunities(business_id, pipeline_id, stage_key, name, company_id, probability, owner_user_id, source, created_by)
          values ($1,$2,$3,$4,$5,$6,$7,'business_list',$7) returning id`, [req.params.businessId, pipe.id, first.key, c.name, c.id, first.probability, a.userId]);
        await emit(t, req.params.businessId, 'opportunity.created', { opportunityId: o.rows[0].id, payload: { pipelineId: pipe.id, stage: first.key } });
        added++;
      }
      await audit(t, { actor: a.userId, action: 'crm.texas_prospect', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId, detail: { added, already, doNotContact } });
      return { added, alreadyInProspecting: already, skippedDoNotContact: doNotContact, pipelineId: pipe.id };
    });
  });

  app.post('/:businessId/texas/do-not-contact', { schema: { tags: ['crm'], params: P, body: z.object({ companyIds: z.array(uuid).min(1).max(500), on: z.boolean(),
    reason: z.string().trim().max(200).optional() }) } }, async (req) => {
    const a = req.requireUser();
    if (req.body.on && !req.body.reason) throw bad('reason_required', 'Say why this business should not be contacted.');
    return app.db.tx(req.ctx(), async t => {
      await ownerOrManager(t, req.params.businessId);
      const r = await t.query('update crm_companies set do_not_contact = $3, do_not_contact_reason = $4 where business_id = $1 and id = any($2) returning id',
        [req.params.businessId, req.body.companyIds, req.body.on, req.body.on ? req.body.reason : null]);
      await audit(t, { actor: a.userId, action: req.body.on ? 'crm.company_dnc_on' : 'crm.company_dnc_off', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId,
        detail: { count: r.rowCount, reason: req.body.reason ?? null } });
      return { changed: r.rowCount };
    });
  });

  // ---------------------------------------------------------------- regions
  const regionBody = z.object({ name: z.string().trim().min(1).max(80), counties: z.array(z.string().trim().min(1).max(60)).max(300).default([]),
    cities: z.array(z.string().trim().min(1).max(80)).max(300).default([]), zipPrefixes: z.array(z.string().regex(/^\d{3,5}$/)).max(300).default([]) })
    .refine(x => x.counties.length + x.cities.length + x.zipPrefixes.length > 0, { message: 'Pick at least one county, city or ZIP prefix.' });
  const RP = z.object({ businessId: uuid, regionId: uuid });

  app.get('/:businessId/regions', { schema: { tags: ['crm'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      return { regions: (await t.query('select * from crm_regions where business_id = $1 order by name', [req.params.businessId])).rows.map(regionView) };
    });
  });
  app.post('/:businessId/regions', { schema: { tags: ['crm'], params: P, body: regionBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await ownerOrManager(t, req.params.businessId);
      if ((await t.query('select 1 from crm_regions where business_id = $1 and lower(name) = lower($2)', [req.params.businessId, b.name])).rowCount) throw bad('region_name_taken', 'A region with that name already exists.');
      const r = await t.query('insert into crm_regions(business_id, name, counties, cities, zip_prefixes, created_by) values ($1,$2,$3,$4,$5,$6) returning *',
        [req.params.businessId, b.name, b.counties, b.cities, b.zipPrefixes, a.userId]);
      await audit(t, { actor: a.userId, action: 'crm.region_create', targetType: 'crm_region', targetId: r.rows[0].id, businessId: req.params.businessId });
      return { region: regionView(r.rows[0]) };
    });
    return reply.code(201).send(out);
  });
  app.put('/:businessId/regions/:regionId', { schema: { tags: ['crm'], params: RP, body: regionBody } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await ownerOrManager(t, req.params.businessId);
      const r = await t.query('update crm_regions set name = $3, counties = $4, cities = $5, zip_prefixes = $6 where id = $1 and business_id = $2 returning *',
        [req.params.regionId, req.params.businessId, b.name, b.counties, b.cities, b.zipPrefixes]);
      if (!r.rowCount) throw notFound('region');
      await audit(t, { actor: a.userId, action: 'crm.region_update', targetType: 'crm_region', targetId: req.params.regionId, businessId: req.params.businessId });
      return { region: regionView(r.rows[0]) };
    });
  });
  app.delete('/:businessId/regions/:regionId', { schema: { tags: ['crm'], params: RP } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await ownerOrManager(t, req.params.businessId);
      const r = await t.query('delete from crm_regions where id = $1 and business_id = $2', [req.params.regionId, req.params.businessId]);
      if (!r.rowCount) throw notFound('region');
      await audit(t, { actor: a.userId, action: 'crm.region_delete', targetType: 'crm_region', targetId: req.params.regionId, businessId: req.params.businessId });
      return { ok: true };
    });
  });
};
