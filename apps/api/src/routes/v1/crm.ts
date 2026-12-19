import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { parseCsv, toCsv } from '../../lib/csv.js';
import { ApiError, bad, forbidden, notFound } from '../../lib/errors.js';
import { validateAttachment, scanAttachment, DocError } from '../../lib/grant-scanner.js';
import { notify } from '../../lib/notify.js';
import { newToken } from '../../security/tokens.js';
import type { Tx } from '../../db.js';
import { checkContactLinkToken, emit } from '../../lib/workflows/engine.js';

// Private CRM for each business (Master Build Prompts 36). Row level security keeps every record inside its business;
// network administrators cannot read it without a break-glass grant.

const uuid = z.string().uuid();
const SOURCES = ['manual', 'import', 'referral', 'event', 'directory', 'storefront', 'spotlight', 'social', 'qr', 'matchmaker', 'email_campaign', 'website',
  'bring_three', 'bid', 'grant', 'sponsor', 'other'] as const;
// RR-112 (S25-0364 to S25-0372): campaign types, in the order members see them. Matches the member app (R-118).
export const CAMPAIGN_TYPES = ['product_launch', 'grand_opening', 'business_introduction', 'educational_video', 'event_promotion', 'business_anniversary',
  'community_initiative', 'special_offer', 'new_service_announcement'] as const;
// An empty value means no type; anything outside the list is refused.
const campaignType = z.union([z.enum(CAMPAIGN_TYPES), z.literal('')]).optional();
const CHANNELS = ['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube', 'x', 'threads', 'pinterest', 'snapchat', 'whatsapp', 'google_business', 'email', 'sms', 'event', 'qr', 'website', 'other'] as const;

export const DEFAULT_PIPELINES: Record<string, { name: string; stages: { key: string; name: string; probability: number; terminal?: 'won' | 'lost' }[] }> = {
  sales: { name: 'Sales', stages: [
    { key: 'new_lead', name: 'New lead', probability: 10 }, { key: 'contacted', name: 'Contacted', probability: 20 }, { key: 'qualified', name: 'Qualified', probability: 40 },
    { key: 'appointment', name: 'Appointment', probability: 50 }, { key: 'proposal', name: 'Proposal', probability: 60 }, { key: 'negotiation', name: 'Negotiation', probability: 80 },
    { key: 'follow_up', name: 'Follow-up required', probability: 30 }, { key: 'won', name: 'Won', probability: 100, terminal: 'won' }, { key: 'lost', name: 'Lost', probability: 0, terminal: 'lost' }] },
  prospecting: { name: 'Prospecting', stages: [
    { key: 'identified', name: 'Identified', probability: 5 }, { key: 'researched', name: 'Researched', probability: 10 }, { key: 'contacted', name: 'Contacted', probability: 20 },
    { key: 'converted', name: 'Converted to lead', probability: 100, terminal: 'won' }, { key: 'not_a_fit', name: 'Not a fit', probability: 0, terminal: 'lost' }] },
  bids: { name: 'Bids', stages: [
    { key: 'found', name: 'Found', probability: 5 }, { key: 'bid_decision', name: 'Bid or pass', probability: 10 }, { key: 'preparing', name: 'Preparing', probability: 20 },
    { key: 'submitted', name: 'Submitted', probability: 30 }, { key: 'awarded', name: 'Awarded', probability: 100, terminal: 'won' }, { key: 'not_awarded', name: 'Not awarded', probability: 0, terminal: 'lost' }] },
  grants: { name: 'Grants', stages: [
    { key: 'found', name: 'Found', probability: 5 }, { key: 'eligibility', name: 'Eligibility check', probability: 10 }, { key: 'writing', name: 'Writing', probability: 20 },
    { key: 'submitted', name: 'Submitted', probability: 30 }, { key: 'awarded', name: 'Awarded', probability: 100, terminal: 'won' }, { key: 'declined', name: 'Declined', probability: 0, terminal: 'lost' }] },
  renewals: { name: 'Renewals', stages: [
    { key: 'upcoming', name: 'Upcoming', probability: 70 }, { key: 'contacted', name: 'Contacted', probability: 80 },
    { key: 'renewed', name: 'Renewed', probability: 100, terminal: 'won' }, { key: 'not_renewed', name: 'Not renewed', probability: 0, terminal: 'lost' }] },
  membership: { name: 'Membership', stages: [
    { key: 'interested', name: 'Interested', probability: 20 }, { key: 'applied', name: 'Applied', probability: 50 },
    { key: 'joined', name: 'Joined', probability: 100, terminal: 'won' }, { key: 'declined', name: 'Declined', probability: 0, terminal: 'lost' }] },
};

const contactBody = z.object({
  firstName: z.string().trim().max(80).optional(), lastName: z.string().trim().max(80).optional(), email: z.string().email().max(254).optional(),
  phone: z.string().regex(/^\+?[0-9 ().-]{7,24}$/).optional(), title: z.string().max(120).optional(), companyId: uuid.nullable().optional(),
  source: z.enum(SOURCES).default('manual'), sourceDetail: z.string().max(200).optional(), ownerUserId: uuid.nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]), custom: z.record(z.string(), z.union([z.string().max(500), z.number(), z.boolean()])).default({}),
  emailOk: z.boolean().default(false), smsOk: z.boolean().default(false), doNotContact: z.boolean().default(false),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), timeZone: z.string().max(60).nullable().optional(),
});
// Edits carry only the fields sent. Defaults would otherwise silently reset permissions, tags and source on every edit.
const contactPatch = z.object({
  firstName: z.string().trim().max(80).optional(), lastName: z.string().trim().max(80).optional(), email: z.string().email().max(254).optional(),
  phone: z.string().regex(/^\+?[0-9 ().-]{7,24}$/).optional(), title: z.string().max(120).optional(), companyId: uuid.nullable().optional(),
  source: z.enum(SOURCES).optional(), sourceDetail: z.string().max(200).optional(), ownerUserId: uuid.nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(), custom: z.record(z.string(), z.union([z.string().max(500), z.number(), z.boolean()])).optional(),
  emailOk: z.boolean().optional(), smsOk: z.boolean().optional(), doNotContact: z.boolean().optional(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), timeZone: z.string().max(60).nullable().optional(),
});

const contactView = (c: any) => ({ id: c.id, firstName: c.first_name, lastName: c.last_name, email: c.email, phone: c.phone, title: c.title, companyId: c.company_id,
  companyName: c.company_name ?? null, source: c.source, sourceDetail: c.source_detail, ownerUserId: c.owner_user_id, tags: c.tags, custom: c.custom,
  emailOk: c.email_ok, smsOk: c.sms_ok, doNotContact: c.do_not_contact, birthDate: c.birth_date ? new Date(c.birth_date).toISOString().slice(0, 10) : null, timeZone: c.time_zone ?? null, engagementScore: c.engagement_score, linkedUserId: c.linked_user_id, linkedBusinessId: c.linked_business_id, manualMemberLink: !!c.manual_member_link,
  archivedAt: c.archived_at, createdAt: c.created_at, updatedAt: c.updated_at });

const normPhone = (p?: string | null) => p ? p.replace(/[^0-9+]/g, '').replace(/^\+?1(?=\d{10}$)/, '') : null;

const segmentFilter = z.object({ q: z.string().max(120).optional(), tag: z.string().max(40).optional(), ownerUserId: uuid.optional(), source: z.enum(SOURCES).optional() });

function contactWhere(businessId: string, f: z.infer<typeof segmentFilter>) {
  const w = ['c.business_id = $1', 'c.merged_into is null', 'c.archived_at is null']; const v: unknown[] = [businessId];
  if (f.q) { v.push('%' + f.q.replace(/[%_]/g, '') + '%'); w.push(`(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'') ilike $${v.length} or c.email::text ilike $${v.length} or co.name ilike $${v.length})`); }
  if (f.tag) { v.push(f.tag); w.push(`$${v.length} = any(c.tags)`); }
  if (f.ownerUserId) { v.push(f.ownerUserId); w.push(`c.owner_user_id = $${v.length}`); }
  if (f.source) { v.push(f.source); w.push(`c.source = $${v.length}`); }
  return { where: w.join(' and '), values: v };
}

async function role(t: Tx, businessId: string) {
  const r = (await t.query('select app.biz_role($1) as r, app.admin_granted($1) as g', [businessId])).rows[0];
  if (!r.r && !r.g) throw forbidden();
  return r.r as string | null;
}

export async function ensurePipeline(t: Tx, businessId: string, kind: keyof typeof DEFAULT_PIPELINES) {
  const p = (await t.query('select * from crm_pipelines where business_id = $1 and kind = $2 and archived_at is null order by created_at limit 1', [businessId, kind])).rows[0];
  if (p) return p;
  const d = DEFAULT_PIPELINES[kind]!;
  return (await t.query('insert into crm_pipelines(business_id, kind, name, stages) values ($1,$2,$3,$4) returning *', [businessId, kind, d.name, JSON.stringify(d.stages)])).rows[0];
}

/** Finds likely duplicates by email or phone inside one business. */
async function duplicatesOf(t: Tx, businessId: string, email?: string | null, phone?: string | null, except?: string) {
  const np = normPhone(phone);
  if (!email && !np) return [];
  const r = await t.query(`select id, first_name, last_name, email, phone from crm_contacts where business_id = $1 and merged_into is null and archived_at is null
    and ($2::text is not null and email = $2::citext or $3::text is not null and regexp_replace(regexp_replace(coalesce(phone,''), '[^0-9+]', '', 'g'), '^\\+?1(?=\\d{10}$)', '') = $3)
    and ($4::uuid is null or id <> $4)`, [businessId, email ?? null, np, except ?? null]);
  return r.rows;
}

