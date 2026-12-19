import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { requireActiveMember, requireBizRole } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';
import { meetingWhiteboardRoutes } from './meeting-whiteboard.js';
import { ensurePipeline } from './crm.js';

// Network ecosystem extras: contact page, saved items, introductions and matches, storefront inquiries, whiteboards, government bids,
// industry report, publishing calendar, white label branding, chapters, partner associations and event invite reminders.
const uuid = z.string().uuid();
const https = z.string().regex(/^https:\/\//).max(500);
const iso = z.string().datetime({ offset: true });
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant'];
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

async function leadsOf(t: Tx, b: string) { return (await t.query('select * from app.biz_leads($1) as u', [b])).rows.map(r => r.u as string); }
async function bizName(t: Tx, b: string) { return (await t.query('select display_name from businesses where id = $1', [b])).rows[0]?.display_name as string | undefined; }
async function perm(t: Tx, p: string) { return !!(await t.query('select app.has_perm($1) ok', [p])).rows[0]?.ok; }
async function inBiz(t: Tx, b: string | null) { return !!b && !!(await t.query('select app.in_biz($1) x', [b])).rows[0]?.x; }

// WCAG relative luminance and contrast ratio.
function lum(h: string) {
  const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export function contrast(a: string, b: string) { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05); }
export const PRESETS = {
  ecosystem: { brandName: 'THE NET', tagline: 'The Dallas Fort Worth business network ecosystem', colors: { dark: '#04140f', accent: '#c9a96e', light: '#f6f1e7', ink: '#15201b' }, headingFont: 'Cormorant Garamond', bodyFont: 'Inter' },
  spotlight: { brandName: 'THE NET', tagline: 'Spotlight Network', colors: { dark: '#0f2a47', accent: '#b08d3c', light: '#f7f5f0', ink: '#1a2433' }, headingFont: 'Inter', bodyFont: 'Inter' },
} as const;
export function brandProblems(c: { dark: string; accent: string; light: string; ink: string }) {
  const p: string[] = [];
  if (contrast(c.ink, c.light) < 4.5) p.push('Body text on the light background needs a contrast of at least 4.5 to 1.');
  if (contrast(c.light, c.dark) < 4.5) p.push('Light text on the dark background needs a contrast of at least 4.5 to 1.');
  if (contrast(c.dark, c.accent) < 4.5) p.push('Button text on the accent color needs a contrast of at least 4.5 to 1.');
  return p;
}
export const BID_CHECKLIST = ['Registration current where the agency requires it (for example SAM.gov for federal work)', 'Solicitation and all amendments read',
  'Questions sent before the question deadline', 'Pricing prepared and reviewed', 'Past performance and references ready', 'Required forms and certifications completed',
  'Submission sent and confirmation saved'];

export const ecosystemRoutes: FastifyPluginAsyncZod = async (app) => {
  await app.register(meetingWhiteboardRoutes);
  // ---------------------------------------------------------------- contact page (public, nothing is emailed)
  app.post('/contact', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } }, schema: { tags: ['ecosystem'], body: z.object({
    name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(254), phone: z.string().trim().max(40).optional(), businessName: z.string().trim().max(160).optional(),
    topic: z.enum(['membership', 'events', 'sponsorship', 'spotlight', 'media', 'support', 'other']), message: z.string().trim().min(10).max(4000), consentReply: z.literal(true),
    website: z.string().max(0).optional() }) } }, async (req, reply) => {
    if (!req.association) throw bad('association_unknown');
    const b = req.body; const id = randomUUID();
    await app.db.tx(req.ctx(), t => t.query(`insert into contact_messages(id, name, email, phone, business_name, topic, message, consent_reply) values ($1,$2,$3,$4,$5,$6,$7,true)`,
      [id, b.name, b.email, b.phone ?? null, b.businessName ?? null, b.topic, b.message]));
    return reply.code(201).send({ id, received: true });
  });
  app.get('/contact', { schema: { tags: ['ecosystem'], querystring: z.object({ status: z.enum(['new', 'handled', 'spam']).default('new') }) } }, async (req) => {
    const a = req.requireUser(); if (!a.mfa) throw forbidden('mfa_required');
    return app.db.tx(req.ctx(), async t => {
      if (!(await perm(t, 'support.manage')) && !(await perm(t, 'members.approve'))) throw forbidden();
      const r = await t.query('select * from contact_messages where status = $1 order by created_at desc limit 200', [req.query.status]);
      return { messages: r.rows.map(m => ({ id: m.id, name: m.name, email: m.email, phone: m.phone, businessName: m.business_name, topic: m.topic, message: m.message, status: m.status, staffNote: m.staff_note, createdAt: m.created_at, handledAt: m.handled_at })) };
    });
  });
  app.post('/contact/:id', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['new', 'handled', 'spam']), staffNote: z.string().max(2000).optional() }) } }, async (req) => {
    const a = req.requireUser(); if (!a.mfa) throw forbidden('mfa_required');
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`update contact_messages set status = $2, staff_note = coalesce($3, staff_note), handled_by = case when $2 = 'new' then null else $4::uuid end, handled_at = case when $2 = 'new' then null else now() end where id = $1`,
        [req.params.id, req.body.status, req.body.staffNote ?? null, a.userId]);
      if (!r.rowCount) throw notFound('message');
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- saved items
  const SAVED_KINDS = ['business', 'event', 'job', 'resource', 'exchange', 'discussion', 'course'] as const;
  app.post('/saved', { schema: { tags: ['ecosystem'], body: z.object({ kind: z.enum(SAVED_KINDS), refId: uuid, note: z.string().max(300).optional(), saved: z.boolean().default(true) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      if (!b.saved) { await t.query('delete from saved_items where user_id = $1 and kind = $2 and ref_id = $3', [a.userId, b.kind, b.refId]); return { saved: false }; }
      await requireActiveMember(t);
      await t.query('insert into saved_items(user_id, kind, ref_id, note) values ($1,$2,$3,$4) on conflict (user_id, kind, ref_id) do update set note = coalesce(excluded.note, saved_items.note)', [a.userId, b.kind, b.refId, b.note ?? null]);
      return { saved: true };
    });
  });
  app.get('/saved', { schema: { tags: ['ecosystem'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      // Names come through each table's own policies, so an item the member can no longer see drops out.
      const items = (await t.query(`select s.kind, s.ref_id, s.note, s.saved_at,
          coalesce(b.display_name, e.title, j.title, r.title, x.title, d.title, c.title) as title,
          case s.kind when 'business' then '/m/' || b.slug when 'event' then '/portal/events?id=' || e.id::text when 'job' then '/portal/network?tab=jobs'
            when 'resource' then '/portal/network?tab=resources' when 'exchange' then '/portal/network?tab=' || x.kind || '&id=' || x.id::text when 'discussion' then '/portal/network?tab=discussions&id=' || d.id::text
            when 'course' then '/portal/classroom' end as href,
          e.starts_at
        from saved_items s
        left join businesses b on s.kind = 'business' and b.id = s.ref_id
        left join events e on s.kind = 'event' and e.id = s.ref_id
        left join jobs j on s.kind = 'job' and j.id = s.ref_id
        left join resources r on s.kind = 'resource' and r.id = s.ref_id
        left join exchange_posts x on s.kind = 'exchange' and x.id = s.ref_id
        left join discussions d on s.kind = 'discussion' and d.id = s.ref_id
        left join courses c on s.kind = 'course' and c.id = s.ref_id
        where s.user_id = $1 order by s.saved_at desc`, [a.userId])).rows.filter(r => r.title);
      const listings = (await t.query(`select l.id, l.name, l.kind, b.display_name biz, b.slug, s.saved_at from saved_listings s join listings l on l.id = s.listing_id join businesses b on b.id = l.business_id
        where s.user_id = $1 order by s.saved_at desc limit 200`, [a.userId])).rows;
      const posts = (await t.query(`select p.id, p.body, p.kind, p.published_at, coalesce(b.display_name, pp.display_name) by_name, s.saved_at from saved_posts s join posts p on p.id = s.post_id
        left join businesses b on b.id = p.business_id left join public_people pp on pp.id = p.author_user_id where s.user_id = $1 and p.status = 'published' order by s.saved_at desc limit 200`, [a.userId])).rows;
      return {
        items: items.map(r => ({ kind: r.kind, refId: r.ref_id, title: r.title, href: r.href, note: r.note, savedAt: r.saved_at, startsAt: r.starts_at })),
        listings: listings.map(l => ({ id: l.id, name: l.name, kind: l.kind, business: l.biz, slug: l.slug, savedAt: l.saved_at })),
        posts: posts.map(p => ({ id: p.id, body: p.body, kind: p.kind, by: p.by_name, publishedAt: p.published_at, savedAt: p.saved_at })),
      };
    });
  });

  // ---------------------------------------------------------------- introductions and matches
  app.post('/intros', { schema: { tags: ['ecosystem'], body: z.object({ businessId: uuid, targetBusinessId: uuid, connectorBusinessId: uuid.optional(), reason: z.string().trim().min(10).max(1500) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.businessId === b.targetBusinessId) throw bad('same_business', 'Choose another business to be introduced to.');
    if (b.connectorBusinessId && [b.businessId, b.targetBusinessId].includes(b.connectorBusinessId)) throw bad('connector_is_party', 'The member making the introduction must be a third business.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ANY_ROLE);
      const open = (await t.query(`select 1 from intro_requests where business_id = $1 and target_business_id = $2 and status in ('requested','introduced')`, [b.businessId, b.targetBusinessId])).rowCount;
      if (open) throw bad('intro_open', 'You already have an open introduction request for this business.');
      const id = randomUUID();
      await t.query('insert into intro_requests(id, business_id, requester_user_id, target_business_id, connector_business_id, reason) values ($1,$2,$3,$4,$5,$6)',
        [id, b.businessId, a.userId, b.targetBusinessId, b.connectorBusinessId ?? null, b.reason]);
      const me = await bizName(t, b.businessId), target = await bizName(t, b.targetBusinessId);
      // S25 07: an authorized introduction request opens a CRM opportunity for the requesting business, owned by the requester.
      const role = (await t.query('select app.biz_role($1) r', [b.businessId])).rows[0].r as string | null;
      let crmOpportunityId: string | null = null;
      if (role && ['owner', 'manager', 'sales_rep'].includes(role)) {
        const pipe = ['owner', 'manager'].includes(role) ? await ensurePipeline(t, b.businessId, 'prospecting')
          : (await t.query(`select * from crm_pipelines where business_id = $1 and kind = 'prospecting' and archived_at is null order by created_at limit 1`, [b.businessId])).rows[0];
        if (pipe) crmOpportunityId = (await t.query(`insert into crm_opportunities(business_id, pipeline_id, stage_key, name, owner_user_id, created_by, source)
          values ($1,$2,$3,$4,$5,$5,'introduction') returning id`, [b.businessId, pipe.id, (pipe.stages as { key: string }[])[0]!.key, `Introduction to ${target}`.slice(0, 200), a.userId])).rows[0].id;
      }
      if (b.connectorBusinessId) for (const u of await leadsOf(t, b.connectorBusinessId))
        await notify(t, { userId: u, event: 'intro.request', title: `${me} asked you to introduce them to ${target}`, link: '/portal/introductions', dedupeKey: 'intro:' + id + ':' + u });
      return { id, crmOpportunityId };
    });
    return reply.code(201).send(out);
  });
  const IR = `select i.*, rb.display_name req_name, rb.slug req_slug, tb.display_name tgt_name, tb.slug tgt_slug, cb.display_name con_name
    from intro_requests i join businesses rb on rb.id = i.business_id join businesses tb on tb.id = i.target_business_id left join businesses cb on cb.id = i.connector_business_id`;
  const irView = (r: any) => ({ id: r.id, status: r.status, reason: r.reason, connectorNote: r.connector_note, targetNote: r.target_note, createdAt: r.created_at, updatedAt: r.updated_at,
    requester: { businessId: r.business_id, name: r.req_name, slug: r.req_slug }, target: { businessId: r.target_business_id, name: r.tgt_name, slug: r.tgt_slug },
    connector: r.connector_business_id ? { businessId: r.connector_business_id, name: r.con_name } : null });
  app.get('/intros', { schema: { tags: ['ecosystem'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    const a = req.requireUser(); const b = req.query.businessId;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b, ANY_ROLE);
      const rows = (await t.query(`${IR} where i.business_id = $1 or i.target_business_id = $1 or i.connector_business_id = $1 order by i.created_at desc limit 300`, [b])).rows;
      const staff = a.mfa && (await perm(t, 'members.read'))
        ? (await t.query(`${IR} where i.connector_business_id is null and i.status = 'requested' order by i.created_at limit 100`)).rows.map(irView) : null;
      return {
        sent: rows.filter(r => r.business_id === b).map(irView),
        toIntroduce: rows.filter(r => r.connector_business_id === b).map(irView),
        received: rows.filter(r => r.target_business_id === b && r.status !== 'requested').map(irView),
        staffQueue: staff,
      };
    });
  });
  app.post('/intros/:id', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['introduce', 'decline', 'accept', 'pass', 'withdraw']), note: z.string().max(1500).optional() }) } }, async (req) => {
    const a = req.requireUser(); const { action, note } = req.body;
    return app.db.tx(req.ctx(), async t => {
      const i = (await t.query('select * from intro_requests where id = $1 for update', [req.params.id])).rows[0];
      if (!i) throw notFound('introduction');
      const asConnector = i.connector_business_id ? await inBiz(t, i.connector_business_id) : a.mfa && (await perm(t, 'members.read'));
      const asTarget = await inBiz(t, i.target_business_id), asRequester = await inBiz(t, i.business_id);
      const [req_, tgt] = [await bizName(t, i.business_id), await bizName(t, i.target_business_id)];
      if (action === 'introduce' || action === 'decline') {
        if (!asConnector) throw forbidden();
        if (i.status !== 'requested') throw bad('intro_not_open');
        await t.query('update intro_requests set status = $2, connector_note = $3, decided_by = $4 where id = $1', [i.id, action === 'introduce' ? 'introduced' : 'declined', note ?? null, a.userId]);
        if (action === 'introduce') {
          for (const u of await leadsOf(t, i.target_business_id)) await notify(t, { userId: u, event: 'intro.made', title: `You have been introduced to ${req_}`, body: note ?? undefined, link: '/portal/introductions', dedupeKey: 'intro-made:' + i.id + ':' + u });
          await notify(t, { userId: i.requester_user_id, event: 'intro.made', title: `Your introduction to ${tgt} was made`, link: '/portal/introductions', dedupeKey: 'intro-sent:' + i.id });
        } else await notify(t, { userId: i.requester_user_id, event: 'intro.made', title: `Your introduction to ${tgt} could not be made`, body: note ?? undefined, link: '/portal/introductions', dedupeKey: 'intro-decl:' + i.id });
        return { ok: true };
      }
      if (action === 'accept' || action === 'pass') {
        if (!asTarget) throw forbidden();
        if (i.status !== 'introduced') throw bad('intro_not_introduced');
        await t.query('update intro_requests set status = $2, target_note = $3 where id = $1', [i.id, action === 'accept' ? 'accepted' : 'passed', note ?? null]);
        await notify(t, { userId: i.requester_user_id, event: 'intro.made', title: action === 'accept' ? `${tgt} would like to connect. Send them a message.` : `${tgt} passed on the introduction for now`,
          link: action === 'accept' ? `/portal/messages?biz=${i.target_business_id}` : '/portal/introductions', dedupeKey: 'intro-ans:' + i.id });
        return { ok: true };
      }
      if (!asRequester) throw forbidden();
      if (!['requested', 'introduced'].includes(i.status)) throw bad('intro_closed');
      await t.query(`update intro_requests set status = 'withdrawn' where id = $1`, [i.id]);
      return { ok: true };
    });
  });
  // Suggestions are drawn from the member directory only: businesses in the same industry, and businesses in the same city in other industries.
  app.get('/matches', { schema: { tags: ['ecosystem'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const me = (await t.query('select city, primary_industry_id from businesses where id = $1', [req.query.businessId])).rows[0];
      const rows = (await t.query(`select b.id, b.display_name, b.slug, b.city, i.name_en industry, (b.primary_industry_id = $2) same_industry, (lower(b.city) = lower($3)) same_city
        from businesses b left join industries i on i.id = b.primary_industry_id
        where b.id <> $1 and app.biz_listed(b.id) and (b.primary_industry_id = $2 or lower(b.city) = lower($3))
        and not exists (select 1 from intro_requests r where r.business_id = $1 and r.target_business_id = b.id and r.status in ('requested','introduced','accepted'))
        order by (b.primary_industry_id = $2 and lower(b.city) = lower($3)) desc, b.display_name limit 40`, [req.query.businessId, me?.primary_industry_id ?? null, me?.city ?? ''])).rows;
      return { matches: rows.map(r => ({ businessId: r.id, name: r.display_name, slug: r.slug, city: r.city, industry: r.industry,
        why: r.same_industry && r.same_city ? 'Same industry and same city' : r.same_industry ? 'Same industry, possible collaborator' : 'Same city, possible referral partner' })) };
    });
  });

  // ---------------------------------------------------------------- storefront inquiries and bookings
  app.post('/listings/:id/inquiries', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { tags: ['ecosystem'], params: z.object({ id: uuid }), body: z.object({
    kind: z.enum(['inquiry', 'booking']), message: z.string().trim().min(5).max(2000), preferredAt: iso.optional(), quantity: z.number().int().min(1).max(10000).optional(),
    fromBusinessId: uuid.optional(), consent: z.literal(true) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const l = (await t.query(`select id, business_id, name, kind, status from listings where id = $1`, [req.params.id])).rows[0];
      if (!l || l.status !== 'published') throw notFound('listing');
      if (await inBiz(t, l.business_id)) throw bad('own_listing', 'You cannot send an inquiry to your own business.');
      if (b.fromBusinessId) await requireBizRole(t, b.fromBusinessId, ANY_ROLE);
      if (b.kind === 'booking') {
        if (!['service', 'consultation'].includes(l.kind)) throw bad('booking_services_only', 'Bookings are for services and consultations. Send an inquiry instead.');
        if (!b.preferredAt || new Date(b.preferredAt).getTime() <= Date.now()) throw bad('booking_time_future', 'Choose a booking time in the future.');
      }
      // RR-67: the same request from the same member for the same listing on the same Central day is recorded once (a retry or a double tap).
      const digest = createHash('sha256').update(JSON.stringify([b.kind, b.message, b.preferredAt ?? null, b.quantity ?? null, b.fromBusinessId ?? null])).digest('hex');
      const day = (await t.query(`select (now() at time zone 'America/Chicago')::date::text d`)).rows[0].d;
      const prior = (await t.query(`select id from listing_inquiries where listing_id = $1 and from_user_id = $2 and request_day = $3 and request_digest = $4`, [l.id, a.userId, day, digest])).rows[0];
      if (prior) return { id: prior.id as string, repeated: true };
      const id = randomUUID();
      await t.query(`insert into listing_inquiries(id, listing_id, business_id, from_user_id, from_business_id, kind, message, preferred_at, quantity, consent_given, request_digest, request_day) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10,$11)`,
        [id, l.id, l.business_id, a.userId, b.fromBusinessId ?? null, b.kind, b.message, b.preferredAt ?? null, b.quantity ?? null, digest, day]);
      for (const u of await leadsOf(t, l.business_id))
        await notify(t, { userId: u, event: 'listing.inquiry', title: `New ${b.kind === 'booking' ? 'booking request' : 'inquiry'} for ${l.name}`, link: '/portal/inquiries', dedupeKey: 'inq:' + id + ':' + u });
      return { id, repeated: false };
    });
    return reply.code(out.repeated ? 200 : 201).send(out);
  });
  // RR-65 (V8 0042): a visitor who is not signed in asks about a public product or service. The business gets an unverified CRM contact,
  // a note and a reply task; nothing about the guest's identity or membership is assumed, and the guest gives no marketing consent.
  app.post('/listings/:id/guest-inquiries', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } }, schema: { tags: ['ecosystem'], params: z.object({ id: uuid }), body: z.object({
    name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(254), message: z.string().trim().min(5).max(2000), consent: z.literal(true) }) } }, async (req, reply) => {
    const b = req.body;
    await app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select app.capture_guest_showcase_inquiry($1,$2,$3,$4,$5) r', [req.params.id, b.name, b.email, b.message, b.consent])).rows[0].r;
      if (!r) throw notFound('public listing');
      if (r.created) for (const u of await leadsOf(t, r.businessId))
        await notify(t, { userId: u, event: 'listing.guest_inquiry', title: `New public inquiry for ${r.listingName}`, body: 'From a visitor who is not signed in. Reply from your CRM.', link: '/portal/inquiries', dedupeKey: `ginq:${req.params.id}:${b.email.toLowerCase()}:${u}:${new Date().toISOString().slice(0, 10)}` });
    });
    return reply.code(202).send({ ok: true, message: 'Your request was sent to the business. They may contact you about this request only.' });
  });
  app.get('/guest-inquiries', { schema: { tags: ['ecosystem'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ['owner', 'manager', 'sales_rep']);
      const rows = (await t.query(`select g.id, g.guest_name, g.guest_email, g.message, g.created_at, g.crm_contact_id, l.id listing_id, l.name listing_name
        from showcase_guest_inquiries g join listings l on l.id = g.listing_id where g.business_id = $1 order by g.created_at desc limit 200`, [req.query.businessId])).rows;
      return { inquiries: rows.map(r => ({ id: r.id, name: r.guest_name, email: r.guest_email, message: r.message, createdAt: r.created_at, crmContactId: r.crm_contact_id,
        listing: { id: r.listing_id, name: r.listing_name }, verified: false })) };
    });
  });
  const INQ = `select q.*, l.name listing_name, l.kind listing_kind, sb.display_name seller, fb.display_name from_biz, pp.display_name from_name
    from listing_inquiries q join listings l on l.id = q.listing_id join businesses sb on sb.id = q.business_id left join businesses fb on fb.id = q.from_business_id left join public_people pp on pp.id = q.from_user_id`;
  const inqView = (q: any) => ({ id: q.id, kind: q.kind, status: q.status, message: q.message, preferredAt: q.preferred_at, quantity: q.quantity, sellerReply: q.seller_reply, createdAt: q.created_at,
    listing: { id: q.listing_id, name: q.listing_name, kind: q.listing_kind }, seller: { businessId: q.business_id, name: q.seller }, from: { userId: q.from_user_id, name: q.from_name, businessId: q.from_business_id, business: q.from_biz } });
  app.get('/inquiries', { schema: { tags: ['ecosystem'], querystring: z.object({ businessId: uuid.optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const sent = (await t.query(`${INQ} where q.from_user_id = $1 order by q.created_at desc limit 200`, [a.userId])).rows.map(inqView);
      let received: any[] | null = null;
      if (req.query.businessId) { await requireBizRole(t, req.query.businessId, ANY_ROLE); received = (await t.query(`${INQ} where q.business_id = $1 order by q.created_at desc limit 300`, [req.query.businessId])).rows.map(inqView); }
      return { sent, received };
    });
  });
  app.post('/inquiries/:id', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['reply', 'book', 'decline', 'close', 'withdraw']), reply: z.string().trim().max(2000).optional() }) } }, async (req) => {
    const a = req.requireUser(); const { action, reply } = req.body;
    return app.db.tx(req.ctx(), async t => {
      const q = (await t.query(`${INQ} where q.id = $1`, [req.params.id])).rows[0];
      if (!q) throw notFound('inquiry');
      if (action === 'withdraw') {
        if (q.from_user_id !== a.userId) throw forbidden();
        if (['closed', 'declined', 'withdrawn'].includes(q.status)) throw bad('inquiry_closed');
        await t.query(`update listing_inquiries set status = 'withdrawn' where id = $1`, [q.id]); return { ok: true };
      }
      if (!(await inBiz(t, q.business_id))) throw forbidden();
      if (['withdrawn', 'closed'].includes(q.status)) throw bad('inquiry_closed');
      if (action === 'reply' && !reply) throw bad('reply_required', 'Write a reply first.');
      if (action === 'book' && q.kind !== 'booking') throw bad('not_booking');
      const status = { reply: 'replied', book: 'booked', decline: 'declined', close: 'closed' }[action];
      await t.query('update listing_inquiries set status = $2, seller_reply = coalesce($3, seller_reply) where id = $1', [q.id, status, reply ?? null]);
      if (action !== 'close') await notify(t, { userId: q.from_user_id, event: 'listing.inquiry_reply', title: `${q.seller} ${action === 'book' ? 'confirmed your booking' : action === 'decline' ? 'declined your request' : 'replied'} about ${q.listing_name}`,
        body: reply ?? undefined, link: '/portal/inquiries', dedupeKey: `inq-r:${q.id}:${action}:${Date.now()}` });
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- whiteboards
  const LANES = ['offers', 'needs', 'ideas', 'doing', 'done', 'questions', 'decisions'] as const;
  const COLORS = ['ivory', 'gold', 'emerald', 'rose', 'slate'] as const;
  app.get('/whiteboards', { schema: { tags: ['ecosystem'], querystring: z.object({ businessId: uuid.optional(), roomId: uuid.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`select w.*, (select count(*)::int from whiteboard_notes n where n.board_id = w.id) notes, cr.name room_name from whiteboards w left join collab_rooms cr on cr.id = w.room_id
        where not w.archived and ($1::uuid is null or w.business_id = $1) and ($2::uuid is null or w.room_id = $2) order by w.updated_at desc limit 100`, [req.query.businessId ?? null, req.query.roomId ?? null]);
      return { boards: r.rows.map(w => ({ id: w.id, title: w.title, businessId: w.business_id, roomId: w.room_id, roomName: w.room_name, eventId:w.event_id, notes: w.notes, updatedAt: w.updated_at })) };
    });
  });
  app.post('/whiteboards', { schema: { tags: ['ecosystem'], body: z.object({ title: z.string().trim().min(1).max(120), businessId: uuid.optional(), roomId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.businessId === !b.roomId) throw bad('board_owner', 'A board belongs to your business or to one collaboration room.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (b.businessId) await requireBizRole(t, b.businessId, ANY_ROLE);
      else if (!(await t.query('select app.room_member($1) x', [b.roomId])).rows[0].x) throw forbidden('room_members_only');
      const id = randomUUID();
      await t.query('insert into whiteboards(id, business_id, room_id, title, created_by) values ($1,$2,$3,$4,$5)', [id, b.businessId ?? null, b.roomId ?? null, b.title, a.userId]);
      return { id };
    });
    return reply.code(201).send(out);
  });
  app.get('/whiteboards/:id', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const w = (await t.query('select * from whiteboards where id = $1', [req.params.id])).rows[0];
      if (!w) throw notFound('whiteboard');
      const n = await t.query(`select n.*, pp.display_name author, ct.id task_id, ct.status task_status, ct.due_at task_due, lead.display_name lead_name from whiteboard_notes n left join public_people pp on pp.id = n.author_user_id left join crm_tasks ct on ct.id=n.followup_task_id and ct.business_id=$2 left join public_people lead on lead.id=ct.assigned_to where n.board_id = $1 order by n.lane, n.sort, n.created_at`, [w.id,w.business_id]);
      const canConvert=!!(w.business_id&&(await t.query("select app.launch_member($1) ok",[w.business_id])).rows[0]?.ok);
      return { board: { id: w.id, title: w.title, businessId: w.business_id, roomId: w.room_id,eventId:w.event_id, archived: w.archived, createdBy: w.created_by,canArchive:w.created_by===a.userId,canConvert },
        lanes: LANES, notes: n.rows.map(x => ({ id: x.id, lane: x.lane, body: x.body, color: x.color, linkUrl: x.link_url, author: x.author, mine: x.author_user_id === a.userId, updatedAt: x.updated_at,converted:!!x.followup_task_id,followup:x.task_id?{id:x.task_id,status:x.task_status,dueAt:x.task_due,lead:x.lead_name}:null })) };
    });
  });
  app.post('/whiteboards/:id/notes', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }), body: z.object({ lane: z.enum(LANES).default('ideas'), body: z.string().trim().min(1).max(1000),
    color: z.enum(COLORS).default('ivory'), linkUrl: https.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const w = (await t.query('select id, archived from whiteboards where id = $1 and association_id=app.cur_assoc() for update', [req.params.id])).rows[0];
      if (!w) throw notFound('whiteboard'); if (w.archived) throw bad('board_archived');
      const id = randomUUID();
      await t.query(`insert into whiteboard_notes(id, board_id, author_user_id, lane, body, color, link_url, sort) values ($1,$2,$3,$4,$5,$6,$7,
        coalesce((select max(sort) + 1 from whiteboard_notes where board_id = $2 and lane = $4), 0))`, [id, w.id, a.userId, b.lane, b.body, b.color, b.linkUrl ?? null]);
      await t.query('update whiteboards set updated_at = now() where id = $1', [w.id]);
      return { id };
    });
    return reply.code(201).send(out);
  });
  app.post('/whiteboards/notes/:nid', { schema: { tags: ['ecosystem'], params: z.object({ nid: uuid }), body: z.object({ lane: z.enum(LANES).optional(), body: z.string().trim().min(1).max(1000).optional(),
    color: z.enum(COLORS).optional(), remove: z.boolean().optional() }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const w=(await t.query('select w.id,w.archived from whiteboards w join whiteboard_notes n on n.board_id=w.id where n.id=$1 and w.association_id=app.cur_assoc() for update of w',[req.params.nid])).rows[0];
      if(!w)throw notFound('note');if(w.archived)throw bad('board_archived');
      const note=(await t.query('select followup_task_id from whiteboard_notes where id=$1 and board_id=$2 for update',[req.params.nid,w.id])).rows[0];
      if(!note)throw notFound('note');if(note.followup_task_id)throw bad('followup_linked','The linked CRM task controls this completed source note.');
      if (b.remove) { const r = await t.query('delete from whiteboard_notes where id = $1', [req.params.nid]); if (!r.rowCount) throw forbidden('note_author_only', 'Only the author or the board creator can remove a note.'); return { ok: true }; }
      const r = await t.query('update whiteboard_notes set lane = coalesce($2, lane), body = coalesce($3, body), color = coalesce($4, color) where id = $1 returning board_id', [req.params.nid, b.lane ?? null, b.body ?? null, b.color ?? null]);
      if (!r.rowCount) throw notFound('note');
      await t.query('update whiteboards set updated_at = now() where id = $1', [r.rows[0].board_id]);
      return { ok: true };
    });
  });
  app.post('/whiteboards/:id/archive', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query('update whiteboards set archived = true where id = $1 and created_by = $2', [req.params.id, a.userId]);
      if (!r.rowCount) throw forbidden('board_creator_only');
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- government bids
  const bidBody = z.object({ title: z.string().trim().min(3).max(200), agency: z.string().trim().min(2).max(200),
    level: z.enum(['federal', 'state', 'county', 'city', 'school_district', 'transit', 'other']).default('federal'), solicitationNo: z.string().trim().max(80).optional(), sourceUrl: https.optional(),
    naics: z.string().regex(/^[0-9]{2,6}$/).optional(), setAside: z.enum(['none', 'small_business', '8a', 'hubzone', 'wosb', 'edwosb', 'sdvosb', 'vosb', 'hub_texas', 'mbe', 'wbe', 'dbe', 'other']).optional(),
    dueAt: iso.optional(), questionsDueAt: iso.optional(), estValueCents: z.number().int().min(0).optional(), notes: z.string().max(4000).optional() });
  const bidView = (r: any) => ({ id: r.id, title: r.title, agency: r.agency, level: r.level, solicitationNo: r.solicitation_no, sourceUrl: r.source_url, naics: r.naics, setAside: r.set_aside,
    dueAt: r.due_at, questionsDueAt: r.questions_due_at, estValueCents: r.est_value_cents == null ? null : Number(r.est_value_cents), status: r.status,
    awardValueCents: r.award_value_cents == null ? null : Number(r.award_value_cents), notes: r.notes, checklist: r.checklist, updatedAt: r.updated_at,
    sourceCheckedAt: r.source_checked_at, communityOpportunityId: r.community_opportunity_id });
  app.get('/bids', { schema: { tags: ['ecosystem'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const r = await t.query(`select * from gov_bids where business_id = $1 order by (status in ('watching','preparing')) desc, due_at nulls last limit 300`, [req.query.businessId]);
      return { bids: r.rows.map(bidView), checklistItems: BID_CHECKLIST };
    });
  });
  app.post('/bids', { schema: { tags: ['ecosystem'], body: bidBody.extend({ businessId: uuid }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ANY_ROLE);
      const id = randomUUID();
      await t.query(`insert into gov_bids(id, business_id, user_id, title, agency, level, solicitation_no, source_url, naics, set_aside, due_at, questions_due_at, est_value_cents, notes, checklist, source_checked_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, case when $8::text is null then null else now() end)`, [id, b.businessId, a.userId, b.title, b.agency, b.level, b.solicitationNo ?? null, b.sourceUrl ?? null, b.naics ?? null,
        b.setAside ?? null, b.dueAt ?? null, b.questionsDueAt ?? null, b.estValueCents ?? null, b.notes ?? null, JSON.stringify(BID_CHECKLIST.map(label => ({ label, done: false })))]);
      return { id };
    });
    return reply.code(201).send(out);
  });
  app.post('/bids/:id', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['watching', 'preparing', 'submitted', 'awarded', 'not_awarded', 'no_bid', 'canceled']).optional(),
    awardValueCents: z.number().int().min(0).optional(), notes: z.string().max(4000).optional(), done: z.array(z.string()).max(20).optional(), dueAt: iso.optional(),
    sourceChecked: z.literal(true).optional() }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select * from gov_bids where id = $1 for update', [req.params.id])).rows[0];
      if (!r) throw notFound('bid');
      if (b.status === 'awarded' && b.awardValueCents == null && r.award_value_cents == null) throw bad('award_value_required', 'Enter the award amount to mark a bid awarded.');
      const checklist = b.done ? (r.checklist as { label: string; done: boolean }[]).map(c => ({ ...c, done: b.done!.includes(c.label) })) : r.checklist;
      // S25-0528: recording that the official source was checked again needs an official source on the bid.
      if (b.sourceChecked && !r.source_url) throw bad('source_required', 'Add the official https source before recording a check.');
      await t.query(`update gov_bids set status = coalesce($2, status), award_value_cents = coalesce($3, award_value_cents), notes = coalesce($4, notes), checklist = $5, due_at = coalesce($6, due_at),
          source_checked_at = case when $7 then now() else source_checked_at end where id = $1`,
        [r.id, b.status ?? null, b.awardValueCents ?? null, b.notes ?? null, JSON.stringify(checklist), b.dueAt ?? null, !!b.sourceChecked]);
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- industry report
  app.get('/industry-report', { schema: { tags: ['ecosystem'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const r = await t.query('select * from app.industry_report()');
      const fewer = (n: number) => (n > 0 && n < 3 ? 'fewer than 3' : n);
      return { generatedAt: new Date().toISOString(), suppression: 'Counts from 1 to 2 are shown as fewer than 3.',
        industries: r.rows.map(x => ({ industryId: x.industry_id, industry: x.industry, members: fewer(x.members), listings: fewer(x.listings), openJobs: fewer(x.open_jobs), openQuotes: fewer(x.open_quotes), upcomingEvents: fewer(x.upcoming_events) })) };
    });
  });

  // ---------------------------------------------------------------- publishing calendar
  app.get('/publishing', { schema: { tags: ['ecosystem'], querystring: z.object({ businessId: uuid, month: z.string().regex(/^\d{4}-\d{2}$/) }) } }, async (req) => {
    const a = req.requireUser(); const { businessId, month } = req.query;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, businessId, ANY_ROLE);
      const from = `${month}-01`;
      const posts = (await t.query(`select id, kind, body, status, scheduled_at, published_at, created_at, author_user_id from posts where business_id = $1 and status in ('draft','scheduled','published')
        and (coalesce(scheduled_at, published_at, created_at) >= $2::date and coalesce(scheduled_at, published_at, created_at) < ($2::date + interval '1 month')) order by coalesce(scheduled_at, published_at, created_at)`, [businessId, from])).rows;
      const events = (await t.query(`select id, title, starts_at, status from events where organizer_business_id = $1 and starts_at >= $2::date and starts_at < ($2::date + interval '1 month') and status <> 'canceled' order by starts_at`, [businessId, from])).rows;
      const drafts = (await t.query(`select id, kind, body, created_at from posts where business_id = $1 and status = 'draft' and author_user_id = $2 order by created_at desc limit 30`, [businessId, a.userId])).rows;
      return {
        month,
        items: [...posts.map(p => ({ type: 'post', id: p.id, at: p.scheduled_at ?? p.published_at ?? p.created_at, status: p.status, kind: p.kind, title: String(p.body).slice(0, 120), mine: p.author_user_id === a.userId })),
          ...events.map(e => ({ type: 'event', id: e.id, at: e.starts_at, status: e.status, kind: 'event', title: e.title, mine: true }))].sort((x, y) => +new Date(x.at) - +new Date(y.at)),
        drafts: drafts.map(d => ({ id: d.id, kind: d.kind, body: String(d.body).slice(0, 200), createdAt: d.created_at })),
      };
    });
  });

  // ---------------------------------------------------------------- white label branding
  app.get('/branding', { schema: { tags: ['ecosystem'] } }, async (req) => {
    if (!req.association) return { brand: { ...PRESETS.ecosystem, preset: 'ecosystem', version: 0, live: false } };
    const r = await app.db.tx(req.ctx(), t => t.query('select * from app.live_brand()'));
    const v = r.rows[0];
    return { brand: v ? { brandName: v.brand_name, tagline: v.tagline, preset: v.preset, colors: v.colors, headingFont: v.heading_font, bodyFont: v.body_font, version: v.version, live: true }
      : { ...PRESETS.ecosystem, preset: 'ecosystem', version: 0, live: false } };
  });
  async function brandAdmin(t: Tx, mfa: boolean) {
    if (!mfa) throw forbidden('mfa_required', 'Verify with your authenticator app to change branding.');
    if (!(await perm(t, 'association.manage')) && !(await perm(t, 'platform.associations.manage'))) throw forbidden();
  }
  app.get('/branding/versions', { schema: { tags: ['ecosystem'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await brandAdmin(t, a.mfa);
      const r = await t.query('select v.*, pp.display_name by_name from association_brand_versions v left join public_people pp on pp.id = v.created_by order by version desc limit 50');
      return { presets: PRESETS, versions: r.rows.map(v => ({ id: v.id, version: v.version, brandName: v.brand_name, tagline: v.tagline, preset: v.preset, colors: v.colors, headingFont: v.heading_font,
        bodyFont: v.body_font, supportEmail: v.support_email, live: v.live, createdBy: v.by_name, createdAt: v.created_at, madeLiveAt: v.made_live_at, problems: brandProblems(v.colors) })) };
    });
  });
  app.post('/branding/versions', { schema: { tags: ['ecosystem'], body: z.object({ preset: z.enum(['ecosystem', 'spotlight', 'custom']), brandName: z.string().trim().min(2).max(80).optional(),
    tagline: z.string().trim().max(160).optional(), colors: z.object({ dark: hex, accent: hex, light: hex, ink: hex }).partial().optional(),
    headingFont: z.enum(['Cormorant Garamond', 'Inter', 'Georgia']).optional(), bodyFont: z.enum(['Inter', 'Georgia', 'system']).optional(), supportEmail: z.string().email().optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const base = b.preset === 'spotlight' ? PRESETS.spotlight : PRESETS.ecosystem;
    const colors = { ...base.colors, ...(b.colors ?? {}) };
    for (const k of Object.keys(colors) as (keyof typeof colors)[]) colors[k] = colors[k].toLowerCase() as never;
    const problems = brandProblems(colors);
    if (problems.length) throw bad('brand_contrast', problems.join(' '));
    const out = await app.db.tx(req.ctx(), async t => {
      await brandAdmin(t, a.mfa);
      const n = (await t.query('select coalesce(max(version), 0) + 1 n from association_brand_versions')).rows[0].n;
      const id = randomUUID();
      await t.query(`insert into association_brand_versions(id, version, brand_name, tagline, preset, colors, heading_font, body_font, support_email, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [id, n, b.brandName ?? base.brandName, b.tagline ?? base.tagline, b.colors ? 'custom' : b.preset, JSON.stringify(colors), b.headingFont ?? base.headingFont, b.bodyFont ?? base.bodyFont, b.supportEmail ?? null, a.userId]);
      return { id, version: n };
    });
    return reply.code(201).send(out);
  });
  // Making a version live is also how a rollback is done: choose an older version.
  app.post('/branding/versions/:id/live', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await brandAdmin(t, a.mfa);
      const v = (await t.query('select id from association_brand_versions where id = $1', [req.params.id])).rows[0];
      if (!v) throw notFound('brand version');
      await t.query('update association_brand_versions set live = false where live');
      await t.query('update association_brand_versions set live = true, made_live_at = now() where id = $1', [v.id]);
      return { ok: true };
    });
  });
  app.post('/branding/reset', { schema: { tags: ['ecosystem'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => { await brandAdmin(t, a.mfa); await t.query('update association_brand_versions set live = false where live'); return { ok: true }; });
  });

  // ---------------------------------------------------------------- chapters
  app.get('/chapters', { schema: { tags: ['ecosystem'], querystring: z.object({ businessId: uuid.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`select c.*, pp.display_name lead_name, (select count(*)::int from chapter_members m where m.chapter_id = c.id) members,
        ($1::uuid is not null and exists (select 1 from chapter_members m where m.chapter_id = c.id and m.business_id = $1)) joined
        from chapters c left join public_people pp on pp.id = c.lead_user_id order by c.status = 'active' desc, c.name`, [req.query.businessId ?? null]);
      return { chapters: r.rows.map(c => ({ id: c.id, name: c.name, city: c.city, region: c.region, meets: c.meets, status: c.status, lead: c.lead_name, leadUserId: c.lead_user_id, members: c.members, joined: c.joined })) };
    });
  });
  app.post('/chapters', { schema: { tags: ['ecosystem'], body: z.object({ name: z.string().trim().min(2).max(120), city: z.string().trim().max(120).optional(), region: z.string().trim().max(120).optional(),
    meets: z.string().trim().max(200).optional(), leadUserId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!a.mfa) throw forbidden('mfa_required');
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await perm(t, 'communities.manage')) && !(await perm(t, 'association.manage'))) throw forbidden();
      if ((await t.query('select 1 from chapters where lower(name) = lower($1)', [b.name])).rowCount) throw bad('chapter_exists', 'A chapter with that name already exists.');
      const id = randomUUID();
      await t.query('insert into chapters(id, name, city, region, meets, lead_user_id, created_by) values ($1,$2,$3,$4,$5,$6,$7)', [id, b.name, b.city ?? null, b.region ?? null, b.meets ?? null, b.leadUserId ?? null, a.userId]);
      return { id };
    });
    return reply.code(201).send(out);
  });
  app.post('/chapters/:id', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['forming', 'active', 'paused', 'closed']).optional(), meets: z.string().trim().max(200).optional(), leadUserId: uuid.optional() }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query('update chapters set status = coalesce($2, status), meets = coalesce($3, meets), lead_user_id = coalesce($4, lead_user_id) where id = $1', [req.params.id, b.status ?? null, b.meets ?? null, b.leadUserId ?? null]);
      if (!r.rowCount) throw forbidden();
      return { ok: true };
    });
  });
  app.post('/chapters/:id/membership', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid, join: z.boolean() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b.businessId, ['owner', 'manager']);
      if (b.join) { await requireActiveMember(t); await t.query('insert into chapter_members(chapter_id, business_id, joined_by) values ($1,$2,$3) on conflict do nothing', [req.params.id, b.businessId, a.userId]); }
      else await t.query('delete from chapter_members where chapter_id = $1 and business_id = $2', [req.params.id, b.businessId]);
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- partner associations
  app.get('/partnerships', { schema: { tags: ['ecosystem'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`select p.*, fa.name from_name, fa.slug from_slug, ta.name to_name, ta.slug to_slug, (p.to_association_id = app.cur_assoc()) incoming
        from association_partnerships p join associations fa on fa.id = p.from_association_id join associations ta on ta.id = p.to_association_id order by p.created_at desc`);
      return { partnerships: r.rows.map(p => ({ id: p.id, status: p.status, scope: p.scope, message: p.message, incoming: p.incoming, partner: p.incoming ? { name: p.from_name, slug: p.from_slug } : { name: p.to_name, slug: p.to_slug },
        createdAt: p.created_at, decidedAt: p.decided_at })) };
    });
  });
  app.post('/partnerships', { schema: { tags: ['ecosystem'], body: z.object({ toSlug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60),
    scope: z.array(z.enum(['events', 'referrals', 'directory_listing', 'spotlight', 'sponsors'])).min(1).max(5), message: z.string().max(1000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!a.mfa) throw forbidden('mfa_required');
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await perm(t, 'association.manage'))) throw forbidden();
      const to = (await t.query(`select id from associations where slug = $1 and status = 'active'`, [b.toSlug])).rows[0];
      if (!to) throw notFound('association');
      if (to.id === req.association?.id) throw bad('same_association');
      const id = randomUUID();
      try {
        await t.query(`insert into association_partnerships(id, from_association_id, to_association_id, scope, message, proposed_by) values ($1, app.cur_assoc(), $2, $3, $4, $5)`, [id, to.id, [...new Set(b.scope)], b.message ?? null, a.userId]);
      } catch (e: any) { if (e.code === '23505') throw bad('partnership_open', 'There is already an open or active partnership with that association.'); throw e; }
      return { id };
    });
    return reply.code(201).send(out);
  });
  app.post('/partnerships/:id', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['accept', 'decline', 'end']) }) } }, async (req) => {
    const a = req.requireUser();
    if (!a.mfa) throw forbidden('mfa_required');
    return app.db.tx(req.ctx(), async t => {
      if (!(await perm(t, 'association.manage'))) throw forbidden();
      const p = (await t.query('select *, (to_association_id = app.cur_assoc()) incoming from association_partnerships where id = $1 for update', [req.params.id])).rows[0];
      if (!p) throw notFound('partnership');
      if (req.body.action === 'end') { if (p.status !== 'active' && p.status !== 'proposed') throw bad('partnership_closed'); }
      else { if (!p.incoming) throw forbidden('other_side_decides', 'The other association accepts or declines.'); if (p.status !== 'proposed') throw bad('partnership_not_proposed'); }
      const status = { accept: 'active', decline: 'declined', end: 'ended' }[req.body.action];
      await t.query('update association_partnerships set status = $2, decided_by = $3, decided_at = now() where id = $1', [p.id, status, a.userId]);
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- event invite reminders
  // Hosts may remind people who have not answered: once a day, three times per event at most. Reminders go to in-app notifications only.
  app.post('/events/:id/remind', { schema: { tags: ['ecosystem'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const e = (await t.query('select id, title, status, starts_at, invite_reminders, last_invite_reminder_at from events where id = $1', [req.params.id])).rows[0];
      if (!e) throw notFound('event');
      if (!(await t.query('select app.event_owner($1) x', [e.id])).rows[0].x) throw forbidden('host_only', 'Only the host can send reminders.');
      if (e.status !== 'published') throw bad('event_not_published');
      if (new Date(e.starts_at).getTime() <= Date.now()) throw bad('event_started', 'The event has already started.');
      if (e.invite_reminders >= 3) throw bad('reminder_limit', 'Three reminders were already sent for this event.');
      if (e.last_invite_reminder_at && Date.now() - new Date(e.last_invite_reminder_at).getTime() < 864e5) throw bad('reminder_too_soon', 'One reminder a day. Try again tomorrow.');
      const waiting = (await t.query('select id, user_id from event_invites where event_id = $1 and response is null', [e.id])).rows;
      if (!waiting.length) throw bad('no_one_waiting', 'Everyone invited has answered.');
      const n = e.invite_reminders + 1;
      for (const w of waiting) {
        await notify(t, { userId: w.user_id, event: 'event.invite_reminder', title: `Reminder: will you be at ${e.title}`, link: '/portal/events?tab=invites', dedupeKey: `inv-rem:${e.id}:${w.user_id}:${n}` });
        await t.query('update event_invites set reminders = reminders + 1, last_reminded_at = now() where id = $1', [w.id]);
      }
      await t.query('update events set invite_reminders = $2, last_invite_reminder_at = now() where id = $1', [e.id, n]);
      return { reminded: waiting.length, remindersLeft: 3 - n };
    });
  });
};
