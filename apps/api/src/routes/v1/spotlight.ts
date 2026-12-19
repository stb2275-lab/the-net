import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { ApiError, bad, notFound, forbidden, conflict } from '../../lib/errors.js';
import { requireActiveMember, requireBizRole, requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import { audit } from '../../lib/audit.js';
import type { Tx } from '../../db.js';
import { loadPage } from './pages.js';
import { award } from './classroom.js';

// Spotlight interviews and Spotlight of the Month, the content library, the share scoreboard, sponsors, collaboration rooms and monthly pairings.
const uuid = z.string().uuid();
const month = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])(-01)?$/).transform(v => v.length === 7 ? v + '-01' : v);
const https = z.string().regex(/^https:\/\//).max(500);
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant'];
const monthName = (m: unknown) => { const d = m instanceof Date ? m : new Date(String(m).slice(0, 7) + '-15T12:00:00Z'); return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 15))); };
const central = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d) + ' Central';
async function leadsOf(t: Tx, b: string) { return (await t.query('select * from app.biz_leads($1) as u', [b])).rows.map(r => r.u as string); }

export const spotlightRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---------------------------------------------------------------- interviews
  const ivView = (r: any) => ({ id: r.id, business: { id: r.business_id, name: r.display_name, slug: r.slug }, preferredMonth: r.preferred_month, topics: r.topics, status: r.status,
    scheduledAt: r.scheduled_at, location: r.location, prepNotes: r.prep_notes, consented: !!r.honoree_consent_at, createdAt: r.created_at });
  app.post('/interviews', { config: { rateLimit: { max: 5, timeWindow: '1 day' } }, schema: { tags: ['spotlight'], body: z.object({ businessId: uuid, preferredMonth: month, topics: z.string().trim().min(5).max(2000) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ['owner', 'manager']);
      if ((await t.query(`select 1 from spotlight_interviews where business_id = $1 and status in ('requested','scheduled','recorded')`, [b.businessId])).rowCount) throw bad('interview_open', 'Your business already has an interview in progress.');
      return (await t.query('insert into spotlight_interviews(business_id, user_id, preferred_month, topics) values ($1,$2,$3,$4) returning id', [b.businessId, a.userId, b.preferredMonth, b.topics])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.get('/interviews', { schema: { tags: ['spotlight'], querystring: z.object({ businessId: uuid.optional(), status: z.string().max(20).optional() }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      if (q.businessId) await requireBizRole(t, q.businessId, ANY_ROLE); else await requirePerm(req, t, 'spotlight.manage');
      const rows = (await t.query(`select i.*, b.display_name, b.slug from spotlight_interviews i join businesses b on b.id = i.business_id
        where ($1::uuid is null or i.business_id = $1) and ($2::text is null or i.status = $2) order by i.preferred_month, i.created_at limit 300`, [q.businessId ?? null, q.status ?? null])).rows;
      return { interviews: rows.map(ivView) };
    });
  });
  // The Spotlight team schedules and records; the member consents before anything recorded can be published.
  app.post('/interviews/:id', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['schedule', 'recorded', 'decline', 'cancel', 'consent']),
    scheduledAt: z.string().datetime({ offset: true }).optional(), location: z.string().max(300).optional(), prepNotes: z.string().max(4000).optional() }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const i = (await t.query('select * from spotlight_interviews where id = $1 for update', [req.params.id])).rows[0];
      if (!i) throw notFound('interview');
      if (b.action === 'consent' || b.action === 'cancel') {
        await requireBizRole(t, i.business_id, ['owner']);
        if (b.action === 'consent') { if (i.status !== 'recorded') throw bad('not_recorded'); await t.query(`update spotlight_interviews set honoree_consent_at = now(), status = 'approved' where id = $1`, [i.id]); }
        else { if (!['requested', 'scheduled'].includes(i.status)) throw bad('not_open'); await t.query(`update spotlight_interviews set status = 'canceled' where id = $1`, [i.id]); }
        return { ok: true };
      }
      await requirePerm(req, t, 'spotlight.manage');
      if (!['requested','scheduled'].includes(i.status)) throw bad('not_open');
      if (b.action === 'schedule') {
        if (!b.scheduledAt) throw bad('time_required');
        await t.query(`update spotlight_interviews set status = 'scheduled', scheduled_at = $2, location = $3, prep_notes = coalesce($4, prep_notes) where id = $1`, [i.id, b.scheduledAt, b.location ?? null, b.prepNotes ?? null]);
      } else if (b.action === 'recorded') { if (i.status !== 'scheduled') throw bad('not_scheduled'); await t.query(`update spotlight_interviews set status = 'recorded' where id = $1`, [i.id]); }
      else await t.query(`update spotlight_interviews set status = 'declined' where id = $1`, [i.id]);
      for (const u of await leadsOf(t, i.business_id)) await notify(t, { userId: u, event: 'spotlight.update', title: `Your Spotlight interview is ${b.action === 'recorded' ? 'recorded and waiting for your approval' : b.action === 'schedule' ? 'scheduled' : 'declined'}`, link: '/portal/interviews', dedupeKey: `si:${i.id}:${b.action}:${Date.now()}:${u}` });
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- Spotlight of the Month (P-01 management)
  const fView = (f: any, listings: any[] = []) => ({ id: f.id, month: f.month, headline: f.headline, story: f.story, videoUrl: f.video_url, coverUrl: f.cover_url, status: f.status,
    publishAt: f.publish_at, expiresAt: f.expires_at, publishedAt: f.published_at, archivedAt: f.archived_at, showWeb: f.show_web, showApp: f.show_app,
    socialChannels: f.social_channels, socialMessage: f.social_message, allowMultiple: f.allow_multiple, approvedAt: f.approved_at,
    revision: f.editorial_revision, wordingApproved: !!f.legacy_release || (f.editorial_approved_revision != null && f.editorial_approved_revision === f.editorial_revision), wordingApprovedAt: f.editorial_approved_at,
    products: listings.filter(l => !['service', 'consultation'].includes(l.kind)).map(lView), services: listings.filter(l => ['service', 'consultation'].includes(l.kind)).map(lView),
    business: { id: f.business_id, name: f.display_name, slug: f.slug, city: f.city } });
  const lView = (l: any) => ({ id: l.id, name: l.name, kind: l.kind, priceCents: l.price_cents, pricingMode: l.pricing_mode });
  const withListings = async (t: Tx, rows: any[]) => {
    const ids = [...new Set(rows.flatMap(r => r.featured_listing_ids ?? []))];
    const ls = ids.length ? (await t.query(`select id, name, kind, price_cents, pricing_mode from listings where id = any($1) and status = 'published'`, [ids])).rows : [];
    return rows.map(r => fView(r, ls.filter(l => (r.featured_listing_ids ?? []).includes(l.id))));
  };
  const FSEL = `select f.*, b.display_name, b.slug, b.city from spotlight_features f join businesses b on b.id = f.business_id`;
  // Public: the published spotlight(s), on the website or in the mobile app.
  app.get('/features', { schema: { tags: ['spotlight'], querystring: z.object({ limit: z.coerce.number().int().min(1).max(60).default(12), channel: z.enum(['web', 'app']).default('web') }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const rows = (await t.query(`${FSEL} where f.status = 'published' and f.interview_id is not null and app.biz_listed(f.business_id) and ${req.query.channel === 'app' ? 'f.show_app' : 'f.show_web'}
        order by f.month desc, f.publish_at desc limit $1`, [req.query.limit])).rows;
      return { features: await withListings(t, rows) };
    });
  });
  // Public: Spotlight History, every spotlight that has been published, including expired and archived ones.
  app.get('/features/history', { schema: { tags: ['spotlight'], querystring: z.object({ limit: z.coerce.number().int().min(1).max(120).default(60) }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const rows = (await t.query(`${FSEL} where f.status in ('published','expired','archived') and f.interview_id is not null and f.show_web and app.biz_listed(f.business_id) order by f.month desc, f.publish_at desc limit $1`, [req.query.limit])).rows;
      return { features: await withListings(t, rows) };
    });
  });
  // Office: every spotlight with its status, for the 24-month schedule.
  app.get('/features/admin', { schema: { tags: ['spotlight'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage');
      const rows = (await t.query(`select f.*, b.display_name, b.slug, b.city, cs.crm_business_id, cs.contact_id crm_contact_id, cb.display_name crm_business_name
        from spotlight_features f join businesses b on b.id = f.business_id left join spotlight_crm_sources cs on cs.feature_id = f.id left join businesses cb on cb.id = cs.crm_business_id
        order by f.month desc, f.publish_at desc limit 200`)).rows;
      const src = new Map(rows.filter(r => r.crm_business_id).map(r => [r.id, { businessId: r.crm_business_id, businessName: r.crm_business_name, contactId: r.crm_contact_id }]));
      const canPublish = (await t.query(`select app.has_perm('spotlight.publish') x`)).rows[0].x;
      const res = await results(t, rows.filter(r => ['published', 'expired', 'archived'].includes(r.status)).map(r => r.id));
      return { features: (await withListings(t, rows)).map(f => ({ ...f, crmSource: src.get(f.id) ?? null, results: res.get(f.id) ?? null })), canPublish, horizonMonths: 24 };
    });
  });
  app.get('/features/can', { schema: { tags: ['spotlight'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => (await t.query(`select app.has_perm('spotlight.manage') manage, app.has_perm('spotlight.publish') publish`)).rows[0]);
  });
  app.get('/features/listings/:businessId', { schema: { tags: ['spotlight'], params: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage');
      return { listings: (await t.query(`select id, name, kind, price_cents, pricing_mode from listings where business_id = $1 and status = 'published' order by kind, name`, [req.params.businessId])).rows.map(lView) };
    });
  });

  const fBody = z.object({ month, businessId: uuid, interviewId: uuid.optional(), headline: z.string().trim().min(5).max(160), story: z.string().trim().min(20).max(8000),
    videoUrl: https.optional(), coverUrl: https.optional(), listingIds: z.array(uuid).max(12).default([]), publishAt: z.string().datetime({ offset: true }).optional(), expiresAt: z.string().datetime({ offset: true }).optional(),
    showWeb: z.boolean().default(true), showApp: z.boolean().default(true), socialChannels: z.array(z.enum(['facebook', 'instagram', 'linkedin', 'x', 'tiktok', 'youtube', 'threads'])).max(7).default([]),
    socialMessage: z.string().trim().max(500).optional(), allowMultiple: z.boolean().default(false), submit: z.boolean().default(false),
    // RR-218 (V30 0054): the CRM contact this spotlight came from. Kept for the office only; never shown publicly.
    crmBusinessId: uuid.optional(), crmContactId: uuid.optional() });
  async function checkFeature(t: Tx, b: z.infer<typeof fBody>, selfId: string | null) {
    if (!(await t.query('select app.biz_listed($1) x', [b.businessId])).rows[0].x) throw bad('not_active_member', 'Spotlight of the Month goes to an active member business.');
    const h = (await t.query(`select $1::date > (date_trunc('month', now() at time zone 'America/Chicago') + interval '24 months')::date far, $1::date < date_trunc('month', now() at time zone 'America/Chicago')::date past`, [b.month])).rows[0];
    if (h.far) throw bad('too_far_ahead', 'Spotlights can be scheduled up to 24 months ahead.');
    if (h.past && !selfId) throw bad('month_passed', 'Choose this month or a later one.');
    if (b.allowMultiple && !(await t.query(`select app.has_perm('spotlight.publish') x`)).rows[0].x) throw forbidden();
    const others = (await t.query(`select allow_multiple from spotlight_features where month = $1 and status not in ('withdrawn') and ($2::uuid is null or id <> $2) for update`, [b.month, selfId])).rows;
    if (others.length && !(b.allowMultiple && others.every(o => o.allow_multiple))) throw bad('month_taken', 'That month already has a Spotlight. An administrator who can publish may authorize more than one featured member for the month.');
    if (!b.interviewId || !(await t.query('select 1 from spotlight_interviews where id=$1 and business_id=$2', [b.interviewId, b.businessId])).rowCount) throw bad('interview_required');
    if (b.listingIds.length && (await t.query(`select count(*)::int n from listings where id = any($1) and business_id = $2 and status = 'published'`, [b.listingIds, b.businessId])).rows[0].n !== b.listingIds.length) throw bad('listing_not_found', 'Featured products and services must be active listings of the featured business.');
  }
  const pubSql = `coalesce($9::timestamptz, ($1::date::timestamp at time zone 'America/Chicago'))`;
  const expSql = `coalesce($10::timestamptz, (($1::date + interval '1 month')::timestamp at time zone 'America/Chicago'))`;
  const winSql = `${pubSql}, ${expSql}`;
  const params = (b: z.infer<typeof fBody>) => [b.month, b.businessId, b.interviewId ?? null, b.headline, b.story, b.videoUrl ?? null, b.coverUrl ?? null, b.listingIds, b.publishAt ?? null, b.expiresAt ?? null,
    b.showWeb, b.showApp, b.socialChannels, b.socialMessage ?? null, b.allowMultiple];
  // RR-221 (click test P3-W03): the owner gets the approval notice whenever a Spotlight waits for their approval: sent for approval from the
  // list, created with Send for approval now, or sent back by an office edit. One notice per wording revision.
  async function wordingNotice(t: Tx, id: string) {
    const f = (await t.query('select * from spotlight_features where id = $1', [id])).rows[0];
    if (!f || f.status !== 'pending_approval' || f.legacy_release || f.editorial_approved_revision === f.editorial_revision) return;
    for (const u of await leadsOf(t, f.business_id)) await notify(t, { userId: u, event: 'spotlight.update',
      title: `Approve the wording of your Spotlight for ${monthName(f.month)}`, body: `Headline: ${f.headline}. The owner of the business approves the headline and story before it can run.`, link: '/portal/interviews', dedupeKey: `spotlight-wording:${f.id}:${f.editorial_revision}:${u}` });
  }
  app.post('/features', { schema: { tags: ['spotlight'], body: fBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage');
      await t.query(`select pg_advisory_xact_lock(hashtext('spotlight:' || $1))`, [b.month]);
      if (!!b.crmBusinessId !== !!b.crmContactId) throw bad('crm_source_incomplete', 'Pick both the CRM and the contact, or neither.');
      if (b.crmBusinessId) {
        const c = (await t.query(`select c.linked_business_id, app.biz_role($1) r from crm_contacts c where c.id = $2 and c.business_id = $1 and c.archived_at is null and c.merged_into is null`, [b.crmBusinessId, b.crmContactId])).rows[0];
        if (!c || !['owner', 'manager'].includes(c.r ?? '')) throw notFound('contact');
        if (c.linked_business_id !== b.businessId) throw bad('spotlight_member_mismatch', 'That CRM contact is linked to a different member business.');
      }
      await checkFeature(t, b, null);
      const made = (await t.query(`insert into spotlight_features(month, business_id, interview_id, headline, story, video_url, cover_url, featured_listing_ids, publish_at, expires_at, show_web, show_app, social_channels, social_message, allow_multiple, created_by, status, submitted_by, submitted_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8, ${winSql}, $11,$12,$13,$14,$15,$16, $17, case when $17 = 'pending_approval' then $16::uuid end, case when $17 = 'pending_approval' then now() end) returning id, status`,
        [...params(b), a.userId, b.submit ? 'pending_approval' : 'draft'])).rows[0];
      if (b.crmBusinessId) await t.query('insert into spotlight_crm_sources(feature_id, crm_business_id, contact_id) values ($1, $2, $3)', [made.id, b.crmBusinessId, b.crmContactId]);
      await wordingNotice(t, made.id);
      return made;
    });
    return reply.code(201).send(out);
  });
  app.patch('/features/:id', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: fBody.omit({ submit: true }) } }, async (req) => {
    req.requireUser(); const b = { ...req.body, submit: false };
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.manage');
      const f = (await t.query('select status from spotlight_features where id = $1 for update', [req.params.id])).rows[0];
      if (!f) throw notFound('feature');
      if (!['draft', 'pending_approval', 'scheduled'].includes(f.status)) throw bad('not_editable', 'Published, expired and archived spotlights are kept as they ran.');
      await t.query(`select pg_advisory_xact_lock(hashtext('spotlight:' || $1))`, [b.month]);
      await checkFeature(t, b, req.params.id);
      // An edit sends a scheduled spotlight back for approval.
      await t.query(`update spotlight_features set month=$1, business_id=$2, interview_id=$3, headline=$4, story=$5, video_url=$6, cover_url=$7, featured_listing_ids=$8, publish_at=${pubSql}, expires_at=${expSql},
        show_web=$11, show_app=$12, social_channels=$13, social_message=$14, allow_multiple=$15, updated_at=now(), status = case when status = 'scheduled' then 'pending_approval' else status end where id = $16`, [...params(b), req.params.id]);
      await wordingNotice(t, req.params.id);
      return { ok: true };
    });
  });
  // RR-217 (V30 0052): the featured business sees its Spotlight before it runs, and the owner approves the exact wording.
  // RR-227 (C21-0186): Spotlight results for the featured business (owner or manager): story visits, questions asked from the
  // Spotlight page, and CRM deals marked won for people who first asked through that Spotlight.
  const RAN = `('published', 'expired', 'archived')`;
  const results = async (t: Tx, ids: string[]) => {
    const m = new Map<string, any>();
    for (const id of ids) m.set(id, (await t.query('select app.spotlight_results($1) r', [id])).rows[0].r);
    return m;
  };
  app.get('/features/results', { schema: { tags: ['spotlight'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ['owner', 'manager']);
      const rows = (await t.query(`select f.id, to_char(f.month, 'YYYY-MM-DD') month_s, f.headline, f.status from spotlight_features f
        where f.business_id = $1 and f.status in ${RAN} order by f.month desc limit 24`, [req.query.businessId])).rows;
      const r = await results(t, rows.map(x => x.id));
      return { features: rows.map(x => ({ id: x.id, month: x.month_s, headline: x.headline, status: x.status, results: r.get(x.id) })) };
    });
  });
  app.get('/features/mine', { schema: { tags: ['spotlight'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ['owner', 'manager']);
      const owner = (await t.query('select app.biz_role($1) r', [req.query.businessId])).rows[0].r === 'owner';
      const rows = (await t.query(`${FSEL} where f.business_id = $1 and f.status in ('draft', 'pending_approval', 'scheduled', 'published') order by f.month desc limit 24`, [req.query.businessId])).rows;
      return { features: await withListings(t, rows), canApprove: owner };
    });
  });
  const WORDING: Record<string, [number, string, string]> = {
    not_found: [404, 'feature_not_found', 'Only the business owner can approve this Spotlight.'],
    not_editable: [409, 'not_editable', 'This Spotlight has already run, so its wording is kept as it ran.'],
    stale_revision: [409, 'stale_revision', 'The Spotlight changed while you were reading it. Read the new wording and approve again.'],
    not_active_member: [409, 'not_active_member', 'Spotlight of the Month goes to an active member business.'],
    consent_required: [409, 'consent_required', 'Approve the recorded interview first.'],
  };
  app.post('/features/:id/wording', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ revision: z.number().int().min(1), approve: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select app.review_spotlight_editorial($1, $2, $3) result', [req.params.id, req.body.revision, req.body.approve])).rows[0].result as string;
      const e = WORDING[r];
      if (e) throw new ApiError(e[0], e[1], e[2]);
      const f = (await t.query('select business_id from spotlight_features where id = $1', [req.params.id])).rows[0];
      if (r === 'ok') await audit(t, { actor: a.userId, action: req.body.approve ? 'spotlight.wording.approve' : 'spotlight.wording.withdraw', targetType: 'spotlight_feature', targetId: req.params.id, businessId: f.business_id });
      return { ok: true, result: r };
    });
  });
  // Workflow: submit for approval, approve (schedules it), return to draft, withdraw.
  async function approve(t: Tx, f: any, by: string) {
    if (!f.interview_id) throw bad('consent_required');
    const iv = (await t.query("select honoree_consent_at from spotlight_interviews where id = $1 and business_id = $2 and status = 'approved' for update", [f.interview_id, f.business_id])).rows[0];
    if (!iv?.honoree_consent_at) throw bad('consent_required', 'The member has not approved the recorded interview yet.');
    // RR-217 (V30 0052): the business owner approves the exact headline and story first.
    if (!f.legacy_release && f.editorial_approved_revision !== f.editorial_revision) throw bad('wording_approval_required', 'The business owner has not approved this exact headline and story yet.');
    await t.query(`update spotlight_features set status = 'scheduled', approved_by = $2, approved_at = now(), updated_at = now() where id = $1`, [f.id, by]);
    // RR-154 (S25-0067): the selected member business hears before publication (event spotlight.selected), once per spotlight and publication time.
    const pub = new Date(f.publish_at);
    for (const u of await leadsOf(t, f.business_id)) await notify(t, { userId: u, event: 'spotlight.selected', title: `Your business is Spotlight of the Month for ${monthName(f.month)}`,
      body: `It publishes on ${central(pub)}. Headline: ${f.headline}`, link: '/portal/interviews', dedupeKey: `spotlight-sel:${f.id}:${pub.toISOString()}:${u}` });
  }
  // RR-154: a member told their spotlight is scheduled hears when it is withdrawn before it runs.
  async function withdrawnNotice(t: Tx, f: any) {
    if (f.status !== 'scheduled') return;
    for (const u of await leadsOf(t, f.business_id)) await notify(t, { userId: u, event: 'spotlight.update', title: `Your Spotlight of the Month for ${monthName(f.month)} will not run as scheduled`,
      body: 'THE NET team withdrew it before publication.', link: '/portal/interviews', dedupeKey: `spotlight-wd:${f.id}:${Date.now()}:${u}` });
  }
  app.post('/features/:id/status', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['submit', 'approve', 'return', 'withdraw']) }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, req.body.action === 'approve' ? 'spotlight.publish' : 'spotlight.manage');
      const f = (await t.query('select * from spotlight_features where id = $1 for update', [req.params.id])).rows[0];
      if (!f) throw notFound('feature');
      const from: Record<string, string[]> = { submit: ['draft'], approve: ['draft', 'pending_approval'], return: ['pending_approval', 'scheduled'], withdraw: ['draft', 'pending_approval', 'scheduled', 'published'] };
      if (!from[req.body.action]!.includes(f.status)) throw bad('wrong_status', `A ${f.status.replace('_', ' ')} spotlight cannot be changed that way.`);
      if (req.body.action === 'submit') await t.query(`update spotlight_features set status = 'pending_approval', submitted_by = $2, submitted_at = now(), updated_at = now() where id = $1`, [f.id, a.userId]);
      if (req.body.action === 'submit') await wordingNotice(t, f.id);
      if (req.body.action === 'approve') await approve(t, f, a.userId);
      if (req.body.action === 'return') await t.query(`update spotlight_features set status = 'draft', approved_by = null, approved_at = null, updated_at = now() where id = $1`, [f.id]);
      if (req.body.action === 'withdraw') { await t.query(`update spotlight_features set status = 'withdrawn', updated_at = now() where id = $1`, [f.id]); await withdrawnNotice(t, f); }
    });
    await app.db.system(t => spotlightSync(t));
    return { ok: true };
  });
  // Earlier one-step control, kept: publish = approve and schedule; publishing happens at the scheduled time. publish false = withdraw.
  app.post('/features/:id/publish', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ publish: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'spotlight.publish');
      const f = (await t.query('select * from spotlight_features where id = $1 for update', [req.params.id])).rows[0];
      if (!f) throw notFound('feature');
      if (req.body.publish) { if (['draft', 'pending_approval'].includes(f.status)) await approve(t, f, a.userId); }
      else { await t.query(`update spotlight_features set status = 'withdrawn', updated_at = now() where id = $1`, [f.id]); await withdrawnNotice(t, f); }
    });
    await app.db.system(t => spotlightSync(t));
    return { ok: true };
  });

  // ---------------------------------------------------------------- content library
  const liView = (i: any) => ({ id: i.id, kind: i.kind, title: i.title, url: i.url, caption: i.caption, approved: !!i.approved_at, public: !!i.public_at,
    takenDown: i.taken_down_at ? { at: i.taken_down_at, reason: i.taken_down_reason } : null, withdrawn: i.withdrawn_at ? { at: i.withdrawn_at, reason: i.withdrawn_reason } : null, business: { id: i.business_id, name: i.display_name, slug: i.slug }, createdAt: i.created_at });
  app.get('/library', { schema: { tags: ['spotlight'], querystring: z.object({ businessId: uuid.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const rows = (await t.query(`select i.*, b.display_name, b.slug from library_items i join businesses b on b.id = i.business_id where ($1::uuid is null or i.business_id = $1) and (i.withdrawn_at is null or app.in_biz(i.business_id)) order by i.created_at desc limit 300`, [req.query.businessId ?? null])).rows;
      return { items: rows.map(liView) };
    });
  });
  app.post('/library', { schema: { tags: ['spotlight'], body: z.object({ businessId: uuid, kind: z.enum(['clip', 'photo', 'story', 'quote', 'graphic']), title: z.string().trim().min(3).max(160),
    url: https, caption: z.string().max(1000).optional(), featureId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const own = (await t.query('select app.in_biz($1) x', [b.businessId])).rows[0].x;
      if (!own) await requirePerm(req, t, 'spotlight.manage');
      // Items a business adds about itself are approved by that act; items the Spotlight team adds wait for the business.
      // Clips post to the Event Gallery right away with no approval step (Steven 2026-12-16); administrators can take one down afterwards.
      if (b.kind === 'clip' && (await t.query('select app.gallery_restricted($1) x', [b.businessId])).rows[0].x) throw forbidden('gallery_restricted', 'This business is restricted from posting clips. Contact the membership office.');
      const r = (await t.query(`insert into library_items(business_id, kind, title, url, caption, feature_id, created_by, approved_at, public_at) values ($1,$2,$3,$4,$5,$6,$7, case when $8 then now() end, case when $2 = 'clip' then now() end) returning id`,
        [b.businessId, b.kind, b.title, b.url, b.caption ?? null, b.featureId ?? null, a.userId, own])).rows[0];
      if (!own) for (const u of await leadsOf(t, b.businessId)) await notify(t, { userId: u, event: 'library.approval', title: 'New Spotlight material is waiting for your approval', body: b.title, link: '/portal/library', dedupeKey: 'li:' + r.id + ':' + u });
      return r;
    });
    return reply.code(201).send(out);
  });
  // Public: the newest posted clips, for the Event Gallery. Taken down clips are left out.
  app.get('/clips', { schema: { tags: ['spotlight'], querystring: z.object({ limit: z.coerce.number().int().min(1).max(12).default(3) }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const rows = (await t.query(`select i.id, i.title, i.url, i.caption, i.public_at, b.display_name, b.slug from library_items i join businesses b on b.id = i.business_id
      where i.public_at is not null and i.kind = 'clip' and i.taken_down_at is null and app.biz_listed(i.business_id) order by i.public_at desc limit $1`, [req.query.limit])).rows;
    return { clips: rows.map(r => ({ id: r.id, title: r.title, url: r.url, caption: r.caption, business: { name: r.display_name, slug: r.slug } })) };
  }));
  app.post('/library/:id/public', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ show: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const i = (await t.query('select * from library_items where id = $1', [req.params.id])).rows[0];
      if (!i) throw notFound('item');
      await requireBizRole(t, i.business_id, ['owner', 'manager']);
      if (req.body.show && i.kind !== 'clip') throw bad('not_a_clip', 'Only a clip can be shown in the Event Gallery.');
      if (req.body.show && i.taken_down_at) throw forbidden('taken_down', 'An administrator took this clip down.');
      if (req.body.show && (await t.query('select app.gallery_restricted($1) x', [i.business_id])).rows[0].x) throw forbidden('gallery_restricted', 'This business is restricted from posting clips.');
      await t.query('update library_items set public_at = case when $2 then now() else null end where id = $1', [i.id, req.body.show]);
      return { ok: true };
    });
  });
  // ---------------------------------------------------------------- Event Gallery moderation (content.moderate)
  app.get('/gallery/moderation', { schema: { tags: ['spotlight'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      const clips = (await t.query(`select i.*, b.display_name, b.slug from library_items i join businesses b on b.id = i.business_id where i.kind = 'clip' and i.public_at is not null order by i.public_at desc limit 200`)).rows;
      const restr = (await t.query(`select r.id, r.business_id, r.reason, r.restricted_at, b.display_name from gallery_restrictions r join businesses b on b.id = r.business_id where r.lifted_at is null order by r.restricted_at desc`)).rows;
      const log = (await t.query(`select l.action, l.reason, l.at, p.display_name actor, coalesce(b.display_name, ib.display_name) business, i.title from library_moderation_log l
        left join public_people p on p.id = l.actor_id left join businesses b on b.id = l.business_id left join library_items i on i.id = l.item_id left join businesses ib on ib.id = i.business_id order by l.at desc limit 100`)).rows;
      return { clips: clips.map(liView), restrictions: restr.map(x => ({ id: x.id, businessId: x.business_id, business: x.display_name, reason: x.reason, at: x.restricted_at })),
        log: log.map(x => ({ action: x.action, reason: x.reason, at: x.at, by: x.actor, business: x.business, clip: x.title })) };
    });
  });
  app.post('/gallery/clips/:id/take-down', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      const i = (await t.query(`update library_items set taken_down_at = now(), taken_down_by = $2, taken_down_reason = $3 where id = $1 and kind = 'clip' and taken_down_at is null returning id, business_id, title`, [req.params.id, a.userId, req.body.reason])).rows[0];
      if (!i) throw notFound('clip');
      await t.query(`insert into library_moderation_log(item_id, actor_id, action, reason) values ($1,$2,'take_down',$3)`, [i.id, a.userId, req.body.reason]);
      for (const u of await leadsOf(t, i.business_id)) await notify(t, { userId: u, event: 'gallery.moderation', title: 'A clip was taken down from the Event Gallery', body: `${i.title}: ${req.body.reason}`, link: '/portal/library', dedupeKey: `gtd:${i.id}:${u}` });
      return { ok: true };
    });
  });
  app.post('/gallery/clips/:id/restore', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      const i = (await t.query(`update library_items set taken_down_at = null, taken_down_by = null, taken_down_reason = null where id = $1 and taken_down_at is not null returning id`, [req.params.id])).rows[0];
      if (!i) throw notFound('clip');
      await t.query(`insert into library_moderation_log(item_id, actor_id, action, reason) values ($1,$2,'restore',$3)`, [i.id, a.userId, req.body.reason]);
      return { ok: true };
    });
  });
  app.post('/gallery/restrictions', { schema: { tags: ['spotlight'], body: z.object({ businessId: uuid, reason: z.string().trim().min(5).max(500) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      if ((await t.query('select app.gallery_restricted($1) x', [req.body.businessId])).rows[0].x) throw conflict('already_restricted', 'This business is already restricted from posting clips.');
      const r = (await t.query(`insert into gallery_restrictions(business_id, reason, restricted_by) values ($1,$2,$3) returning id`, [req.body.businessId, req.body.reason, a.userId])).rows[0];
      await t.query(`insert into library_moderation_log(business_id, actor_id, action, reason) values ($1,$2,'restrict',$3)`, [req.body.businessId, a.userId, req.body.reason]);
      for (const u of await leadsOf(t, req.body.businessId)) await notify(t, { userId: u, event: 'gallery.moderation', title: 'Your business is restricted from posting clips', body: req.body.reason, link: '/portal/library', dedupeKey: `grs:${r.id}:${u}` });
      return r;
    });
    return reply.code(201).send(out);
  });
  app.post('/gallery/restrictions/:id/lift', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      const r = (await t.query(`update gallery_restrictions set lifted_at = now(), lifted_by = $2, lift_reason = $3 where id = $1 and lifted_at is null returning business_id`, [req.params.id, a.userId, req.body.reason])).rows[0];
      if (!r) throw notFound('restriction');
      await t.query(`insert into library_moderation_log(business_id, actor_id, action, reason) values ($1,$2,'lift',$3)`, [r.business_id, a.userId, req.body.reason]);
      return { ok: true };
    });
  });
  app.post('/library/:id/approve', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ approve: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const i = (await t.query('select * from library_items where id = $1', [req.params.id])).rows[0];
      if (!i) throw notFound('item');
      await requireBizRole(t, i.business_id, ['owner', 'manager']);
      if (req.body.approve) await t.query('update library_items set approved_at = now() where id = $1', [i.id]);
      else await t.query('delete from library_items where id = $1', [i.id]);
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- share scoreboard
  // RR-96: months follow Central time, like the rest of THE NET, so the last evening of a month still shows that month.
  const centralMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' }).format(new Date()) + '-01';
  // A share counts when a member records the public link of the post. THE NET feed reposts of a member's post count automatically.
  app.post('/shares', { config: { rateLimit: { max: 60, timeWindow: '1 hour' } }, schema: { tags: ['spotlight'], body: z.object({ businessId: uuid, featuredBusinessId: uuid,
    platform: z.enum(['linkedin', 'facebook', 'instagram', 'x', 'tiktok', 'youtube', 'email', 'other']), url: https, itemId: uuid.optional(),
    reach: z.number().int().min(0).max(1_000_000_000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.businessId === b.featuredBusinessId) throw bad('own_business', 'Shares count when you feature another member.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ANY_ROLE);
      if ((await t.query('select 1 from shares where business_id = $1 and url = $2', [b.businessId, b.url])).rowCount) throw bad('already_recorded');
      // S-14: a confirmed post of a library item counts only while the item can be shared (approved, not withdrawn or taken down).
      if (b.itemId && !(await t.query('select app.item_shareable($1) s', [b.itemId])).rows[0].s) throw bad('item_not_shareable', 'This item can no longer be shared.');
      const s = (await t.query(`insert into shares(business_id, user_id, featured_business_id, platform, url, item_id, reach, reach_updated_at) values ($1,$2,$3,$4,$5,$6,$7, case when $7::int is null then null else now() end) returning id`,
        [b.businessId, a.userId, b.featuredBusinessId, b.platform, b.url, b.itemId ?? null, b.reach ?? null])).rows[0];
      await award(t, a.userId, 'share_recorded', s.id);
      return s;
    });
    return reply.code(201).send(out);
  });
  // Reach is the number the platform shows on the post, entered by the member who posted it. It can be updated as the post keeps reaching people.
  app.patch('/shares/:id', { schema: { tags: ['spotlight'], params: z.object({ id: uuid }), body: z.object({ reach: z.number().int().min(0).max(1_000_000_000) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query('update shares set reach = $2, reach_updated_at = now() where id = $1 returning id', [req.params.id, req.body.reach]);
      if (!r.rowCount) throw notFound('share');
      return { ok: true };
    });
  });
  app.get('/shares', { schema: { tags: ['spotlight'], querystring: z.object({ businessId: uuid, direction: z.enum(['given', 'received']).default('given'), limit: z.coerce.number().int().min(1).max(100).default(50) }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, q.businessId, ANY_ROLE);
      const col = q.direction === 'given' ? 's.business_id' : 's.featured_business_id';
      const r = (await t.query(`select s.*, gb.display_name giver, fb.display_name featured from shares s join businesses gb on gb.id = s.business_id join businesses fb on fb.id = s.featured_business_id
        where ${col} = $1 order by s.created_at desc limit $2`, [q.businessId, q.limit])).rows;
      return { shares: r.map(x => ({ id: x.id, giver: { businessId: x.business_id, name: x.giver }, featured: { businessId: x.featured_business_id, name: x.featured },
        platform: x.platform, url: x.url, reach: x.reach, reachUpdatedAt: x.reach_updated_at, createdAt: x.created_at, mine: q.direction === 'given' })) };
    });
  });
  // RR-93: the Share Scoreboard on the public website. Listed member businesses only: name, page, shares given, members featured, shares received. No links or reach.
  app.get('/scoreboard/public', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['spotlight'], querystring: z.object({ month: month.optional() }) } }, async (req) => {
    const m = req.query.month ?? centralMonth();
    const assoc = req.association?.id; if (!assoc) throw notFound('association');
    const rows = await app.db.system(async t => (await t.query(`with s as (
          select business_id, featured_business_id from shares where created_at >= ($1::date::timestamp at time zone 'America/Chicago') and created_at < (($1::date + interval '1 month')::timestamp at time zone 'America/Chicago')
          union all
          select p.business_id, o.business_id from posts p join posts o on o.id = coalesce(p.repost_of, p.quote_of)
          where p.business_id is not null and o.business_id is not null and p.business_id <> o.business_id and p.status = 'published'
            and p.published_at >= ($1::date::timestamp at time zone 'America/Chicago') and p.published_at < (($1::date + interval '1 month')::timestamp at time zone 'America/Chicago'))
        select b.id, b.display_name, b.slug, count(*)::int given, count(distinct s.featured_business_id)::int members_featured,
          (select count(*)::int from s s2 where s2.featured_business_id = b.id) received
        from s join businesses b on b.id = s.business_id where b.association_id = $2 and app.biz_listed(b.id)
        group by b.id order by given desc, members_featured desc, b.display_name limit 50`, [m, assoc])).rows);
    return { month: m, leaders: rows.map(r => ({ name: r.display_name, slug: r.slug, given: r.given, membersFeatured: r.members_featured, received: r.received })) };
  });
  app.get('/scoreboard', { schema: { tags: ['spotlight'], querystring: z.object({ month: month.optional(), businessId: uuid.optional() }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    const m = q.month ?? centralMonth();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const rows = (await t.query(`with s as (
          select business_id, featured_business_id, 'link' src from shares where created_at >= ($1::date::timestamp at time zone 'America/Chicago') and created_at < (($1::date + interval '1 month')::timestamp at time zone 'America/Chicago')
          union all
          select p.business_id, o.business_id, 'feed' from posts p join posts o on o.id = coalesce(p.repost_of, p.quote_of)
          where p.business_id is not null and o.business_id is not null and p.business_id <> o.business_id and p.status = 'published'
            and p.published_at >= ($1::date::timestamp at time zone 'America/Chicago') and p.published_at < (($1::date + interval '1 month')::timestamp at time zone 'America/Chicago'))
        select b.id, b.display_name, b.slug, count(*)::int given, count(distinct s.featured_business_id)::int members_featured,
          (select count(*)::int from s s2 where s2.featured_business_id = b.id) received
        from s join businesses b on b.id = s.business_id group by b.id order by given desc, members_featured desc limit 50`, [m])).rows;
      let mine = null;
      if (q.businessId) {
        await requireBizRole(t, q.businessId, ANY_ROLE);
        const r = (await t.query(`select count(*)::int given, count(distinct featured_business_id)::int featured, coalesce(sum(reach), 0)::bigint reach from shares where business_id = $1 and created_at >= ($2::date::timestamp at time zone 'America/Chicago') and created_at < (($2::date + interval '1 month')::timestamp at time zone 'America/Chicago')`, [q.businessId, m])).rows[0];
        const f = (await t.query(`select count(*)::int n from posts p join posts o on o.id = coalesce(p.repost_of, p.quote_of) where p.business_id = $1 and o.business_id is not null and o.business_id <> $1
          and p.published_at >= ($2::date::timestamp at time zone 'America/Chicago') and p.published_at < (($2::date + interval '1 month')::timestamp at time zone 'America/Chicago')`, [q.businessId, m])).rows[0];
        const rec = (await t.query(`select count(*)::int n, coalesce(sum(reach), 0)::bigint reach from shares where featured_business_id = $1 and created_at >= ($2::date::timestamp at time zone 'America/Chicago') and created_at < (($2::date + interval '1 month')::timestamp at time zone 'America/Chicago')`, [q.businessId, m])).rows[0];
        mine = { given: r.given + f.n, membersFeatured: r.featured, received: rec.n, goal: 3, reachGiven: Number(r.reach), reachReceived: Number(rec.reach) };
      }
      return { month: m, leaders: rows.map(r => ({ businessId: r.id, name: r.display_name, slug: r.slug, given: r.given, membersFeatured: r.members_featured, received: r.received })), mine };
    });
  });

  // ---------------------------------------------------------------- sponsors
  app.get('/sponsors/tiers', { schema: { tags: ['sponsors'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const r = (await t.query('select * from sponsor_tiers where active order by rank, name')).rows;
    const spots = new Map((await t.query('select * from app.sponsor_package_spots()')).rows.map(x => [x.tier_key, x]));
    // RR-190: package fields from the sponsor program plan. Prices and limits are the office's to set; empty fields stay empty.
    return { tiers: r.map(x => ({ id: x.id, key: x.key, name: x.name, rank: x.rank, kind: x.kind, priceCents: x.price_cents == null ? null : Number(x.price_cents), interval: x.interval, benefits: x.benefits,
      fits: x.fits, activeLimit: x.active_limit, categoryExclusive: x.category_exclusive, placements: x.placements, introsPerQuarter: x.intros_per_quarter, speakingSeats: x.speaking_seats,
      spotlightInterviews: x.spotlight_interviews, deliverablesTemplate: x.deliverables_template, active: spots.get(x.key)?.active ?? 0, spotsLeft: spots.get(x.key)?.spots_left ?? null })) };
  }));
  app.get('/sponsors/current', { schema: { tags: ['sponsors'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    // RR-53: a sponsorship run through the agreement desk shows only while an agreement is active today (null from app.sponsor_live means none is).
    const r = (await t.query(`select business_id, display_name, slug, tier, tier_key, slots from app.current_sponsor_rows() order by rank, display_name`)).rows;
    return { sponsors: r.map(x => ({ businessId: x.business_id, name: x.display_name, slug: x.slug, tier: x.tier, tierKey: x.tier_key, placements: x.slots })) };
  }));
  // S25-0325..0334: the dedicated sponsor profile, shown only while the business is a current sponsor. Logo, description, story, promotional video,
  // products and services, website, contact (card fields at the level the sponsor chose), special offers (members), sponsored events and buttons.
  app.get('/sponsors/profile/:slug', { schema: { tags: ['sponsors'], params: z.object({ slug: z.string().regex(/^[a-z0-9-]{3,80}$/) }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const s = (await t.query(`select * from app.current_sponsor_rows() where slug = $1`, [req.params.slug])).rows[0];
    if (!s) throw notFound('sponsor');
    const b = (await t.query('select * from businesses where id = $1', [s.business_id])).rows[0];
    const page = await loadPage(t, s.business_id, 'en');
    const published = page?.page?.status === 'published';
    const story = published ? (page!.sections as any[]).find(x => x.key === 'story') : null;
    const member = !!req.auth && (await t.query('select app.active_member() m')).rows[0].m;
    const listings = (await t.query(`select id, kind, name, category, left(description, 300) description, pricing_mode, price_cents, price_min_cents, price_max_cents from listings where business_id = $1 and status = 'published'
      and (visibility = 'public' or $2) order by featured desc, created_at desc limit 12`, [s.business_id, member])).rows;
    const offers = (await t.query(`select id, title, details, terms, ends_on from member_offers where business_id = $1 and status = 'active' and starts_on <= current_date and (ends_on is null or ends_on >= current_date) order by created_at desc limit 20`, [s.business_id])).rows;
    const events = (await t.query(`select id, title, starts_at, time_zone, venue_name, visibility from events where $1 = any(sponsor_business_ids) and status = 'published' and ends_at >= now()
      and (visibility = 'public' or $2) order by starts_at limit 20`, [s.business_id, member])).rows;
    const contact = (await t.query('select app.sponsor_contact($1) c', [s.business_id])).rows[0].c;
    return {
      sponsor: { name: s.display_name, slug: s.slug, tier: s.tier, tierKey: s.tier_key, placements: s.slots },
      business: { id: b.id, name: b.display_name, logoAssetId: b.logo_asset_id, summary: b.summary, services: b.services_text, website: b.website, city: b.city, region: b.region, verified: b.verification_status === 'verified' },
      story: story ? (typeof story.body === 'string' ? story.body : story.body?.text ?? null) : null,
      introVideoAssetId: published ? page!.page!.introVideoAssetId ?? null : null,
      buttons: published ? { bookingUrl: null, items: page!.page!.buttons ?? [] } : { bookingUrl: null, items: [] },
      memberPage: published ? `/m/${s.slug}` : null,
      listings: listings.map(l => ({ id: l.id, kind: l.kind, name: l.name, category: l.category, description: l.description, pricingMode: l.pricing_mode, priceCents: l.price_cents, priceMinCents: l.price_min_cents, priceMaxCents: l.price_max_cents })),
      // Member Offers are for active members (B-15); guests see how many there are.
      offers: member ? offers.map(o => ({ id: o.id, title: o.title, details: o.details, terms: o.terms, endsOn: o.ends_on })) : null,
      offerCount: member ? offers.length : (await t.query('select app.sponsor_offer_count($1) n', [s.business_id])).rows[0].n,
      events: events.map(e => ({ id: e.id, title: e.title, startsAt: e.starts_at, timeZone: e.time_zone, venueName: e.venue_name })),
      contact: contact ?? null,
    };
  }));
  // RR-172 (LP-0052): what each current sponsor buys, how to get on its vendor list, its contact (name, title, direct line) and its programs link.
  // Active members read the list; the owner and managers of a business set its own entry. A field left out is cleared.
  const vendorRow = (v: any) => v ? { buys: v.buys, vendorSteps: v.vendor_steps, contactName: v.contact_name, contactTitle: v.contact_title, contactPhone: v.contact_phone, programsUrl: v.programs_url, updatedAt: v.updated_at } : null;
  app.get('/sponsors/vendor-list', { schema: { tags: ['sponsors'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const r = (await t.query(`select s.business_id, s.display_name, s.slug, s.tier, s.rank, v.* from app.current_sponsor_rows() s left join sponsor_vendor_info v on v.business_id = s.business_id order by s.rank, s.display_name`)).rows;
      return { sponsors: r.map(x => ({ businessId: x.business_id, name: x.display_name, slug: x.slug, tier: x.tier, vendor: x.updated_at ? vendorRow(x) : null })) };
    });
  });
  app.get('/sponsors/vendor-info/:businessId', { schema: { tags: ['sponsors'], params: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const v = (await t.query('select * from sponsor_vendor_info where business_id = $1', [req.params.businessId])).rows[0];
      const current = (await t.query('select exists (select 1 from app.current_sponsor_rows() s where s.business_id = $1) c', [req.params.businessId])).rows[0].c;
      return { currentSponsor: current, vendor: vendorRow(v) };
    });
  });
  const opt = (n: number) => z.string().trim().max(n).optional();
  app.put('/sponsors/vendor-info/:businessId', { schema: { tags: ['sponsors'], params: z.object({ businessId: uuid }), body: z.object({
    buys: opt(1000), vendorSteps: opt(1000), contactName: opt(120), contactTitle: opt(120),
    contactPhone: z.string().trim().regex(/^[0-9+() .-]{7,30}$/).optional(), programsUrl: z.string().trim().max(500).regex(/^https:\/\//).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body; const n = (x?: string) => x ? x : null;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const v = (await t.query(`insert into sponsor_vendor_info(business_id, buys, vendor_steps, contact_name, contact_title, contact_phone, programs_url, updated_by) values ($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict (business_id) do update set buys = excluded.buys, vendor_steps = excluded.vendor_steps, contact_name = excluded.contact_name, contact_title = excluded.contact_title,
          contact_phone = excluded.contact_phone, programs_url = excluded.programs_url, updated_by = excluded.updated_by, updated_at = now() returning *`,
        [req.params.businessId, n(b.buys), n(b.vendorSteps), n(b.contactName), n(b.contactTitle), n(b.contactPhone), n(b.programsUrl), a.userId])).rows[0];
      return { vendor: vendorRow(v) };
    });
  });
  const pkg = { kind: z.enum(['annual', 'program', 'event']).default('annual'), fits: z.string().trim().max(300).optional(), activeLimit: z.number().int().min(1).max(1000).optional(),
    categoryExclusive: z.boolean().default(false), placements: z.array(z.string().trim().min(1).max(80)).max(20).default([]), introsPerQuarter: z.number().int().min(0).max(100).optional(),
    speakingSeats: z.number().int().min(0).max(100).optional(), spotlightInterviews: z.number().int().min(0).max(100).optional(), deliverablesTemplate: z.array(z.string().trim().min(1).max(200)).max(20).default([]) };
  const tierBody = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{1,29}$/), name: z.string().min(2).max(60), rank: z.number().int().default(100),
    priceCents: z.number().int().min(0).optional(), interval: z.enum(['month', 'quarter', 'year', 'event']).optional(), benefits: z.array(z.string().max(200)).max(20).default([]), ...pkg });
  const tierArgs = (b: z.infer<typeof tierBody>) => [b.key, b.name, b.rank, b.priceCents ?? null, b.interval ?? null, b.benefits, b.kind, b.fits || null, b.activeLimit ?? null, b.categoryExclusive,
    [...new Set(b.placements)], b.introsPerQuarter ?? null, b.speakingSeats ?? null, b.spotlightInterviews ?? null, [...new Set(b.deliverablesTemplate)]];
  app.post('/sponsors/tiers', { schema: { tags: ['sponsors'], body: tierBody } }, async (req, reply) => {
    req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      return (await t.query(`insert into sponsor_tiers(key, name, rank, price_cents, interval, benefits, kind, fits, active_limit, category_exclusive, placements, intros_per_quarter, speaking_seats,
        spotlight_interviews, deliverables_template) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`, tierArgs(b))).rows[0];
    });
    return reply.code(201).send(out);
  });
  // RR-190: the office edits a package. The key stays as it was, because agreements carry it.
  app.post('/sponsors/tiers/:id', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }), body: tierBody.omit({ key: true }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const old = (await t.query('select key from sponsor_tiers where id = $1', [req.params.id])).rows[0];
      if (!old) throw notFound('tier');
      const args = tierArgs({ ...b, key: old.key } as any);
      await t.query(`update sponsor_tiers set name = $1, rank = $2, price_cents = $3, interval = $4, benefits = $5, kind = $6, fits = $7, active_limit = $8, category_exclusive = $9, placements = $10,
        intros_per_quarter = $11, speaking_seats = $12, spotlight_interviews = $13, deliverables_template = $14 where id = $15`, [...args.slice(1), req.params.id] as any[]);
      await audit(t, { actor: a.userId, action: 'sponsor.tier_updated', targetType: 'sponsor_tier', targetId: req.params.id, detail: { name: b.name } });
      return { ok: true };
    });
  });
  // RR-190: network facts for the public sponsor page, from records only.
  app.get('/sponsors/facts', { schema: { tags: ['sponsors'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const f = (await t.query('select * from app.sponsor_network_facts()')).rows[0];
    return { memberBusinesses: f.member_businesses, industries: f.industries, networkEvents: f.network_events, spotlightFeatures: f.spotlight_features, reportedCents: Number(f.reported_cents) };
  }));
  // RR-190: a company asks the sponsorship office for a conversation. It need not be a member yet. This starts the sponsor pipeline (Inquiry).
  app.post('/sponsors/inquiries', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } }, schema: { tags: ['sponsors'], body: z.object({ company: z.string().trim().min(2).max(160),
    contactName: z.string().trim().min(2).max(120), email: z.string().trim().email().max(200), phone: z.string().trim().max(40).optional(), interest: z.string().trim().max(60).optional(),
    message: z.string().trim().max(2000).optional() }) } }, async (req, reply) => {
    const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      // No RETURNING: the person asking cannot read inquiries back, so the id is made here.
      const r = { id: randomUUID() };
      await t.query(`insert into sponsor_inquiries(id, company, contact_name, email, phone, interest, message) values ($1,$2,$3,$4,$5,$6,$7)`,
        [r.id, b.company, b.contactName, b.email, b.phone || null, b.interest || null, b.message || null]);
      return { id: r.id, stage: 'inquiry', assoc: (await t.query('select app.cur_assoc() a')).rows[0].a as string };
    });
    await app.db.system(async s => {
      const office = (await s.query(`select distinct a.user_id from admin_role_assignments a join admin_roles r on r.id = a.role_id where a.revoked_at is null
        and ('*' = any(r.permissions) or 'sponsors.manage' = any(r.permissions)) and (a.association_id is null or a.association_id = $1)`, [out.assoc])).rows;
      for (const o of office) await notify(s, { userId: o.user_id, event: 'sponsor.inquiry', title: `Sponsorship inquiry from ${b.company}`, link: '/portal/sponsors?view=office&tab=inquiries', dedupeKey: `spinq:${out.id}:${o.user_id}` });
    });
    return reply.code(201).send({ id: out.id, stage: out.stage });
  });
  app.get('/sponsors/inquiries', { schema: { tags: ['sponsors'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const r = (await t.query(`select i.*, (select display_name from users where id = i.manager_id) manager from sponsor_inquiries i order by (i.stage = 'closed'), i.created_at desc limit 200`)).rows;
      return { inquiries: r.map(x => ({ id: x.id, company: x.company, contactName: x.contact_name, email: x.email, phone: x.phone, interest: x.interest, message: x.message, stage: x.stage,
        closeReason: x.close_reason, managerId: x.manager_id, manager: x.manager, createdAt: x.created_at })) };
    });
  });
  app.post('/sponsors/inquiries/:id', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }), body: z.object({ stage: z.enum(['inquiry', 'conversation', 'proposal_sent', 'closed']),
    managerId: uuid.optional(), closeReason: z.string().trim().max(300).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      if (b.stage === 'closed' && !b.closeReason) throw bad('close_reason_required', 'Say why the inquiry is closed.');
      const r = await t.query(`update sponsor_inquiries set stage = $2, manager_id = coalesce($3, manager_id), close_reason = $4, updated_at = now() where id = $1`, [req.params.id, b.stage, b.managerId ?? null, b.stage === 'closed' ? b.closeReason : null]);
      if (!r.rowCount) throw notFound('inquiry');
      await audit(t, { actor: a.userId, action: 'sponsor.inquiry_moved', targetType: 'sponsor_inquiry', targetId: req.params.id, detail: { stage: b.stage } });
      return { ok: true, stage: b.stage };
    });
  });
  app.post('/sponsors/applications', { schema: { tags: ['sponsors'], body: z.object({ businessId: uuid, tierId: uuid, message: z.string().max(2000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b.businessId, ['owner', 'manager']);
      if ((await t.query(`select 1 from sponsor_applications where business_id = $1 and status in ('pending', 'agreement_sent', 'signed')`, [b.businessId])).rowCount) throw bad('application_pending');
      return (await t.query('insert into sponsor_applications(business_id, user_id, tier_id, message) values ($1,$2,$3,$4) returning id', [b.businessId, a.userId, b.tierId, b.message ?? null])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.get('/sponsors/applications', { schema: { tags: ['sponsors'], querystring: z.object({ businessId: uuid.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (req.query.businessId) await requireBizRole(t, req.query.businessId, ANY_ROLE); else await requirePerm(req, t, 'sponsors.manage');
      const r = (await t.query(`select a.*, b.display_name, st.name tier from sponsor_applications a join businesses b on b.id = a.business_id join sponsor_tiers st on st.id = a.tier_id
        where ($1::uuid is null or a.business_id = $1) order by a.created_at desc limit 200`, [req.query.businessId ?? null])).rows;
      return { applications: r.map(x => ({ id: x.id, business: x.display_name, tier: x.tier, message: x.message, status: x.status, startsOn: x.starts_on, endsOn: x.ends_on, decisionNote: x.decision_note, createdAt: x.created_at, agreementSentAt: x.agreement_sent_at, signedAt: x.signed_at, documentsReleasedAt: x.docs_released_at })) };
    });
  });
  // Decisions moved to /v1/sponsorship/applications/:id/decision, where approval needs a signed agreement (M-21).

  // ---------------------------------------------------------------- collaboration rooms
  const enc = (room: string, body: string) => app.crypto.encrypt(body, 'room:' + room);
  const dec = (room: string, blob: string) => { try { return app.crypto.decrypt(blob, 'room:' + room); } catch { return null; } };
  // RR-219 (C21-0042): local rooms carry a city. Members see local rooms for their own businesses' cities first (nearMe), and can filter by ?city.
  app.get('/rooms', { schema: { tags: ['rooms'], querystring: z.object({ city: z.string().trim().max(80).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const mine = (await t.query(`select distinct b.city from businesses b join business_members m on m.business_id = b.id and m.user_id = $1 and m.status = 'active' where b.city is not null and length(trim(b.city)) > 1 order by 1`, [a.userId])).rows.map(x => x.city as string);
      const r = (await t.query(`select r.*, i.name_en industry, app.room_member_count(r.id) members, app.room_member(r.id) joined, exists (select 1 from collab_room_members hm where hm.room_id = r.id and hm.user_id = $1 and hm.role = 'host') host,
          (r.kind = 'local' and lower(r.city) = any($2::text[])) near_me
        from collab_rooms r left join industries i on i.id = r.industry_id where r.status = 'active' and ($3::text is null or (r.kind = 'local' and lower(r.city) = lower($3)))
        order by joined desc, near_me desc, r.created_at desc limit 200`, [a.userId, mine.map(c => c.toLowerCase()), req.query.city || null])).rows;
      return { rooms: r.map(x => ({ id: x.id, name: x.name, kind: x.kind, industry: x.industry, city: x.city, nearMe: x.near_me, description: x.description, members: x.members, joined: x.joined, host: x.host, openToJoin: x.open_to_join })),
        myCities: mine, me: a.userId };
    });
  });
  app.post('/rooms', { schema: { tags: ['rooms'], body: z.object({ name: z.string().trim().min(3).max(120), kind: z.enum(['industry', 'project', 'local']), industryId: z.number().int().optional(),
    city: z.string().trim().min(2).max(80).optional(), description: z.string().max(2000).optional(), openToJoin: z.boolean().default(true), businessId: uuid.optional(), inviteBusinessId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.kind === 'local' && !b.city) throw bad('city_required', 'Name the city for a local room.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const r = (await t.query('insert into collab_rooms(name, kind, industry_id, city, description, open_to_join, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id',
        [b.name, b.kind, b.industryId ?? null, b.kind === 'local' ? b.city : null, b.description ?? null, b.openToJoin, a.userId])).rows[0];
      await t.query(`insert into collab_room_members(room_id, user_id, business_id, role) values ($1,$2,$3,'host')`, [r.id, a.userId, b.businessId ?? null]);
      if (b.inviteBusinessId) await inviteToRoom(t, r.id, b.inviteBusinessId, b.businessId ?? null, null);
      return r;
    });
    return reply.code(201).send(out);
  });
  // RR-87 (S25-0258) Invite to collaborate: a room host invites a member business; anyone on its team can accept and join.
  async function inviteToRoom(t: Tx, room: string, biz: string, fromBiz: string | null, note: string | null) {
    const id = (await t.query('select app.room_invite($1,$2,$3,$4) id', [room, biz, fromBiz, note])).rows[0].id as string | null;
    if (!id) throw notFound('room or business');
    const v = (await t.query(`select i.status, i.room_name, coalesce(fb.display_name, p.display_name) who from collab_room_invites i join public_people p on p.id = i.invited_by
      left join businesses fb on fb.id = i.from_business_id where i.id = $1`, [id])).rows[0];
    if (v.status === 'pending') for (const u of (await t.query('select * from app.biz_leads($1) as u', [biz])).rows.map(x => x.u as string))
      await notify(t, { userId: u, event: 'room.invite', title: `${v.who} invited you to collaborate in ${v.room_name}`, link: '/portal/rooms?tab=invites', dedupeKey: `rinv:${id}:${u}` });
    return { id, status: v.status as string };
  }
  app.post('/rooms/:id/invites', { schema: { tags: ['rooms'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid, fromBusinessId: uuid.optional(), note: z.string().trim().max(500).optional() }) } }, async (req, reply) => {
    req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await t.query(`select exists (select 1 from collab_room_members where room_id = $1 and user_id = app.uid() and role = 'host') x`, [req.params.id])).rows[0].x) throw forbidden('host_only', 'Only the person who opened the room can invite.');
      return inviteToRoom(t, req.params.id, req.body.businessId, req.body.fromBusinessId ?? null, req.body.note ?? null);
    });
    return reply.code(201).send(out);
  });
  app.get('/room-invites', { schema: { tags: ['rooms'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const rows = (await t.query(`select i.*, b.display_name biz, fb.display_name from_biz, p.display_name who from collab_room_invites i join businesses b on b.id = i.business_id
        join public_people p on p.id = i.invited_by left join businesses fb on fb.id = i.from_business_id
        where app.in_biz(i.business_id) or app.room_member(i.room_id) order by i.created_at desc limit 200`)).rows;
      const view = (x: any) => ({ id: x.id, roomId: x.room_id, roomName: x.room_name, business: { id: x.business_id, name: x.biz }, from: { name: x.who, business: x.from_biz }, note: x.note, status: x.status, createdAt: x.created_at });
      const mine = new Set((await t.query(`select business_id from business_members where user_id = app.uid() and status = 'active'`)).rows.map(r => r.business_id));
      return { received: rows.filter(x => mine.has(x.business_id)).map(view), sent: rows.filter(x => !mine.has(x.business_id)).map(view) };
    });
  });
  app.post('/room-invites/:id', { schema: { tags: ['rooms'], params: z.object({ id: uuid }), body: z.object({ accept: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const room = (await t.query('select app.room_invite_answer($1,$2) r', [req.params.id, req.body.accept])).rows[0].r;
      if (!room) throw notFound('invitation');
      return { ok: true, roomId: req.body.accept ? room : null };
    });
  });
  app.post('/rooms/:id/join', { schema: { tags: ['rooms'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid.optional(), leave: z.boolean().default(false) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (req.body.leave) { await t.query('delete from collab_room_members where room_id = $1 and user_id = $2', [req.params.id, a.userId]); return { ok: true }; }
      await requireActiveMember(t);
      const r = (await t.query('select * from collab_rooms where id = $1', [req.params.id])).rows[0];
      if (!r) throw notFound('room');
      if (!r.open_to_join) throw forbidden('invite_only', 'This room is by invitation.');
      await t.query('insert into collab_room_members(room_id, user_id, business_id) values ($1,$2,$3) on conflict do nothing', [r.id, a.userId, req.body.businessId ?? null]);
      return { ok: true };
    });
  });
  app.get('/rooms/:id', { schema: { tags: ['rooms'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select * from collab_rooms where id = $1', [req.params.id])).rows[0];
      if (!r) throw notFound('room');
      if (!(await t.query('select app.room_member($1) x', [r.id])).rows[0].x) throw forbidden('join_first', 'Join the room to read it.');
      const m = (await t.query(`select m.role, p.display_name, b.display_name biz, b.slug from collab_room_members m join public_people p on p.id = m.user_id left join businesses b on b.id = m.business_id where m.room_id = $1 order by m.joined_at`, [r.id])).rows;
      const posts = (await t.query(`select x.*, p.display_name from collab_room_posts x join public_people p on p.id = x.user_id where x.room_id = $1 order by x.created_at desc limit 200`, [r.id])).rows;
      return { room: { id: r.id, name: r.name, kind: r.kind, description: r.description }, members: m.map(x => ({ name: x.display_name, business: x.biz, slug: x.slug, role: x.role })),
        posts: posts.reverse().map(x => ({ id: x.id, author: x.display_name, body: dec(r.id, x.body_enc), createdAt: x.created_at })) };
    });
  });
  app.post('/rooms/:id/posts', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['rooms'], params: z.object({ id: uuid }), body: z.object({ body: z.string().trim().min(1).max(4000) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.room_member($1) x', [req.params.id])).rows[0].x) throw forbidden('join_first');
      return (await t.query('insert into collab_room_posts(room_id, user_id, body_enc) values ($1,$2,$3) returning id', [req.params.id, a.userId, enc(req.params.id, req.body.body)])).rows[0];
    });
    return reply.code(201).send(out);
  });

  // ---------------------------------------------------------------- monthly pairings
  // Pairs active member businesses that were not paired with each other in the previous six months. Each pair gets a private room.
  app.post('/pairings/generate', { schema: { tags: ['rooms'], body: z.object({ month }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      if ((await t.query('select 1 from pairings where month = $1', [req.body.month])).rowCount) throw bad('month_done', 'Pairings for that month already exist.');
      const biz = (await t.query(`select b.id, b.display_name from businesses b where app.biz_listed(b.id) order by md5(b.id::text || $1)`, [req.body.month])).rows as { id: string; display_name: string }[];
      const recent = new Set((await t.query(`select business_a || ':' || business_b k from pairings where month >= ($1::date - interval '6 months')`, [req.body.month])).rows.map(r => r.k));
      const used = new Set<string>(); const pairs: [typeof biz[0], typeof biz[0]][] = [];
      for (const x of biz) {
        if (used.has(x.id)) continue;
        const y = biz.find(z => z.id !== x.id && !used.has(z.id) && !recent.has([x.id, z.id].sort().join(':')));
        if (!y) continue;
        used.add(x.id); used.add(y.id); pairs.push(x.id < y.id ? [x, y] : [y, x]);
      }
      for (const [x, y] of pairs) {
        const room = (await t.query(`insert into collab_rooms(name, kind, description, open_to_join, created_by) values ($1,'pairing',$2,false,$3) returning id`,
          [`${x.display_name} and ${y.display_name}`, `Monthly pairing for ${req.body.month.slice(0, 7)}`, a.userId])).rows[0];
        await t.query('insert into pairings(month, business_a, business_b, room_id) values ($1,$2,$3,$4)', [req.body.month, x.id, y.id, room.id]);
        for (const b of [x.id, y.id]) for (const u of await leadsOf(t, b)) {
          await t.query('insert into collab_room_members(room_id, user_id, business_id) values ($1,$2,$3) on conflict do nothing', [room.id, u, b]);
          await notify(t, { userId: u, event: 'pairing.new', title: 'Your monthly pairing is ready', body: `${x.display_name} and ${y.display_name}`, link: `/portal/rooms?id=${room.id}`, dedupeKey: `pair:${req.body.month}:${u}` });
        }
      }
      return { pairs: pairs.length, unpaired: biz.length - pairs.length * 2 };
    });
  });
  app.get('/pairings', { schema: { tags: ['rooms'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const r = (await t.query(`select p.*, a.display_name an, a.slug asl, b.display_name bn, b.slug bsl from pairings p join businesses a on a.id = p.business_a join businesses b on b.id = p.business_b
        where p.business_a = $1 or p.business_b = $1 order by p.month desc limit 24`, [req.query.businessId])).rows;
      return { pairings: r.map(x => { const other = x.business_a === req.query.businessId ? { name: x.bn, slug: x.bsl } : { name: x.an, slug: x.asl }; return { id: x.id, month: x.month, partner: other, roomId: x.room_id }; }) };
    });
  });
};

/** Publishes approved spotlights whose time has come, archives the spotlights they replace (content and analytics kept), and expires spotlights past their end. */
export async function spotlightSync(t: Tx) {
  const due = (await t.query(`update spotlight_features set status = 'published', published_at = now(), updated_at = now() where status = 'scheduled' and publish_at <= now() returning id, association_id, business_id, month, headline`)).rows;
  for (const f of due) {
    await t.query(`update spotlight_features set status = 'archived', archived_at = now(), updated_at = now() where association_id = $1 and id <> $2 and status in ('published','expired') and month < $3`, [f.association_id, f.id, f.month]);
    for (const u of (await t.query('select * from app.biz_leads($1) as u', [f.business_id])).rows)
      await notify(t, { userId: u.u, event: 'spotlight.published', title: 'Your business is Spotlight of the Month', body: f.headline, link: '/spotlight', dedupeKey: `spotlight-pub:${f.id}` });
  }
  const exp = await t.query(`update spotlight_features set status = 'expired', expired_at = now(), updated_at = now() where status = 'published' and expires_at is not null and expires_at <= now()`);
  return { published: due.length, expired: exp.rowCount ?? 0 };
}