/** Emits Contact Changed, Contact Tag and Contact DND events by comparing the record before and after an edit. */
async function emitContactChanges(t: Tx, businessId: string, before: any, after: any) {
  const fields = ['first_name', 'last_name', 'email', 'phone', 'title', 'company_id', 'source', 'source_detail', 'owner_user_id', 'custom', 'email_ok', 'sms_ok', 'do_not_contact', 'birth_date', 'time_zone']
    .filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  if (fields.length) await emit(t, businessId, 'contact.changed', { contactId: after.id, payload: { fields: fields.join(',') } });
  const lower = (x: string[]) => x.map(y => y.toLowerCase());
  for (const tag of after.tags.filter((x: string) => !lower(before.tags).includes(x.toLowerCase()))) await emit(t, businessId, 'contact.tag', { contactId: after.id, payload: { tag, action: 'added' } });
  for (const tag of before.tags.filter((x: string) => !lower(after.tags).includes(x.toLowerCase()))) await emit(t, businessId, 'contact.tag', { contactId: after.id, payload: { tag, action: 'removed' } });
  const ch = (k: string, channel: string) => before[k] !== after[k] ? emit(t, businessId, 'contact.dnd', { contactId: after.id, payload: { channel, dnd: k === 'do_not_contact' ? after[k] : !after[k] } }) : null;
  await ch('email_ok', 'email'); await ch('sms_ok', 'sms'); await ch('do_not_contact', 'all');
}

export const crmRoutes: FastifyPluginAsyncZod = async (app) => {
  const P = z.object({ businessId: uuid });

  // ---------------------------------------------------------------- contacts
  app.get('/:businessId/contacts', { schema: { tags: ['crm'], params: P, querystring: z.object({ q: z.string().max(120).optional(), tag: z.string().max(40).optional(),
    ownerUserId: uuid.optional(), source: z.enum(SOURCES).optional(), archived: z.coerce.boolean().default(false), limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(100000).default(0), segmentId: uuid.optional() }) } }, async (req) => {
    req.requireUser(); const q0 = req.query;
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      let q = q0;
      if (q0.segmentId) {
        const sg = (await t.query('select filter from crm_segments where id = $1 and business_id = $2', [q0.segmentId, req.params.businessId])).rows[0];
        if (!sg) throw notFound('segment');
        const f = segmentFilter.parse(sg.filter);
        q = { ...q0, q: q0.q ?? f.q, tag: q0.tag ?? f.tag, ownerUserId: q0.ownerUserId ?? f.ownerUserId, source: q0.source ?? f.source };
      }
      const w = ['c.business_id = $1', 'c.merged_into is null', q.archived ? 'c.archived_at is not null' : 'c.archived_at is null']; const v: unknown[] = [req.params.businessId];
      if (q.q) { v.push('%' + q.q.replace(/[%_]/g, '') + '%'); w.push(`(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'') ilike $${v.length} or c.email::text ilike $${v.length} or co.name ilike $${v.length})`); }
      if (q.tag) { v.push(q.tag); w.push(`$${v.length} = any(c.tags)`); }
      if (q.ownerUserId) { v.push(q.ownerUserId); w.push(`c.owner_user_id = $${v.length}`); }
      if (q.source) { v.push(q.source); w.push(`c.source = $${v.length}`); }
      v.push(q.limit, q.offset);
      const r = await t.query(`select c.*, co.name as company_name from crm_contacts c left join crm_companies co on co.id = c.company_id where ${w.join(' and ')}
        order by c.updated_at desc limit $${v.length - 1} offset $${v.length}`, v);
      return { contacts: r.rows.map(contactView) };
    });
  });

  // ---------------------------------------------------------------- saved segments (S25-0430)
  app.get('/:businessId/segments', { schema: { tags: ['crm'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const r = await t.query('select id, name, filter, created_by, created_at from crm_segments where business_id = $1 order by name', [req.params.businessId]);
      const out = [];
      for (const x of r.rows) {
        const f = segmentFilter.parse(x.filter);
        const { where, values } = contactWhere(req.params.businessId, f);
        const n = (await t.query(`select count(*)::int as n from crm_contacts c left join crm_companies co on co.id = c.company_id where ${where}`, values)).rows[0].n;
        out.push({ id: x.id, name: x.name, filter: f, contactCount: n, createdBy: x.created_by, createdAt: x.created_at });
      }
      return { segments: out };
    });
  });

  app.post('/:businessId/segments', { schema: { tags: ['crm'], params: P, body: z.object({ name: z.string().trim().min(1).max(80), filter: segmentFilter.default({}) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.filter.q && !b.filter.tag && !b.filter.ownerUserId && !b.filter.source) throw bad('segment_empty', 'Choose at least one filter before saving a segment.');
    return app.db.tx(req.ctx(), async t => {
      const r0 = await role(t, req.params.businessId);
      if (!r0 || !['owner', 'manager', 'sales_rep'].includes(r0)) throw forbidden();
      const dup = (await t.query('select 1 from crm_segments where business_id = $1 and lower(name) = lower($2)', [req.params.businessId, b.name])).rows[0];
      if (dup) throw bad('segment_name_taken', 'A segment with that name already exists.');
      const filter = Object.fromEntries(Object.entries(b.filter).filter(([, v]) => v !== undefined && v !== ''));
      const s = (await t.query('insert into crm_segments(business_id, name, filter, created_by) values ($1,$2,$3,$4) returning *',
        [req.params.businessId, b.name, JSON.stringify(filter), a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'crm.segment.create', targetType: 'crm_segment', targetId: s.id, businessId: req.params.businessId });
      reply.code(201); return { segment: { id: s.id, name: s.name, filter: s.filter } };
    });
  });

  app.delete('/:businessId/segments/:segmentId', { schema: { tags: ['crm'], params: P.extend({ segmentId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const r = await t.query('delete from crm_segments where id = $1 and business_id = $2 returning id', [req.params.segmentId, req.params.businessId]);
      if (!r.rowCount) throw notFound('segment');
      await audit(t, { actor: a.userId, action: 'crm.segment.delete', targetType: 'crm_segment', targetId: req.params.segmentId, businessId: req.params.businessId });
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- documents (S25-0425)
  const docErr = (e: unknown): never => { if (e instanceof DocError) throw new ApiError(e.status, e.code, e.message); throw e; };
  const docView = (d: any) => ({ id: d.id, title: d.title, filename: d.filename, contentType: d.content_type, sizeBytes: d.size_bytes, sha256: d.sha256, scanned: d.scanned,
    contactId: d.contact_id, opportunityId: d.opportunity_id, uploadedBy: d.uploaded_by, uploadedByName: d.uploader ?? null, createdAt: d.created_at });
  app.get('/:businessId/documents', { schema: { tags: ['crm'], params: P, querystring: z.object({ contactId: uuid.optional(), opportunityId: uuid.optional() }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const w = ['d.business_id = $1']; const v: unknown[] = [req.params.businessId];
      if (q.contactId) { v.push(q.contactId); w.push(`d.contact_id = $${v.length}`); }
      if (q.opportunityId) { v.push(q.opportunityId); w.push(`d.opportunity_id = $${v.length}`); }
      const r = await t.query(`select d.id, d.title, d.filename, d.content_type, d.size_bytes, d.sha256, d.scanned, d.contact_id, d.opportunity_id, d.uploaded_by, d.created_at,
          p.display_name as uploader from crm_documents d left join public_people p on p.id = d.uploaded_by where ${w.join(' and ')} order by d.created_at desc limit 200`, v);
      return { documents: r.rows.map(docView) };
    });
  });

  app.post('/:businessId/documents', { bodyLimit: 8 * 1024 * 1024, schema: { tags: ['crm'], params: P, body: z.object({ title: z.string().trim().max(200).optional(),
    contactId: uuid.optional(), opportunityId: uuid.optional(), filename: z.string().min(3).max(200), base64: z.string().min(4).max(7 * 1024 * 1024) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.contactId && !b.opportunityId) throw bad('document_target', 'Choose the contact or deal this document belongs with.');
    let f; try { f = validateAttachment(b.filename, b.base64); } catch (e) { return docErr(e); }
    let scanned = false; try { scanned = await scanAttachment(f.bytes); } catch (e) { return docErr(e); }
    return app.db.tx(req.ctx(), async t => {
      const r0 = await role(t, req.params.businessId);
      if (!r0 || !['owner', 'manager', 'sales_rep'].includes(r0)) throw forbidden();
      if (b.contactId && !(await t.query('select 1 from crm_contacts where id = $1 and business_id = $2', [b.contactId, req.params.businessId])).rowCount) throw notFound('contact');
      if (b.opportunityId && !(await t.query('select 1 from crm_opportunities where id = $1 and business_id = $2', [b.opportunityId, req.params.businessId])).rowCount) throw notFound('deal');
      const d = (await t.query(`insert into crm_documents(business_id, contact_id, opportunity_id, title, filename, content_type, bytes, size_bytes, sha256, scanned, uploaded_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id, title, filename, content_type, size_bytes, sha256, scanned, contact_id, opportunity_id, uploaded_by, created_at`,
        [req.params.businessId, b.contactId ?? null, b.opportunityId ?? null, b.title || f.name, f.name, f.contentType, f.bytes, f.bytes.length, f.sha256, scanned, a.userId])).rows[0];
      if (b.contactId) await t.query(`insert into crm_activities(business_id, contact_id, opportunity_id, kind, body, actor_user_id) values ($1,$2,$3,'file',$4,$5)`,
        [req.params.businessId, b.contactId, b.opportunityId ?? null, `Document added: ${d.title}`, a.userId]);
      await audit(t, { actor: a.userId, action: 'crm.document.add', targetType: 'crm_document', targetId: d.id, businessId: req.params.businessId, detail: { sha256: f.sha256 } });
      reply.code(201); return { document: docView(d) };
    });
  });

  app.get('/:businessId/documents/:documentId/file', { schema: { tags: ['crm'], params: P.extend({ documentId: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const d = await app.db.tx(req.ctx(), async t => { await role(t, req.params.businessId);
      return (await t.query('select filename, content_type, bytes, sha256 from crm_documents where id = $1 and business_id = $2', [req.params.documentId, req.params.businessId])).rows[0]; });
    if (!d) throw notFound('document');
    return reply.header('content-type', d.content_type).header('x-sha256', d.sha256).header('content-disposition', `attachment; filename="${String(d.filename).replace(/"/g, '')}"`).send(d.bytes);
  });

  app.delete('/:businessId/documents/:documentId', { schema: { tags: ['crm'], params: P.extend({ documentId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const r = await t.query('delete from crm_documents where id = $1 and business_id = $2 returning id', [req.params.documentId, req.params.businessId]);
      if (!r.rowCount) throw notFound('document');
      await audit(t, { actor: a.userId, action: 'crm.document.delete', targetType: 'crm_document', targetId: req.params.documentId, businessId: req.params.businessId });
      return { ok: true };
    });
  });

  app.post('/:businessId/contacts', { schema: { tags: ['crm'], params: P, body: contactBody.extend({ allowDuplicate: z.boolean().default(false) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.firstName && !b.lastName && !b.email && !b.phone) throw bad('contact_empty', 'Enter a name, email or phone number.');
    const out = await app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const dups = await duplicatesOf(t, req.params.businessId, b.email, b.phone);
      if (dups.length && !b.allowDuplicate) return { duplicate: true, matches: dups.map(d => ({ id: d.id, name: [d.first_name, d.last_name].filter(Boolean).join(' '), email: d.email, phone: d.phone })) };
      const r = await t.query(`insert into crm_contacts(business_id, company_id, first_name, last_name, email, phone, title, source, source_detail, owner_user_id, tags, custom, email_ok, sms_ok, do_not_contact, created_by, birth_date, time_zone)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) returning *`,
        [req.params.businessId, b.companyId ?? null, b.firstName ?? null, b.lastName ?? null, b.email ?? null, b.phone ?? null, b.title ?? null, b.source, b.sourceDetail ?? null,
          b.ownerUserId === undefined ? a.userId : b.ownerUserId, b.tags, JSON.stringify(b.custom), b.emailOk, b.smsOk, b.doNotContact, a.userId, b.birthDate ?? null, b.timeZone ?? null]);
      await emit(t, req.params.businessId, 'contact.created', { contactId: r.rows[0].id, payload: { source: b.source } });
      for (const tag of b.tags) await emit(t, req.params.businessId, 'contact.tag', { contactId: r.rows[0].id, payload: { tag, action: 'added' } });
      return { duplicate: false, contact: contactView(r.rows[0]) };
    });
    return reply.code(out.duplicate ? 200 : 201).send(out);
  });

  app.patch('/:businessId/contacts/:id', { schema: { tags: ['crm'], params: P.extend({ id: uuid }), body: contactPatch } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const cur = (await t.query('select * from crm_contacts where id = $1 and business_id = $2', [req.params.id, req.params.businessId])).rows[0];
      if (!cur) throw notFound('contact');
      const m: Record<string, unknown> = { first_name: b.firstName, last_name: b.lastName, email: b.email, phone: b.phone, title: b.title, company_id: b.companyId,
        source: b.source, source_detail: b.sourceDetail, owner_user_id: b.ownerUserId, tags: b.tags, custom: b.custom && JSON.stringify(b.custom), email_ok: b.emailOk, sms_ok: b.smsOk, do_not_contact: b.doNotContact, birth_date: b.birthDate, time_zone: b.timeZone };
      const keys = Object.keys(m).filter(k => m[k] !== undefined);
      if (!keys.length) return { contact: contactView(cur) };
      const r = await t.query(`update crm_contacts set ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')} where id = $1 and business_id = $2 returning *`, [req.params.id, req.params.businessId, ...keys.map(k => m[k])]);
      if (!r.rowCount) throw forbidden();
      if (b.ownerUserId !== undefined && b.ownerUserId !== cur.owner_user_id) {
        await t.query(`insert into crm_activities(business_id, contact_id, kind, body, actor_user_id, owner_user_id) values ($1,$2,'assignment',$3,$4,$5)`,
          [req.params.businessId, req.params.id, `Reassigned from ${cur.owner_user_id ?? 'nobody'} to ${b.ownerUserId ?? 'nobody'}`, a.userId, b.ownerUserId ?? null]);
      }
      await emitContactChanges(t, req.params.businessId, cur, r.rows[0]);
      return { contact: contactView(r.rows[0]) };
    });
  });

  // RR-218 (V30 0054): an owner or manager says which member business a contact belongs to. Never matched by name or email; a link the
  // system made (an account, a card exchange, matchmaking) is not overwritten, and only a link made here can be removed here.
  app.put('/:businessId/contacts/:id/member-link', { schema: { tags: ['crm'], params: P.extend({ id: uuid }), body: z.object({ memberBusinessId: uuid.nullable() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!['owner', 'manager'].includes(r ?? '')) throw forbidden('crm_owner_manager', 'Owners and managers link contacts to member businesses.');
      const c = (await t.query('select * from crm_contacts where id = $1 and business_id = $2 and archived_at is null and merged_into is null for update', [req.params.id, req.params.businessId])).rows[0];
      if (!c) throw notFound('contact');
      const target = req.body.memberBusinessId;
      if (target === null) {
        if (!c.manual_member_link || c.linked_user_id) throw bad('verified_link_immutable', 'This link was made by THE NET, not by hand, so it stays.');
        const removed = (await t.query('update crm_contacts set linked_business_id = null, manual_member_link = false where id = $1 and business_id = $2 returning *', [c.id, req.params.businessId])).rows[0];
        await audit(t, { actor: a.userId, action: 'crm.contact.member_unlink', targetType: 'crm_contact', targetId: c.id, businessId: req.params.businessId });
        return { contact: contactView(removed) };
      }
      if (target === req.params.businessId) throw bad('own_business', 'Pick another member business, not your own.');
      if (!(await t.query('select app.biz_listed($1) ok', [target])).rows[0]?.ok) throw bad('not_active_member', 'Pick an active member business.');
      if (c.linked_business_id === target) return { contact: contactView(c) };
      if (c.linked_user_id || c.linked_business_id) throw bad('member_link_exists', 'This contact is already linked to a member business.');
      const added = (await t.query('update crm_contacts set linked_business_id = $3, manual_member_link = true where id = $1 and business_id = $2 returning *', [c.id, req.params.businessId, target])).rows[0];
      await audit(t, { actor: a.userId, action: 'crm.contact.member_link', targetType: 'crm_contact', targetId: c.id, businessId: req.params.businessId });
      return { contact: contactView(added) };
    });
  });

  app.post('/:businessId/contacts/:id/archive', { schema: { tags: ['crm'], params: P.extend({ id: uuid }), body: z.object({ archived: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const r = await t.query(`update crm_contacts set archived_at = case when $3 then now() else null end where id = $1 and business_id = $2`, [req.params.id, req.params.businessId, req.body.archived]);
      if (!r.rowCount) throw notFound('contact');
      return { ok: true };
    });
  });

  // Timeline: everything that touched the contact, newest first.
  app.get('/:businessId/contacts/:id', { schema: { tags: ['crm'], params: P.extend({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const c = (await t.query('select c.*, co.name as company_name from crm_contacts c left join crm_companies co on co.id = c.company_id where c.id = $1 and c.business_id = $2', [req.params.id, req.params.businessId])).rows[0];
      if (!c) throw notFound('contact');
      const [acts, tasks, opps, refs] = await Promise.all([
        t.query('select id, kind, body, occurred_at, actor_user_id from crm_activities where contact_id = $1 order by occurred_at desc limit 200', [c.id]),
        t.query('select id, title, due_at, status, assigned_to from crm_tasks where contact_id = $1 order by coalesce(due_at, created_at) desc limit 100', [c.id]),
        t.query('select id, name, stage_key, status, value_cents, currency from crm_opportunities where contact_id = $1 order by created_at desc', [c.id]),
        t.query('select id, referral_no, stage, created_at from referrals where receiver_crm_contact_id = $1 order by created_at desc', [c.id]),
      ]);
      return { contact: contactView(c), timeline: acts.rows.map(x => ({ id: x.id, kind: x.kind, body: x.body, at: x.occurred_at, actorUserId: x.actor_user_id })),
        tasks: tasks.rows.map(x => ({ id: x.id, title: x.title, dueAt: x.due_at, status: x.status, assignedTo: x.assigned_to })),
        opportunities: opps.rows.map(x => ({ id: x.id, name: x.name, stage: x.stage_key, status: x.status, valueCents: x.value_cents == null ? null : Number(x.value_cents), currency: x.currency })),
        referrals: refs.rows.map(x => ({ id: x.id, referralNo: x.referral_no, stage: x.stage, createdAt: x.created_at })) };
    });
  });

  // CSV import: preview first, then commit the rows the person kept.
  const IMPORT_FIELDS = ['first_name', 'last_name', 'email', 'phone', 'title', 'company', 'tags'] as const;
  app.post('/:businessId/contacts/import/preview', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { tags: ['crm'], params: P, body: z.object({ csv: z.string().max(2_000_000),
    mapping: z.record(z.enum(IMPORT_FIELDS), z.number().int().min(0).max(100)).optional() }) } }, async (req) => {
    req.requireUser();
    let rows: string[][];
    try { rows = parseCsv(req.body.csv); } catch { throw bad('import_too_large', 'Import up to 5,000 rows at a time.'); }
    if (rows.length < 2) throw bad('import_empty', 'The file needs a header row and at least one contact.');
    const header = rows[0]!.map(h => h.trim().toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, ''));
    const guess: Record<string, number> = {};
    const alias: Record<string, string[]> = { first_name: ['first_name', 'first', 'given_name'], last_name: ['last_name', 'last', 'surname', 'family_name'], email: ['email', 'e_mail', 'email_address'],
      phone: ['phone', 'phone_number', 'mobile', 'cell'], title: ['title', 'job_title'], company: ['company', 'company_name', 'organization', 'business'], tags: ['tags', 'labels'] };
    for (const [f, names] of Object.entries(alias)) { const i = header.findIndex(h => names.includes(h)); if (i >= 0) guess[f] = i; }
    const map: Record<string, number> = { ...(req.body.mapping ?? guess) };
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const seenEmail = new Set<string>(); const out = [];
      for (const [n, r] of rows.slice(1).entries()) {
        const get = (f: string) => map[f] != null ? (r[map[f]!] ?? '').trim() : '';
        const email = get('email').toLowerCase(); const phone = get('phone');
        const problems: string[] = [];
        if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) problems.push('email looks invalid');
        if (!get('first_name') && !get('last_name') && !email && !phone) problems.push('no name, email or phone');
        const dupInFile = !!email && seenEmail.has(email); if (email) seenEmail.add(email);
        const dups = await duplicatesOf(t, req.params.businessId, email || null, phone || null);
        out.push({ row: n + 2, firstName: get('first_name'), lastName: get('last_name'), email, phone, title: get('title'), company: get('company'),
          tags: get('tags') ? get('tags').split(/[;|]/).map(x => x.trim()).filter(Boolean).slice(0, 30) : [],
          problems, duplicateInFile: dupInFile, existingMatches: dups.map(d => d.id) });
      }
      return { header: rows[0], mapping: map, rows: out };
    });
  });

  app.post('/:businessId/contacts/import/commit', { schema: { tags: ['crm'], params: P, body: z.object({ source: z.string().max(120).default('CSV import'), rows: z.array(z.object({
    firstName: z.string().max(80).optional(), lastName: z.string().max(80).optional(), email: z.string().max(254).optional(), phone: z.string().max(30).optional(),
    title: z.string().max(120).optional(), company: z.string().max(200).optional(), tags: z.array(z.string().max(40)).max(30).default([]) })).min(1).max(5000),
    skipDuplicates: z.boolean().default(true) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!['owner', 'manager'].includes(r ?? '')) throw forbidden('crm_import_owner_manager', 'Owners and managers import contacts.');
      let created = 0, skipped = 0; const companies = new Map<string, string>();
      for (const x of req.body.rows) {
        const email = x.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.email) ? x.email.toLowerCase() : null;
        if (!x.firstName && !x.lastName && !email && !x.phone) { skipped++; continue; }
        if (req.body.skipDuplicates && (await duplicatesOf(t, req.params.businessId, email, x.phone)).length) { skipped++; continue; }
        let companyId: string | null = null;
        if (x.company) {
          const key = x.company.trim().toLowerCase();
          companyId = companies.get(key) ?? (await t.query('select id from crm_companies where business_id = $1 and lower(name) = $2 and archived_at is null limit 1', [req.params.businessId, key])).rows[0]?.id
            ?? (await t.query('insert into crm_companies(business_id, name, created_by, owner_user_id) values ($1,$2,$3,$3) returning id', [req.params.businessId, x.company.trim(), a.userId])).rows[0].id;
          companies.set(key, companyId!);
        }
        // Imported contacts start without email or text permission: a list does not prove consent.
        await t.query(`insert into crm_contacts(business_id, company_id, first_name, last_name, email, phone, title, source, source_detail, tags, owner_user_id, created_by)
          values ($1,$2,$3,$4,$5,$6,$7,'import',$8,$9,$10,$10) returning id`, [req.params.businessId, companyId, x.firstName || null, x.lastName || null, email, x.phone || null, x.title || null, req.body.source, x.tags, a.userId])
          .then(ins => emit(t, req.params.businessId, 'contact.created', { contactId: ins.rows[0].id, payload: { source: 'import' } }));
        created++;
      }
      await audit(t, { actor: a.userId, action: 'crm.import', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId, detail: { created, skipped } });
      return { created, skipped };
    });
  });

  // Merge two contacts; the merged record and everything moved are kept so the merge can be undone.
  app.post('/:businessId/contacts/merge', { schema: { tags: ['crm'], params: P, body: z.object({ survivorId: uuid, mergedId: uuid }) } }, async (req) => {
    const a = req.requireUser(); const { survivorId, mergedId } = req.body;
    if (survivorId === mergedId) throw bad('merge_same');
    return app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!['owner', 'manager'].includes(r ?? '')) throw forbidden();
      const both = (await t.query('select * from crm_contacts where id = any($1) and business_id = $2 and merged_into is null', [[survivorId, mergedId], req.params.businessId])).rows;
      if (both.length !== 2) throw notFound('contacts');
      const m = both.find(x => x.id === mergedId)!; const s = both.find(x => x.id === survivorId)!;
      const moved: Record<string, string[]> = {};
      for (const [tbl, col] of [['crm_activities', 'contact_id'], ['crm_tasks', 'contact_id'], ['crm_opportunities', 'contact_id'], ['referrals', 'receiver_crm_contact_id']] as const) {
        const ids = (await t.query(`update ${tbl} set ${col} = $1 where ${col} = $2 returning id`, [survivorId, mergedId])).rows.map(x => String(x.id));
        moved[tbl] = ids;
      }
      // Fill empty survivor fields from the merged record; keep a copy of what the survivor had.
      const fill: Record<string, unknown> = {};
      for (const k of ['first_name', 'last_name', 'email', 'phone', 'title', 'company_id']) if (s[k] == null && m[k] != null) fill[k] = m[k];
      const tags = [...new Set([...(s.tags ?? []), ...(m.tags ?? [])])];
      const keys = Object.keys(fill);
      await t.query(`update crm_contacts set tags = $2 ${keys.map((k, i) => `, ${k} = $${i + 3}`).join('')} where id = $1`, [survivorId, tags, ...keys.map(k => fill[k])]);
      await t.query('update crm_contacts set merged_into = $1 where id = $2', [survivorId, mergedId]);
      const rec = await t.query(`insert into crm_contact_merges(business_id, survivor_id, merged_id, snapshot, moved, merged_by) values ($1,$2,$3,$4,$5,$6) returning id`,
        [req.params.businessId, survivorId, mergedId, JSON.stringify({ survivorBefore: s, merged: m }), JSON.stringify(moved), a.userId]);
      await t.query(`insert into crm_activities(business_id, contact_id, kind, body, actor_user_id, owner_user_id) values ($1,$2,'merge',$3,$4,$5)`,
        [req.params.businessId, survivorId, 'Merged a duplicate contact into this record', a.userId, s.owner_user_id]);
      return { mergeId: rec.rows[0].id };
    });
  });

  app.post('/:businessId/merges/:id/undo', { schema: { tags: ['crm'], params: P.extend({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!['owner', 'manager'].includes(r ?? '')) throw forbidden();
      const mg = (await t.query('select * from crm_contact_merges where id = $1 and business_id = $2 and undone_at is null for update', [req.params.id, req.params.businessId])).rows[0];
      if (!mg) throw notFound('merge');
      for (const [tbl, ids] of Object.entries(mg.moved as Record<string, string[]>)) {
        const col = tbl === 'referrals' ? 'receiver_crm_contact_id' : 'contact_id';
        if (ids.length) await t.query(`update ${tbl} set ${col} = $1 where id::text = any($2)`, [mg.merged_id, ids]);
      }
      const before = mg.snapshot.survivorBefore;
      await t.query(`update crm_contacts set first_name = $2, last_name = $3, email = $4, phone = $5, title = $6, company_id = $7, tags = $8 where id = $1`,
        [mg.survivor_id, before.first_name, before.last_name, before.email, before.phone, before.title, before.company_id, before.tags]);
      await t.query('update crm_contacts set merged_into = null where id = $1', [mg.merged_id]);
      await t.query('update crm_contact_merges set undone_at = now(), undone_by = $2 where id = $1', [mg.id, a.userId]);
      return { ok: true };
    });
  });

  app.get('/:businessId/contacts.csv', { schema: { tags: ['crm'], params: P } }, async (req, reply) => {
    const a = req.requireUser();
    const csv = await app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!['owner', 'manager'].includes(r ?? '')) throw forbidden('crm_export_owner_manager', 'Owners and managers export contacts.');
      const rows = (await t.query(`select c.*, co.name as company_name from crm_contacts c left join crm_companies co on co.id = c.company_id where c.business_id = $1 and c.merged_into is null order by c.created_at`, [req.params.businessId])).rows;
      await audit(t, { actor: a.userId, action: 'crm.export', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId, detail: { rows: rows.length } });
      return toCsv(['First name', 'Last name', 'Email', 'Phone', 'Title', 'Company', 'Source', 'Tags', 'Email permission', 'Text permission', 'Do not contact', 'Archived'],
        rows.map(c => [c.first_name, c.last_name, c.email, c.phone, c.title, c.company_name, c.source, (c.tags ?? []).join('; '), c.email_ok ? 'yes' : 'no', c.sms_ok ? 'yes' : 'no', c.do_not_contact ? 'yes' : 'no', c.archived_at ? 'yes' : 'no']));
    });
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="contacts.csv"').send(csv);
  });

  // ---------------------------------------------------------------- companies
  app.get('/:businessId/companies', { schema: { tags: ['crm'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const r = await t.query(`select co.*, (select count(*)::int from crm_contacts c where c.company_id = co.id and c.merged_into is null) as contacts from crm_companies co
        where co.business_id = $1 and co.archived_at is null order by co.name`, [req.params.businessId]);
      return { companies: r.rows.map(c => ({ id: c.id, name: c.name, domain: c.domain, industryId: c.industry_id, phone: c.phone, website: c.website, ownerUserId: c.owner_user_id, tags: c.tags, contacts: c.contacts, linkedBusinessId: c.linked_business_id })) };
    });
  });
  app.post('/:businessId/companies', { schema: { tags: ['crm'], params: P, body: z.object({ name: z.string().trim().min(1).max(200), domain: z.string().max(120).optional(), industryId: z.number().int().optional(),
    phone: z.string().max(30).optional(), website: z.string().regex(/^https:\/\//).max(300).optional(), address: z.string().max(400).optional(), tags: z.array(z.string().max(40)).max(30).default([]) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const r = await t.query(`insert into crm_companies(business_id, name, domain, industry_id, phone, website, address, tags, owner_user_id, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) returning id`,
        [req.params.businessId, b.name, b.domain?.toLowerCase() ?? null, b.industryId ?? null, b.phone ?? null, b.website ?? null, b.address ?? null, b.tags, a.userId]);
      return { id: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  // ---------------------------------------------------------------- pipelines and opportunities
  app.get('/:businessId/pipelines', { schema: { tags: ['crm'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (['owner', 'manager'].includes(r ?? '')) await ensurePipeline(t, req.params.businessId, 'sales');
      const p = await t.query('select * from crm_pipelines where business_id = $1 and archived_at is null order by created_at', [req.params.businessId]);
      return { pipelines: p.rows.map(x => ({ id: x.id, kind: x.kind, name: x.name, stages: x.stages })) };
    });
  });
  app.post('/:businessId/pipelines', { schema: { tags: ['crm'], params: P, body: z.object({ kind: z.enum(['prospecting', 'membership', 'sales', 'bids', 'grants', 'renewals', 'custom']), name: z.string().min(1).max(80).optional(),
    stages: z.array(z.object({ key: z.string().regex(/^[a-z0-9_]{1,40}$/), name: z.string().min(1).max(60), probability: z.number().int().min(0).max(100), terminal: z.enum(['won', 'lost']).optional() })).min(2).max(20).optional() }) } }, async (req, reply) => {
    req.requireUser(); const b = req.body;
    const stages = b.stages ?? DEFAULT_PIPELINES[b.kind]?.stages;
    if (!stages) throw bad('stages_required', 'A custom pipeline needs its stages.');
    if (!stages.some(s => s.terminal === 'won') || !stages.some(s => s.terminal === 'lost')) throw bad('pipeline_needs_outcomes', 'Include one won stage and one lost stage.');
    if (new Set(stages.map(s => s.key)).size !== stages.length) throw bad('stage_keys_unique');
    const out = await app.db.tx(req.ctx(), async t => {
      const r = (await t.query('insert into crm_pipelines(business_id, kind, name, stages) values ($1,$2,$3,$4) returning id', [req.params.businessId, b.kind, b.name ?? DEFAULT_PIPELINES[b.kind]?.name ?? 'Pipeline', JSON.stringify(stages)])).rows[0];
      return { id: r.id };
    });
    return reply.code(201).send(out);
  });

  const oppView = (o: any) => ({ id: o.id, pipelineId: o.pipeline_id, stage: o.stage_key, name: o.name, contactId: o.contact_id, companyId: o.company_id,
    valueCents: o.value_cents == null ? null : Number(o.value_cents), currency: o.currency, probability: o.probability, expectedClose: o.expected_close, ownerUserId: o.owner_user_id,
    status: o.status, lossReason: o.loss_reason, source: o.source, campaignId: o.campaign_id ?? null, referralId: o.referral_id, govBidId: o.gov_bid_id ?? null, grantProjectId: o.grant_project_id ?? null, trackedReferralId: o.tracked_referral_id ?? null, wonAt: o.won_at, lostAt: o.lost_at, createdAt: o.created_at });

  app.get('/:businessId/opportunities', { schema: { tags: ['crm'], params: P, querystring: z.object({ pipelineId: uuid.optional(), status: z.enum(['open', 'won', 'lost']).optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const r = await t.query(`select * from crm_opportunities where business_id = $1 and ($2::uuid is null or pipeline_id = $2) and ($3::text is null or status = $3) order by updated_at desc limit 500`,
        [req.params.businessId, req.query.pipelineId ?? null, req.query.status ?? null]);
      // RR-148: the open totals cover every matching deal, not only the 500 listed (value x stage chance, fraction of a cent dropped per deal).
      const s = (await t.query(`select count(*)::int n, coalesce(sum(value_cents), 0)::bigint v, coalesce(sum(trunc(coalesce(value_cents, 0) * coalesce(probability, 0) / 100.0)), 0)::bigint w
        from crm_opportunities where business_id = $1 and ($2::uuid is null or pipeline_id = $2) and status = 'open' and ($3::text is null or $3 = 'open')`,
        [req.params.businessId, req.query.pipelineId ?? null, req.query.status ?? null])).rows[0];
      return { opportunities: r.rows.map(oppView), openSummary: { deals: s.n, valueCents: Number(s.v), weightedCents: Number(s.w) }, listLimit: 500 };
    });
  });

  async function stageInfo(t: Tx, pipelineId: string, businessId: string, key: string) {
    const p = (await t.query('select stages from crm_pipelines where id = $1 and business_id = $2', [pipelineId, businessId])).rows[0];
    if (!p) throw notFound('pipeline');
    const st = (p.stages as { key: string; probability: number; terminal?: string }[]).find(s => s.key === key);
    if (!st) throw bad('stage_unknown');
    return st;
  }

  app.post('/:businessId/opportunities', { schema: { tags: ['crm'], params: P, body: z.object({ pipelineId: uuid.optional(), stage: z.string().optional(), name: z.string().trim().min(1).max(200),
    contactId: uuid.optional(), companyId: uuid.optional(), valueCents: z.number().int().min(0).max(1e13).optional(), currency: z.string().regex(/^[a-z]{3}$/).default('usd'),
    expectedClose: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), ownerUserId: uuid.optional(), source: z.string().max(60).optional(), referralId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const pipe = b.pipelineId ? { id: b.pipelineId } : await ensurePipeline(t, req.params.businessId, 'sales');
      const p = (await t.query('select stages from crm_pipelines where id = $1 and business_id = $2', [pipe.id, req.params.businessId])).rows[0];
      if (!p) throw notFound('pipeline');
      const key = b.stage ?? p.stages[0].key;
      const st = await stageInfo(t, pipe.id, req.params.businessId, key);
      if (st.terminal) throw bad('start_in_open_stage');
      const r = await t.query(`insert into crm_opportunities(business_id, pipeline_id, stage_key, name, contact_id, company_id, value_cents, currency, probability, expected_close, owner_user_id, source, referral_id, created_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning *`,
        [req.params.businessId, pipe.id, key, b.name, b.contactId ?? null, b.companyId ?? null, b.valueCents ?? null, b.currency, st.probability, b.expectedClose ?? null, b.ownerUserId ?? a.userId, b.source ?? null, b.referralId ?? null, a.userId]);
      await emit(t, req.params.businessId, 'opportunity.created', { contactId: r.rows[0].contact_id, opportunityId: r.rows[0].id, payload: { pipelineId: pipe.id, stage: key } });
      return { opportunity: oppView(r.rows[0]) };
    });
    return reply.code(201).send(out);
  });

  app.patch('/:businessId/opportunities/:id', { schema: { tags: ['crm'], params: P.extend({ id: uuid }), body: z.object({ stage: z.string().optional(), name: z.string().min(1).max(200).optional(),
    valueCents: z.number().int().min(0).max(1e13).nullable().optional(), probability: z.number().int().min(0).max(100).optional(), expectedClose: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    ownerUserId: uuid.optional(), lossReason: z.string().min(3).max(300).optional(), campaignId: z.union([uuid, z.literal('none')]).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const o = (await t.query('select * from crm_opportunities where id = $1 and business_id = $2', [req.params.id, req.params.businessId])).rows[0];
      if (!o) throw notFound('opportunity');
      // RR-56 (MT-0007): a deal can be assigned to a campaign on its own; 'none' clears it and the deal follows its contact again.
      if (b.campaignId !== undefined) {
        if (b.campaignId !== 'none' && !(await t.query('select 1 from crm_campaigns where id = $1 and business_id = $2', [b.campaignId, req.params.businessId])).rowCount) throw notFound('campaign');
        // Attempt 2: the campaign has its own column; the deal's source is left as it is.
        await t.query('update crm_opportunities set campaign_id = $2 where id = $1', [o.id, b.campaignId === 'none' ? null : b.campaignId]);
      }
      let status = o.status; let prob = b.probability ?? o.probability; let wonAt = o.won_at; let lostAt = o.lost_at;
      if (b.stage && b.stage !== o.stage_key) {
        const st = await stageInfo(t, o.pipeline_id, req.params.businessId, b.stage);
        status = st.terminal ?? 'open'; prob = b.probability ?? st.probability;
        if (status === 'lost' && !b.lossReason) throw bad('loss_reason_required', 'Say why the deal was lost.');
        wonAt = status === 'won' ? new Date() : null; lostAt = status === 'lost' ? new Date() : null;
        await t.query(`insert into crm_activities(business_id, contact_id, opportunity_id, kind, body, actor_user_id, owner_user_id) values ($1,$2,$3,'stage_change',$4,$5,$6)`,
          [req.params.businessId, o.contact_id, o.id, `${o.stage_key} to ${b.stage}`, a.userId, o.owner_user_id]);
      }
      const r = await t.query(`update crm_opportunities set stage_key = coalesce($3, stage_key), name = coalesce($4, name), value_cents = case when $5::boolean then $6::bigint else value_cents end,
        probability = $7, expected_close = case when $8::boolean then $9::date else expected_close end, owner_user_id = coalesce($10, owner_user_id), status = $11,
        loss_reason = case when $11 = 'lost' then coalesce($12, loss_reason) else null end, won_at = $13, lost_at = $14,
        stage_changed_at = case when $3::text is not null and $3 <> stage_key then now() else stage_changed_at end where id = $1 and business_id = $2 returning *`,
        [o.id, req.params.businessId, b.stage ?? null, b.name ?? null, b.valueCents !== undefined, b.valueCents ?? null, prob, b.expectedClose !== undefined, b.expectedClose ?? null,
          b.ownerUserId ?? null, status, b.lossReason ?? null, wonAt, lostAt]);
      const n = r.rows[0]; const ev = { contactId: n.contact_id, opportunityId: n.id };
      const changed = ['stage_key', 'name', 'value_cents', 'probability', 'expected_close', 'owner_user_id', 'status'].filter(k => String(o[k]) !== String(n[k]));
      if (changed.length) await emit(t, req.params.businessId, 'opportunity.changed', { ...ev, payload: { fields: changed.join(',') } });
      if (o.stage_key !== n.stage_key) await emit(t, req.params.businessId, 'opportunity.stage', { ...ev, payload: { pipelineId: n.pipeline_id, stage: n.stage_key, from: o.stage_key } });
      if (o.status !== n.status) await emit(t, req.params.businessId, 'opportunity.status', { ...ev, payload: { status: n.status, from: o.status } });
      return { opportunity: oppView(n) };
    });
  });

  // ---------------------------------------------------------------- activities and tasks
  app.post('/:businessId/activities', { schema: { tags: ['crm'], params: P, body: z.object({ contactId: uuid.optional(), companyId: uuid.optional(), opportunityId: uuid.optional(),
    kind: z.enum(['note', 'call', 'meeting', 'email', 'sms', 'social', 'event', 'quote', 'file', 'reply']), body: z.string().min(1).max(10000), occurredAt: z.string().datetime().optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.contactId && !b.companyId && !b.opportunityId) throw bad('activity_target_required');
    const out = await app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const owner = b.contactId ? (await t.query('select owner_user_id from crm_contacts where id = $1 and business_id = $2', [b.contactId, req.params.businessId])).rows[0] : null;
      if (b.contactId && !owner) throw notFound('contact');
      const r = await t.query(`insert into crm_activities(business_id, contact_id, company_id, opportunity_id, kind, body, occurred_at, actor_user_id, owner_user_id) values ($1,$2,$3,$4,$5,$6,coalesce($7::timestamptz, now()),$8,$9) returning id`,
        [req.params.businessId, b.contactId ?? null, b.companyId ?? null, b.opportunityId ?? null, b.kind, b.body, b.occurredAt ?? null, a.userId, owner?.owner_user_id ?? a.userId]);
      if (b.contactId && b.kind === 'note') await emit(t, req.params.businessId, 'note.added', { contactId: b.contactId, payload: { activityId: r.rows[0].id } });
      // A reply logged on the contact (by a team member now; by the email and text providers once they are connected).
      if (b.contactId && b.kind === 'reply') await emit(t, req.params.businessId, 'contact.replied', { contactId: b.contactId, payload: { activityId: r.rows[0].id } });
      return { id: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  app.get('/:businessId/tasks', { schema: { tags: ['crm'], params: P, querystring: z.object({ mine: z.coerce.boolean().default(false), status: z.enum(['open', 'done', 'canceled']).default('open') }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const r = await t.query(`select * from crm_tasks where business_id = $1 and status = $2 and (not $3 or assigned_to = $4) order by due_at nulls last, created_at limit 500`,
        [req.params.businessId, req.query.status, req.query.mine, a.userId]);
      return { tasks: r.rows.map(x => ({ id: x.id, title: x.title, dueAt: x.due_at, assignedTo: x.assigned_to, status: x.status, contactId: x.contact_id, opportunityId: x.opportunity_id, origin: x.origin,
        ageDays: Math.floor((Date.now() - new Date(x.created_at).getTime()) / 864e5) })) };
    });
  });
  app.post('/:businessId/tasks', { schema: { tags: ['crm'], params: P, body: z.object({ title: z.string().min(1).max(300), dueAt: z.string().datetime().optional(), assignedTo: uuid.optional(),
    contactId: uuid.optional(), opportunityId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const assignee = b.assignedTo ?? a.userId;
      if (assignee !== a.userId) {
        const team = (await t.query(`select 1 from business_members where business_id = $1 and user_id = $2 and status = 'active'`, [req.params.businessId, assignee])).rowCount;
        if (!team) throw bad('assignee_not_on_team');
      }
      const r = await t.query(`insert into crm_tasks(business_id, title, due_at, assigned_to, contact_id, opportunity_id, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [req.params.businessId, b.title, b.dueAt ?? null, assignee, b.contactId ?? null, b.opportunityId ?? null, a.userId]);
      await emit(t, req.params.businessId, 'task.added', { contactId: b.contactId ?? null, opportunityId: b.opportunityId ?? null, payload: { taskId: r.rows[0].id } });
      if (assignee !== a.userId) await notify(t, { userId: assignee, event: 'crm.task_assigned', title: `New task: ${b.title}`, link: '/portal/crm', dedupeKey: `crm-task:${r.rows[0].id}` });
      return { id: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });
  app.patch('/:businessId/tasks/:id', { schema: { tags: ['crm'], params: P.extend({ id: uuid }), body: z.object({ status: z.enum(['open', 'done', 'canceled']).optional(), dueAt: z.string().datetime().nullable().optional(), title: z.string().min(1).max(300).optional() }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const before = (await t.query('select status from crm_tasks where id = $1 and business_id = $2', [req.params.id, req.params.businessId])).rows[0];
      const r = await t.query(`update crm_tasks set status = coalesce($3, status), completed_at = case when $3 = 'done' then now() when $3 is null then completed_at else null end,
        due_at = case when $4::boolean then $5::timestamptz else due_at end, title = coalesce($6, title) where id = $1 and business_id = $2 returning contact_id, opportunity_id, status`,
        [req.params.id, req.params.businessId, b.status ?? null, b.dueAt !== undefined, b.dueAt ?? null, b.title ?? null]);
      if (!r.rowCount) throw notFound('task');
      if (before?.status !== 'done' && r.rows[0].status === 'done')
        await emit(t, req.params.businessId, 'task.completed', { contactId: r.rows[0].contact_id, opportunityId: r.rows[0].opportunity_id, payload: { taskId: req.params.id } });
      return { ok: true };
    });
  });
  // Offboarding: open tasks and owned records move to a teammate in one step, and the move is logged.
  app.post('/:businessId/reassign', { schema: { tags: ['crm'], params: P, body: z.object({ fromUserId: uuid, toUserId: uuid }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!['owner', 'manager'].includes(r ?? '')) throw forbidden();
      const team = (await t.query(`select 1 from business_members where business_id = $1 and user_id = $2 and status = 'active'`, [req.params.businessId, b.toUserId])).rowCount;
      if (!team) throw bad('assignee_not_on_team');
      const tasks = (await t.query(`update crm_tasks set assigned_to = $3 where business_id = $1 and assigned_to = $2 and status = 'open'`, [req.params.businessId, b.fromUserId, b.toUserId])).rowCount;
      const contacts = (await t.query(`update crm_contacts set owner_user_id = $3 where business_id = $1 and owner_user_id = $2`, [req.params.businessId, b.fromUserId, b.toUserId])).rowCount;
      const opps = (await t.query(`update crm_opportunities set owner_user_id = $3 where business_id = $1 and owner_user_id = $2 and status = 'open'`, [req.params.businessId, b.fromUserId, b.toUserId])).rowCount;
      await audit(t, { actor: a.userId, action: 'crm.reassign', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId, detail: { ...b, tasks, contacts, opps } });
      return { tasks, contacts, opportunities: opps };
    });
  });

  // ---------------------------------------------------------------- campaigns and tracked links
  app.post('/:businessId/campaigns', { schema: { tags: ['crm'], params: P, body: z.object({ name: z.string().min(1).max(120), channel: z.enum(CHANNELS), destinationUrl: z.string().regex(/^https:\/\//).max(500),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), campaignType }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!['owner', 'manager'].includes(r ?? '')) throw forbidden();
      const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'campaign';
      const c = (await t.query(`insert into crm_campaigns(business_id, name, channel, destination_url, utm_source, utm_medium, utm_campaign, starts_on, ends_on, created_by, campaign_type)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`, [req.params.businessId, b.name, b.channel, b.destinationUrl, 'thenet', b.channel, slug, b.startsOn ?? null, b.endsOn ?? null, a.userId, b.campaignType || null])).rows[0];
      const u = new URL(b.destinationUrl);
      u.searchParams.set('utm_source', 'thenet'); u.searchParams.set('utm_medium', b.channel); u.searchParams.set('utm_campaign', slug);
      const code = newToken(9).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12);
      await t.query('insert into tracked_links(code, business_id, campaign_id, target_type, target_id, destination_url) values ($1,$2,$3,$4,$5,$6)', [code, req.params.businessId, c.id, 'campaign', c.id, u.toString()]);
      return { id: c.id, trackedUrl: `${app.cfg.API_PUBLIC_URL}/v1/l/${code}`, destination: u.toString() };
    });
    return reply.code(201).send(out);
  });

  // Set or clear a campaign's type (owners and managers). An empty value, or 'none' from the website form, clears it.
  app.patch('/:businessId/campaigns/:campaignId', { schema: { tags: ['crm'], params: P.extend({ campaignId: uuid }), body: z.object({ campaignType: z.union([z.enum(CAMPAIGN_TYPES), z.literal(''), z.literal('none')]) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!['owner', 'manager'].includes((await role(t, req.params.businessId)) ?? '')) throw forbidden();
      const ty = req.body.campaignType === '' || req.body.campaignType === 'none' ? null : req.body.campaignType;
      const r = await t.query('update crm_campaigns set campaign_type = $3 where id = $1 and business_id = $2', [req.params.campaignId, req.params.businessId, ty]);
      if (!r.rowCount) throw notFound('campaign');
      return { ok: true, campaignType: ty };
    });
  });

  app.get('/:businessId/campaigns', { schema: { tags: ['crm'], params: P, querystring: z.object({ type: z.enum([...CAMPAIGN_TYPES, 'none']).optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const ty = req.query.type ?? null;
      const r = await t.query(`select c.*, l.code, (select count(*)::int from link_clicks k where k.link_id = l.id and not k.is_bot) as clicks,
        (select count(distinct visitor_day_hash)::int from link_clicks k where k.link_id = l.id and not k.is_bot) as unique_daily_visitors,
        (select count(*)::int from crm_contacts x where x.business_id = c.business_id and x.source_detail = 'campaign:' || c.id) as leads
        from crm_campaigns c left join tracked_links l on l.campaign_id = c.id where c.business_id = $1
          and ($2::text is null or ($2 = 'none' and c.campaign_type is null) or c.campaign_type = $2) order by c.created_at desc`, [req.params.businessId, ty]);
      return { type: ty, campaigns: r.rows.map(c => ({ id: c.id, name: c.name, channel: c.channel, campaignType: c.campaign_type, status: c.status, destinationUrl: c.destination_url, trackedUrl: c.code ? `${app.cfg.API_PUBLIC_URL}/v1/l/${c.code}` : null,
        clicks: c.clicks, uniqueDailyVisitors: c.unique_daily_visitors, leads: c.leads, startsOn: c.starts_on, endsOn: c.ends_on,
        // Impressions, reach and follower counts come only from a connected platform. None is connected, so they are not available.
        platformMetrics: null })) };
    });
  });

  // ---------------------------------------------------------------- marketing returns (MT-0005 to MT-0010)
  // A deal counts for a campaign when it is assigned to it, or, when the deal has no campaign of its own, when its contact belongs to the campaign.
  // Private to the business owner and managers. Spend, impressions and ad clicks are typed in by hand. A contact belongs to a campaign when its
  // source detail names the campaign (set by the campaign link or chosen on the contact); its deals count for that campaign. Won value is the deal value.
  const marketingReport = async (t: Tx, biz: string) => {
    if (!['owner', 'manager'].includes((await role(t, biz)) ?? '')) throw forbidden();
    // Counted once per business and grouped by campaign (the per-campaign subqueries took over 8 seconds for a business with hundreds of
    // campaigns and deals). A deal's own campaign wins, else its unmerged contact's campaign source.
    const campaigns = (await t.query(`with clicks as (
          select l.campaign_id, count(*)::int n from link_clicks k join tracked_links l on l.id = k.link_id
          where not k.is_bot and l.campaign_id in (select id from crm_campaigns where business_id = $1) group by l.campaign_id),
        leads as (
          select substr(x.source_detail, 10) cid, count(*)::int n from crm_contacts x
          where x.business_id = $1 and x.merged_into is null and x.source_detail like 'campaign:%' group by 1),
        won as (
          select coalesce(o.campaign_id::text, case when x.merged_into is null and x.source_detail like 'campaign:%' then substr(x.source_detail, 10) end) cid,
            count(*)::int n, coalesce(sum(o.value_cents) filter (where lower(o.currency) = 'usd'), 0) v
          from crm_opportunities o left join crm_contacts x on x.id = o.contact_id where o.business_id = $1 and o.status = 'won' group by 1)
      select c.id, c.name, c.channel, m.spend_cents, m.impressions, m.ad_clicks, m.captured_on,
        coalesce(k.n, 0) tracked_clicks, coalesce(ld.n, 0) leads, coalesce(w.n, 0) won, coalesce(w.v, 0) won_value
      from crm_campaigns c left join crm_campaign_metrics m on m.campaign_id = c.id
        left join clicks k on k.campaign_id = c.id left join leads ld on ld.cid = c.id::text left join won w on w.cid = c.id::text
      where c.business_id = $1 order by c.created_at desc`, [biz])).rows;
    const plan = (await t.query('select id, month::text, objective, channel, budget_cents, lead_goal, status from crm_marketing_plan where business_id = $1 order by month, created_at', [biz])).rows;
    const sources = (await t.query('select source, count(*)::int contacts from crm_contacts where business_id = $1 and merged_into is null group by source order by contacts desc, source', [biz])).rows;
    return {
      campaigns: campaigns.map(c => { const spend = c.spend_cents === null ? null : Number(c.spend_cents);
        return { id: c.id, name: c.name, channel: c.channel, spentCents: spend, impressions: c.impressions === null ? null : Number(c.impressions), adClicks: c.ad_clicks === null ? null : Number(c.ad_clicks), capturedOn: c.captured_on,
          trackedClicks: c.tracked_clicks, leads: c.leads, won: c.won, wonValueCents: Number(c.won_value),
          costPerLeadCents: spend !== null && c.leads > 0 ? Math.round(spend / c.leads) : null, wonValueToSpend: spend !== null && spend > 0 ? Number(c.won_value) / spend : null }; }),
      plan: plan.map(p => ({ id: p.id, month: p.month, objective: p.objective, channel: p.channel, budgetCents: Number(p.budget_cents), leadGoal: p.lead_goal, status: p.status })),
      sources,
      definitions: 'Leads are contacts whose source is the campaign (from its tracked link or chosen on the contact). Won deals and won value are deals marked won that are assigned to the campaign, or whose contact is when the deal has no campaign of its own, in US dollars. Spend, impressions and ad clicks are entered by hand for the campaign lifetime; nothing is pulled from ad networks.',
    };
  };
  app.get('/:businessId/marketing', { schema: { tags: ['crm'], params: P, querystring: z.object({ format: z.enum(['json', 'csv']).default('json'), section: z.enum(['campaigns', 'plan', 'sources']).default('campaigns') }) } }, async (req, reply) => {
    req.requireUser();
    const r = await app.db.tx(req.ctx(), t => marketingReport(t, req.params.businessId));
    if (req.query.format === 'json') return r;
    const s = req.query.section;
    const csv = s === 'campaigns' ? toCsv(['Campaign', 'Channel', 'Tracked clicks', 'Leads', 'Won deals', 'Won deal value (USD cents)', 'Spend (USD cents, entered by hand)', 'Ad impressions', 'Ad clicks', 'Cost per lead (USD cents)'],
        r.campaigns.map(c => [c.name, c.channel, c.trackedClicks, c.leads, c.won, c.wonValueCents, c.spentCents, c.impressions, c.adClicks, c.costPerLeadCents]))
      : s === 'plan' ? toCsv(['Month', 'Objective', 'Channel', 'Budget (USD cents)', 'Lead goal', 'Status'], r.plan.map(p => [p.month.slice(0, 7), p.objective, p.channel, p.budgetCents, p.leadGoal, p.status]))
      : toCsv(['Lead source', 'Contacts'], r.sources.map((x: any) => [x.source, x.contacts]));
    return reply.header('cache-control', 'private, no-store').header('content-disposition', `attachment; filename="thenet-marketing-${s}.csv"`).type('text/csv; charset=utf-8').send(csv);
  });
  const amount = z.number().int().min(0).max(100000000000);
  app.put('/:businessId/marketing/campaigns/:campaignId', { schema: { tags: ['crm'], params: P.extend({ campaignId: uuid }),
    body: z.object({ spendCents: amount, impressions: amount, adClicks: amount }).refine(b => b.adClicks <= b.impressions, 'Ad clicks cannot be more than impressions.') } }, async (req) => {
    const u = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!['owner', 'manager'].includes((await role(t, req.params.businessId)) ?? '')) throw forbidden();
      if (!(await t.query('select 1 from crm_campaigns where id = $1 and business_id = $2', [req.params.campaignId, req.params.businessId])).rowCount) throw notFound('campaign');
      await t.query(`insert into crm_campaign_metrics(campaign_id, business_id, spend_cents, impressions, ad_clicks, updated_by) values ($1,$2,$3,$4,$5,$6)
        on conflict (campaign_id) do update set spend_cents = excluded.spend_cents, impressions = excluded.impressions, ad_clicks = excluded.ad_clicks, updated_by = excluded.updated_by, captured_on = current_date, updated_at = now()`,
        [req.params.campaignId, req.params.businessId, req.body.spendCents, req.body.impressions, req.body.adClicks, u.userId]);
      return { ok: true };
    });
  });
  app.post('/:businessId/marketing/plan', { schema: { tags: ['crm'], params: P, body: z.object({ month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/), objective: z.string().trim().min(1).max(200),
    channel: z.string().trim().min(1).max(80), budgetCents: amount.default(0), leadGoal: z.number().int().min(0).max(1000000).default(0) }) } }, async (req, reply) => {
    const u = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      if (!['owner', 'manager'].includes((await role(t, req.params.businessId)) ?? '')) throw forbidden();
      return (await t.query('insert into crm_marketing_plan(business_id, month, objective, channel, budget_cents, lead_goal, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id',
        [req.params.businessId, b.month + '-01', b.objective, b.channel, b.budgetCents, b.leadGoal, u.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.patch('/:businessId/marketing/plan/:id', { schema: { tags: ['crm'], params: P.extend({ id: uuid }), body: z.object({ status: z.enum(['planned', 'active', 'completed', 'canceled']) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!['owner', 'manager'].includes((await role(t, req.params.businessId)) ?? '')) throw forbidden();
      if (!(await t.query('update crm_marketing_plan set status = $3 where id = $1 and business_id = $2', [req.params.id, req.params.businessId, req.body.status])).rowCount) throw notFound('plan item');
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- reports
  app.get('/:businessId/reports', { schema: { tags: ['crm'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!['owner', 'manager', 'finance'].includes(r ?? '')) throw forbidden();
      const b = req.params.businessId;
      const [aging, sources, pipe, wins, resp, ret, lapsed, renew] = await Promise.all([
        t.query(`select case when now() - created_at < interval '7 days' then '0-6 days' when now() - created_at < interval '30 days' then '7-29 days' else '30+ days' end as bucket, count(*)::int as n
          from crm_tasks where business_id = $1 and status = 'open' group by 1`, [b]),
        t.query(`select source, count(*)::int as n from crm_contacts where business_id = $1 and merged_into is null group by 1 order by 2 desc`, [b]),
        t.query(`select currency, count(*)::int as open_deals, coalesce(sum(value_cents),0)::text as open_value_cents,
          coalesce(sum(value_cents * coalesce(probability,0) / 100),0)::text as weighted_cents from crm_opportunities where business_id = $1 and status = 'open' group by currency`, [b]),
        t.query(`select count(*) filter (where status = 'won')::int as won, count(*) filter (where status = 'lost')::int as lost from crm_opportunities where business_id = $1`, [b]),
        t.query(`select percentile_cont(0.5) within group (order by extract(epoch from (first_touch - c.created_at)) / 3600) as median_hours from crm_contacts c
          cross join lateral (select min(occurred_at) as first_touch from crm_activities a where a.contact_id = c.id and a.kind in ('call','email','sms','meeting')) f
          where c.business_id = $1 and f.first_touch is not null`, [b]),
        // RR-84 (S25-0450): customer retention from won deals on contacts.
        t.query(`with c as (select contact_id, count(*)::int wins, min(won_at) first_win, max(won_at) last_win from crm_opportunities
            where business_id = $1 and status = 'won' and contact_id is not null and won_at is not null group by contact_id)
          select count(*)::int customers, count(*) filter (where wins >= 2)::int repeat_customers,
            count(*) filter (where first_win < now() - interval '365 days')::int earlier_customers,
            count(*) filter (where first_win < now() - interval '365 days' and last_win >= now() - interval '365 days')::int retained,
            count(*) filter (where last_win < now() - interval '365 days')::int lapsed from c`, [b]),
        t.query(`select o.contact_id, max(o.won_at) last_win, count(*)::int wins, coalesce(nullif(trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')), ''), c.email::text, c.phone, 'Contact') as name
          from crm_opportunities o join crm_contacts c on c.id = o.contact_id where o.business_id = $1 and o.status = 'won' and o.won_at is not null
          group by o.contact_id, c.first_name, c.last_name, c.email, c.phone having max(o.won_at) < now() - interval '365 days' order by max(o.won_at) desc limit 20`, [b]),
        t.query(`select count(*) filter (where o.status = 'won')::int renewed, count(*) filter (where o.status = 'lost')::int not_renewed, count(*) filter (where o.status = 'open')::int open
          from crm_opportunities o join crm_pipelines p on p.id = o.pipeline_id where o.business_id = $1 and p.kind = 'renewals'`, [b]),
      ]);
      const rt = ret.rows[0]; const rn = renew.rows[0];
      const pct = (a: number, d: number) => d > 0 ? Math.round((a / d) * 1000) / 10 : null;
      const w = wins.rows[0];
      return {
        taskAging: aging.rows, leadSources: sources.rows,
        // Weighted forecast is an estimate (value x stage probability). Collected revenue is reported only from the Economic Impact Engine ledger.
        forecast: pipe.rows.map(x => ({ currency: x.currency, openDeals: x.open_deals, openValueCents: Number(x.open_value_cents), weightedCents: Number(x.weighted_cents), kind: 'estimate' })),
        winRate: w.won + w.lost > 0 ? Math.round((w.won / (w.won + w.lost)) * 1000) / 10 : null, won: w.won, lost: w.lost,
        medianFirstResponseHours: resp.rows[0].median_hours == null ? null : Math.round(Number(resp.rows[0].median_hours) * 10) / 10,
        retention: { customers: rt.customers, repeatCustomers: rt.repeat_customers, repeatRate: pct(rt.repeat_customers, rt.customers),
          earlierCustomers: rt.earlier_customers, retained: rt.retained, retentionRate: pct(rt.retained, rt.earlier_customers), lapsed: rt.lapsed,
          lapsedCustomers: lapsed.rows.map(x => ({ contactId: x.contact_id, name: x.name, wins: x.wins, lastWonAt: x.last_win })),
          renewals: { renewed: rn.renewed, notRenewed: rn.not_renewed, open: rn.open, renewalRate: pct(rn.renewed, rn.renewed + rn.not_renewed) } },
        definitions: {
          customers: 'Contacts with at least one won deal.',
          repeatRate: 'Customers with two or more won deals, divided by all customers. Blank with no customers.',
          retentionRate: 'Customers whose first won deal is more than 365 days old and who also won a deal in the last 365 days, divided by all customers whose first won deal is more than 365 days old. Blank when there are none.',
          lapsed: 'Customers whose most recent won deal is more than 365 days old.',
          renewalRate: 'Renewed deals divided by renewed plus not renewed deals in the Renewals pipeline. Blank when none has closed.',
          winRate: 'Won deals divided by won plus lost deals, all time. Blank when no deal has closed.',
          weightedCents: 'Sum of open deal values times the probability of each deal\'s stage. An estimate, not revenue.',
          medianFirstResponseHours: 'Median hours from a contact being added to the first logged call, email, text or meeting.',
        },
      };
    });
  });
};

// Public redirect for tracked links: only ever to the approved destination of that link.
export const linkRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/:code', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { hide: true, params: z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{6,24}$/) }) } }, async (req, reply) => {
    const r = await app.db.system(async t => {
      const l = (await t.query('select id, business_id, campaign_id, destination_url, disabled_at from tracked_links where code = $1', [req.params.code])).rows[0];
      if (!l || l.disabled_at) return null;
      const ua = String(req.headers['user-agent'] ?? '');
      const bot = /bot|crawl|spider|preview|facebookexternalhit|slackbot|twitterbot|linkedinbot|whatsapp|discordbot|embedly|curl|wget|python-requests/i.test(ua) || req.method === 'HEAD';
      const day = new Date().toISOString().slice(0, 10);
      const { createHash } = await import('node:crypto');
      const vh = createHash('sha256').update(`${app.cfg.FIELD_ENCRYPTION_KEY}|${day}|${req.ip}|${ua}`).digest('hex').slice(0, 32);
      let refHost: string | null = null; try { refHost = req.headers.referer ? new URL(String(req.headers.referer)).hostname : null; } catch { refHost = null; }
      await t.query('insert into link_clicks(link_id, visitor_day_hash, is_bot, referrer_host) values ($1,$2,$3,$4)', [l.id, vh, bot, refHost]);
      // Links sent by a workflow carry a signed contact token, so Trigger Link Clicked knows who clicked. Bots never fire it.
      const c = !bot && typeof (req.query as any).c === 'string' ? checkContactLinkToken(app.cfg, (req.query as any).c) : null;
      if (c && l.business_id) {
        const own = (await t.query('select 1 from crm_contacts where id = $1 and business_id = $2', [c, l.business_id])).rowCount;
        if (own) await emit(t, l.business_id, 'link.clicked', { contactId: c, payload: { linkId: l.id, code: req.params.code, campaignId: l.campaign_id }, dedupeKey: `click:${l.id}:${c}:${day}` });
      }
      return l.destination_url as string;
    });
    if (!r) return reply.code(404).send({ error: 'not_found', message: 'That link is no longer active.' });
    return reply.redirect(r, 302);
  });
};
