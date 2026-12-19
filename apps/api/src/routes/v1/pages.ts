import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import QRCode from 'qrcode';
import { audit } from '../../lib/audit.js';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { requireBizRole, requirePerm } from '../../lib/guard.js';
import { notifyChange } from '../../lib/realtime.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';

export const SECTION_KEYS = ['who_i_am', 'how_started', 'why_started', 'problem_solved', 'products_services', 'what_makes_different', 'accomplishments',
  'community_involvement', 'business_goals', 'how_members_help_me', 'how_i_help_members'] as const;
const BUTTONS = ['contact', 'quote', 'meeting', 'products', 'refer', 'share', 'follow', 'story'] as const;
const uuid = z.string().uuid();

/** Loads a business showcase page as the current viewer is allowed to see it. Row level security filters sections by visibility. */
export async function loadPage(t: Tx, businessId: string, locale: 'en' | 'es') {
  const page = (await t.query('select * from business_pages where business_id = $1', [businessId])).rows[0];
  const biz = (await t.query('select *, app.business_verification_state(id) effective_verification from businesses where id = $1', [businessId])).rows[0];
  if (!biz) return null;
  const secs = (await t.query('select section_key, locale, body, visibility from story_sections where business_id = $1', [businessId])).rows;
  const pick = (k: string) => secs.find(s => s.section_key === k && s.locale === locale && s.body) ?? secs.find(s => s.section_key === k && s.body);
  const media = (await t.query(`select sm.role, sm.section_key, sm.caption, sm.sort, a.id, a.kind from story_media sm join media_assets a on a.id = sm.asset_id
    where sm.business_id = $1 and a.status = 'ready' order by sm.sort`, [businessId])).rows;
  const testimonials = (await t.query(`select id, giver_name, relationship, material_connection, body, received_at from testimonials where business_id = $1 and status = 'approved' order by received_at desc`, [businessId])).rows;
  // Row level security leaves out projects this viewer may not see (private, members only, or a page that is not live).
  const projects = (await t.query(`select * from business_projects where business_id = $1 and (visibility <> 'private' or app.in_biz(business_id)) order by sort, completed_on desc nulls last, created_at desc`, [businessId])).rows;
  return {
    business: { id: biz.id, slug: biz.slug, name: biz.display_name, city: biz.city, region: biz.region, website: biz.website, verified: (biz.effective_verification ?? biz.verification_status) === 'verified' },
    page: page ? { status: page.status, tagline: page.tagline, buttons: page.buttons, bookingUrl: null, publishedAt: page.published_at,
      coverAssetId: page.cover_asset_id, introVideoAssetId: page.intro_video_asset_id } : null,
    sections: SECTION_KEYS.map(k => { const s = pick(k); return s ? { key: k, locale: s.locale, body: s.body, visibility: s.visibility } : null; }).filter(Boolean),
    media: media.map(m => ({ id: m.id, kind: m.kind, role: m.role, sectionKey: m.section_key, caption: m.caption })),
    testimonials: testimonials.map(x => ({ id: x.id, name: x.giver_name, relationship: x.relationship, materialConnection: x.material_connection, body: x.body, receivedAt: x.received_at })),
    projects: projects.filter(x => x.visibility !== 'private').map(projectView),
  };
}

const projectView = (x: any) => ({ id: x.id, title: x.title, summary: x.summary, completedOn: x.completed_on, city: x.city, client: x.client_consent ? x.client_name : null, link: x.link, visibility: x.visibility, sort: x.sort });
const projectBody = z.object({ title: z.string().trim().min(2).max(120), summary: z.string().trim().min(10).max(2000), completedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  city: z.string().trim().max(80).optional(), clientName: z.string().trim().max(120).optional(), clientConsent: z.boolean().default(false),
  link: z.string().trim().max(500).regex(/^https:\/\//, 'Links start with https://').optional(), visibility: z.enum(['public', 'members', 'private']).default('public'), sort: z.number().int().min(0).max(999).default(0) })
  .refine(b => !b.clientName || b.clientConsent, { message: 'Name a client only when the client agreed to be named.', path: ['clientConsent'] });

export const pageRoutes: FastifyPluginAsyncZod = async (app) => {
  // Media in page payloads is referenced by id. Clients fetch it through /v1/media/:id, which signs a URL only after the visibility check.

  app.get('/:businessId/edit', { schema: { tags: ['pages'], params: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      const page = (await t.query('select * from business_pages where business_id = $1', [req.params.businessId])).rows[0] ?? null;
      const sections = (await t.query('select section_key, locale, body, visibility, origin, approved_at, updated_at from story_sections where business_id = $1', [req.params.businessId])).rows;
      const media = (await t.query('select sm.*, a.status, a.kind from story_media sm join media_assets a on a.id = sm.asset_id where sm.business_id = $1 order by sm.sort', [req.params.businessId])).rows;
      const testimonials = (await t.query('select * from testimonials where business_id = $1 order by created_at desc', [req.params.businessId])).rows;
      return { page, sections, media, testimonials, sectionKeys: SECTION_KEYS };
    });
  });

  app.put('/:businessId', { schema: { tags: ['pages'], params: z.object({ businessId: uuid }), body: z.object({
    tagline: z.string().max(200).nullable().optional(), defaultLocale: z.enum(['en', 'es']).optional(), coverAssetId: uuid.nullable().optional(),
    introVideoAssetId: uuid.nullable().optional(), buttons: z.array(z.enum(BUTTONS)).max(8).optional(), bookingUrl: z.string().regex(/^https:\/\//).max(400).nullable().optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      await t.query(`insert into business_pages(business_id) values ($1) on conflict do nothing`, [req.params.businessId]);
      await t.query(`update business_pages set tagline = case when $2::boolean then $3 else tagline end, default_locale = coalesce($4, default_locale),
        cover_asset_id = case when $5::boolean then $6::uuid else cover_asset_id end, intro_video_asset_id = case when $7::boolean then $8::uuid else intro_video_asset_id end,
        buttons = coalesce($9::jsonb, buttons), booking_url = case when $10::boolean then $11 else booking_url end where business_id = $1`,
        [req.params.businessId, b.tagline !== undefined, b.tagline ?? null, b.defaultLocale ?? null, b.coverAssetId !== undefined, b.coverAssetId ?? null,
          b.introVideoAssetId !== undefined, b.introVideoAssetId ?? null, b.buttons ? JSON.stringify(b.buttons) : null, b.bookingUrl !== undefined, b.bookingUrl ?? null]);
      await audit(t, { actor: a.userId, action: 'page.update', targetType: 'business_page', targetId: req.params.businessId, businessId: req.params.businessId });
      return { ok: true };
    });
  });

  // Saves one story section. origin records whether the text was the member's own or an assistant draft the member approved.
  app.put('/:businessId/sections/:key', { schema: { tags: ['pages'], params: z.object({ businessId: uuid, key: z.enum(SECTION_KEYS) }), body: z.object({
    locale: z.enum(['en', 'es']), body: z.string().max(6000), visibility: z.enum(['public', 'members', 'private']).default('public'),
    origin: z.enum(['member', 'ai_draft_approved', 'translation_approved']).default('member') }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      await t.query(`insert into story_sections(business_id, section_key, locale, body, visibility, origin, approved_by, approved_at, updated_at) values ($1,$2,$3,$4,$5,$6,$7, now(), now())
        on conflict (business_id, section_key, locale) do update set body = excluded.body, visibility = excluded.visibility, origin = excluded.origin, approved_by = excluded.approved_by, approved_at = now(), updated_at = now()`,
        [req.params.businessId, req.params.key, b.locale, b.body, b.visibility, b.origin, a.userId]);
      await notifyChange(t, 'page', req.params.businessId, { public: true });
      return { ok: true, updatedAt: new Date().toISOString() };
    });
  });

  app.post('/:businessId/media', { schema: { tags: ['pages'], params: z.object({ businessId: uuid }), body: z.object({ assetId: uuid,
    role: z.enum(['logo', 'cover', 'intro_video', 'gallery', 'brochure', 'audio', 'section']), sectionKey: z.enum(SECTION_KEYS).optional(), caption: z.string().max(300).optional(), sort: z.number().int().default(0) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const own = (await t.query('select 1 from media_assets where id = $1 and business_id = $2', [req.body.assetId, req.params.businessId])).rowCount;
      if (!own) throw bad('media_not_in_business');
      await t.query(`insert into story_media(business_id, asset_id, role, section_key, caption, sort) values ($1,$2,$3,$4,$5,$6)
        on conflict (business_id, asset_id, role) do update set section_key = excluded.section_key, caption = excluded.caption, sort = excluded.sort`,
        [req.params.businessId, req.body.assetId, req.body.role, req.body.sectionKey ?? null, req.body.caption ?? null, req.body.sort]);
      if (req.body.role === 'logo') await t.query('update businesses set logo_asset_id = $2 where id = $1', [req.params.businessId, req.body.assetId]);
      return { ok: true };
    });
  });

  app.delete('/:businessId/media/:assetId', { schema: { tags: ['pages'], params: z.object({ businessId: uuid, assetId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      await t.query('delete from story_media where business_id = $1 and asset_id = $2', [req.params.businessId, req.params.assetId]);
      return { ok: true };
    });
  });

  app.post('/:businessId/publish', { schema: { tags: ['pages'], params: z.object({ businessId: uuid }), body: z.object({ publish: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const listed = (await t.query('select app.biz_listed($1) as l', [req.params.businessId])).rows[0].l;
      if (req.body.publish && !listed) throw bad('membership_not_active', 'Your business page can be published once your membership is active.');
      const n = (await t.query(`select count(*)::int as n from story_sections where business_id = $1 and length(trim(body)) > 0`, [req.params.businessId])).rows[0].n;
      if (req.body.publish && n === 0) throw bad('page_empty', 'Write at least one story section before publishing.');
      await t.query(`insert into business_pages(business_id) values ($1) on conflict do nothing`, [req.params.businessId]);
      const cur = (await t.query('select status from business_pages where business_id = $1', [req.params.businessId])).rows[0].status;
      if (cur === 'removed') throw bad('page_removed_by_moderation', 'This page was removed by a moderator. You can appeal the decision.');
      await t.query(`update business_pages set status = $2, published_at = case when $2 = 'published' then coalesce(published_at, now()) else published_at end where business_id = $1`,
        [req.params.businessId, req.body.publish ? 'published' : 'unpublished']);
      await audit(t, { actor: a.userId, action: req.body.publish ? 'page.publish' : 'page.unpublish', targetType: 'business_page', targetId: req.params.businessId, businessId: req.params.businessId });
      await notifyChange(t, 'page', req.params.businessId, { public: true });
      return { ok: true };
    });
  });

  // Preview renders the exact public payload, including draft sections, for the business team only.
  app.get('/:businessId/preview', { schema: { tags: ['pages'], params: z.object({ businessId: uuid }), querystring: z.object({ locale: z.enum(['en', 'es']).default('en') }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      return { preview: true, ...(await loadPage(t, req.params.businessId, req.query.locale)) };
    });
  });

  app.get('/by-slug/:slug', { schema: { tags: ['pages'], params: z.object({ slug: z.string().max(80) }), querystring: z.object({ locale: z.enum(['en', 'es']).default('en') }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const b = (await t.query(`select b.id from businesses b join business_pages p on p.business_id = b.id where b.slug = $1 and p.status = 'published' and app.biz_listed(b.id)`, [req.params.slug])).rows[0];
      if (!b) throw notFound('business page');
      return loadPage(t, b.id, req.query.locale);
    });
  });

  app.get('/:businessId/qr.png', { schema: { tags: ['pages'], params: z.object({ businessId: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const slug = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      return (await t.query('select slug from businesses where id = $1', [req.params.businessId])).rows[0].slug as string;
    });
    // The member page lives at /m/<slug> on the website (apps/web/app/m/[slug]).
    const url = `${app.cfg.PUBLIC_WEB_URL}/m/${slug}?src=qr`;
    const png = await QRCode.toBuffer(url, { type: 'png', width: 1024, margin: 2, errorCorrectionLevel: 'M' });
    return reply.header('content-type', 'image/png').header('content-disposition', `attachment; filename="${slug}-qr.png"`).send(png);
  });

  // RR-86 (S25-0403, S25-0404, S25-0412): a question from a storytelling page, a Spotlight page or a member page QR scan becomes a CRM lead.
  app.post('/inquiries', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } }, schema: { tags: ['pages'], body: z.object({
    slug: z.string().regex(/^[a-z0-9-]{3,80}$/).optional(), featureId: uuid.optional(), via: z.enum(['page', 'qr']).default('page'),
    name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(254), message: z.string().trim().min(5).max(2000), consent: z.literal(true) })
    .refine(b => !!b.slug !== !!b.featureId, { message: 'Give a page or a Spotlight, not both.' }) } }, async (req, reply) => {
    const b = req.body;
    const r = await app.db.tx(req.ctx(), async t => {
      const biz = b.slug ? (await t.query('select id from businesses where slug = $1', [b.slug])).rows[0]?.id ?? null : null;
      if (b.slug && !biz) throw notFound('member page');
      const r = (await t.query('select app.capture_page_inquiry($1,$2,$3,$4,$5,$6,$7) r', [biz, b.featureId ?? null, b.via, b.name, b.email, b.message, b.consent])).rows[0].r;
      if (!r) throw notFound(b.featureId ? 'Spotlight' : 'member page');
      if (r.created) for (const u of (await t.query('select * from app.biz_leads($1) as u', [r.businessId])).rows.map(x => x.u as string))
        await notify(t, { userId: u, event: 'page.inquiry', title: `New question from your ${String(r.detail).toLowerCase()}`, body: `From ${b.name}. Reply from your CRM.`, link: '/portal/inquiries?tab=pages',
          dedupeKey: `pinq:${r.businessId}:${b.email.toLowerCase()}:${u}:${new Date().toISOString().slice(0, 10)}` });
      return r;
    });
    return reply.code(202).send({ ok: true, message: `Your question was sent to ${r.businessName}. They may contact you about this question only.` });
  });
  // RR-91 (S25-0415): a question from a sponsor's profile page, or from that page after one of the sponsor's own sponsored placements, is a sponsor lead.
  app.post('/sponsor-inquiries', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } }, schema: { tags: ['pages'], body: z.object({
    slug: z.string().regex(/^[a-z0-9-]{3,80}$/), adId: uuid.optional(),
    name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(254), message: z.string().trim().min(5).max(2000), consent: z.literal(true) }) } }, async (req, reply) => {
    const b = req.body;
    const r = await app.db.tx(req.ctx(), async t => {
      const biz = (await t.query('select id from businesses where slug = $1', [b.slug])).rows[0]?.id ?? null;
      const r = biz ? (await t.query('select app.capture_sponsor_inquiry($1,$2,$3,$4,$5,$6) r', [biz, b.adId ?? null, b.name, b.email, b.message, b.consent])).rows[0].r : null;
      if (!r) throw notFound('sponsor');
      if (r.created) for (const u of (await t.query('select * from app.biz_leads($1) as u', [r.businessId])).rows.map(x => x.u as string))
        await notify(t, { userId: u, event: 'page.inquiry', title: 'New question from your sponsor page', body: `From ${b.name}. ${r.detail}. Reply from your CRM.`, link: '/portal/inquiries?tab=pages',
          dedupeKey: `spinq:${r.businessId}:${b.email.toLowerCase()}:${u}:${new Date().toISOString().slice(0, 10)}` });
      return r;
    });
    return reply.code(202).send({ ok: true, message: `Your question was sent to ${r.businessName}. They may contact you about this question only.` });
  });
  // RR-89 (S25-0480, 0481, 0486): a view of a public member page or a showcase item. One row per visitor per Central day; bots and the business's own people are not counted.
  // RR-121 (S25-0482, S25-0483): story_video when a visitor starts the member page's story video, story_video_complete when they watch it to the end.
  const isBot = (ua: string) => !ua || /bot|crawl|spider|preview|facebookexternalhit|slackbot|twitterbot|linkedinbot|whatsapp|discordbot|embedly|curl|wget|python-requests/i.test(ua);
  const visitorDay = async (t: Tx, req: any, ua: string) => {
    const { createHash } = await import('node:crypto');
    const today = (await t.query(`select (now() at time zone 'America/Chicago')::date::text d`)).rows[0].d as string;
    return { today, vh: createHash('sha256').update(`${app.cfg.FIELD_ENCRYPTION_KEY}|${today}|${req.ip}|${ua}`).digest('hex').slice(0, 32) };
  };
  app.post('/views', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['pages'], body: z.object({
    kind: z.enum(['profile', 'listing', 'story_video', 'story_video_complete', 'sponsor', 'event', 'spotlight']), slug: z.string().regex(/^[a-z0-9-]{3,80}$/).optional(), listingId: uuid.optional(), eventId: uuid.optional(), featureId: uuid.optional() })
    .refine(b => (b.kind === 'listing' ? !!b.listingId && !b.slug && !b.eventId && !b.featureId : b.kind === 'event' ? !!b.eventId && !b.slug && !b.listingId && !b.featureId
      : b.kind === 'spotlight' ? !!b.featureId && !b.slug && !b.listingId && !b.eventId : !!b.slug && !b.listingId && !b.eventId && !b.featureId),
      { message: 'Give a page slug for a profile or story video, a listing id for a listing, an event id for an event, or a feature id for a Spotlight story.' }) } }, async (req, reply) => {
    const b = req.body;
    const ua = String(req.headers['user-agent'] ?? '');
    if (isBot(ua)) return reply.code(204).send();
    const hit = await app.db.tx(req.ctx(), async t => {
      // RR-145 (EIE-0467): a visit to a current sponsor's profile page (/sponsors/<slug>).
      // RR-156 (S25-0305): a visit to a published event page, counted for the organizer business.
      if (b.kind === 'event') return (await t.query(`select e.organizer_business_id biz, e.id ref, b.association_id a, app.in_biz(e.organizer_business_id) own from events e
        join businesses b on b.id = e.organizer_business_id where e.id = $1 and e.status in ('published', 'completed')`, [b.eventId])).rows[0] ?? null;
      // RR-227 (C21-0186): a Spotlight story shown on the website (current or past, shown on the web).
      if (b.kind === 'spotlight') return (await t.query(`select f.business_id biz, f.id ref, f.association_id a, app.in_biz(f.business_id) own from spotlight_features f
        where f.id = $1 and f.status in ('published', 'expired', 'archived') and f.interview_id is not null and f.show_web`, [b.featureId])).rows[0] ?? null;
      if (b.kind === 'sponsor') return (await t.query(`select s.business_id biz, s.business_id ref, b.association_id a, app.in_biz(s.business_id) own from app.current_sponsor_rows() s
        join businesses b on b.id = s.business_id where s.slug = $1 limit 1`, [b.slug])).rows[0] ?? null;
      const row = b.kind === 'profile'
        ? (await t.query(`select b.id biz, b.id ref, b.association_id a, app.in_biz(b.id) own from businesses b where b.slug = $1 and b.status = 'active' and app.biz_listed(b.id)`, [b.slug])).rows[0]
        : b.kind === 'listing'
          ? (await t.query(`select l.business_id biz, l.id ref, l.association_id a, app.in_biz(l.business_id) own from listings l where l.id = $1 and l.status = 'published'`, [b.listingId])).rows[0]
          : (await t.query(`select b.id biz, p.intro_video_asset_id ref, b.association_id a, app.in_biz(b.id) own from businesses b join business_pages p on p.business_id = b.id
              join media_assets m on m.id = p.intro_video_asset_id and m.status = 'ready'
              where b.slug = $1 and b.status = 'active' and app.biz_listed(b.id) and p.status = 'published'`, [b.slug])).rows[0];
      return row ?? null;
    });
    if (!hit) throw notFound(b.kind === 'spotlight' ? 'spotlight' : b.kind === 'event' ? 'event' : b.kind === 'listing' ? 'listing' : b.kind === 'profile' ? 'member page' : b.kind === 'sponsor' ? 'sponsor' : 'story video');
    if (hit.own) return reply.code(204).send();
    await app.db.system(async t => {
      const { today, vh } = await visitorDay(t, req, ua);
      await t.query(`insert into page_views (association_id, business_id, kind, ref_id, visitor_day_hash, day) values ($1,$2,$3,$4,$5,$6) on conflict do nothing`, [hit.a, hit.biz, b.kind, hit.ref, vh, today]);
    });
    return reply.code(204).send();
  });
  // RR-121 (S25-0484): posts shown on screen in the public feed, the member feed or a post page. Up to 50 at a time; each visitor counts once a day per post.
  // Posts the viewer may not see, and posts by the viewer's own business, are skipped.
  app.post('/impressions', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['pages'], body: z.object({ postIds: z.array(uuid).min(1).max(50) }) } }, async (req, reply) => {
    const ua = String(req.headers['user-agent'] ?? '');
    if (isBot(ua)) return reply.code(204).send();
    const ids = [...new Set(req.body.postIds)];
    const seen = await app.db.tx(req.ctx(), async t => (await t.query(`select p.id, p.business_id biz, b.association_id a from posts p join businesses b on b.id = p.business_id
      where p.id = any($1::uuid[]) and p.status = 'published' and p.deleted_at is null and not app.in_biz(p.business_id)`, [ids])).rows);
    if (seen.length) await app.db.system(async t => {
      const { today, vh } = await visitorDay(t, req, ua);
      for (const s of seen) await t.query(`insert into page_views (association_id, business_id, kind, ref_id, visitor_day_hash, day) values ($1,$2,'post',$3,$4,$5) on conflict do nothing`, [s.a, s.biz, s.id, vh, today]);
    });
    return reply.code(204).send();
  });
  app.get('/:businessId/inquiries', { schema: { tags: ['pages'], params: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager', 'sales_rep']);
      const rows = (await t.query(`select q.*, f.headline, ad.headline ad_headline from page_inquiries q left join spotlight_features f on f.id = q.feature_id left join ad_placements ad on ad.id = q.ad_id where q.business_id = $1 order by q.created_at desc limit 200`, [req.params.businessId])).rows;
      return { inquiries: rows.map(q => ({ id: q.id, page: q.page, via: q.via, featureId: q.feature_id, spotlight: q.headline ?? null, campaign: q.ad_headline ?? null, adId: q.ad_id ?? null, name: q.guest_name, email: q.guest_email, message: q.message,
        createdAt: q.created_at, crmContactId: q.crm_contact_id, signedIn: !!q.from_user_id })) };
    });
  });

  // B-09 portfolio and completed projects. Owners and managers of the business keep them.
  app.get('/:businessId/projects', { schema: { tags: ['pages'], params: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      const r = (await t.query('select * from business_projects where business_id = $1 order by sort, completed_on desc nulls last, created_at desc', [req.params.businessId])).rows;
      return { projects: r.map(x => ({ ...projectView(x), clientName: x.client_name, clientConsent: x.client_consent })) };
    });
  });
  app.post('/:businessId/projects', { schema: { tags: ['pages'], params: z.object({ businessId: uuid }), body: projectBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      if ((await t.query('select count(*)::int n from business_projects where business_id = $1', [req.params.businessId])).rows[0].n >= 60) throw bad('too_many_projects', 'A page holds up to 60 projects.');
      const r = (await t.query(`insert into business_projects(business_id, title, summary, completed_on, city, client_name, client_consent, link, visibility, sort, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
        [req.params.businessId, b.title, b.summary, b.completedOn ?? null, b.city || null, b.clientName || null, b.clientConsent, b.link || null, b.visibility, b.sort, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'project.add', targetType: 'business_project', targetId: r.id, businessId: req.params.businessId });
      return r;
    });
    return reply.code(201).send(out);
  });
  app.put('/:businessId/projects/:id', { schema: { tags: ['pages'], params: z.object({ businessId: uuid, id: uuid }), body: projectBody } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const r = await t.query(`update business_projects set title = $3, summary = $4, completed_on = $5, city = $6, client_name = $7, client_consent = $8, link = $9, visibility = $10, sort = $11 where id = $1 and business_id = $2`,
        [req.params.id, req.params.businessId, b.title, b.summary, b.completedOn ?? null, b.city || null, b.clientName || null, b.clientConsent, b.link || null, b.visibility, b.sort]);
      if (!r.rowCount) throw notFound('project');
      await audit(t, { actor: a.userId, action: 'project.update', targetType: 'business_project', targetId: req.params.id, businessId: req.params.businessId });
      return { ok: true };
    });
  });
  app.delete('/:businessId/projects/:id', { schema: { tags: ['pages'], params: z.object({ businessId: uuid, id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const r = await t.query('delete from business_projects where id = $1 and business_id = $2', [req.params.id, req.params.businessId]);
      if (!r.rowCount) throw notFound('project');
      await audit(t, { actor: a.userId, action: 'project.remove', targetType: 'business_project', targetId: req.params.id, businessId: req.params.businessId });
      return { ok: true };
    });
  });

  // Testimonials: submitted with documented consent, shown only after review.
  app.post('/:businessId/testimonials', { schema: { tags: ['pages'], params: z.object({ businessId: uuid }), body: z.object({
    giverName: z.string().min(1).max(120), relationship: z.enum(['customer', 'client', 'partner', 'member', 'employee', 'other']),
    materialConnection: z.string().max(300).optional(), body: z.string().min(10).max(2000), consentEvidence: z.string().min(10).max(1000),
    receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (['employee', 'partner'].includes(b.relationship) && !b.materialConnection) throw bad('material_connection_required', 'Describe the relationship so readers can see the connection.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const r = await t.query(`insert into testimonials(business_id, giver_name, relationship, material_connection, body, consent_evidence, received_at) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [req.params.businessId, b.giverName, b.relationship, b.materialConnection ?? null, b.body, b.consentEvidence, b.receivedAt]);
      await audit(t, { actor: a.userId, action: 'testimonial.submit', targetType: 'testimonial', targetId: r.rows[0].id, businessId: req.params.businessId });
      return { id: r.rows[0].id, status: 'pending' };
    });
    return reply.code(201).send(out);
  });

  // Click test P2-W01: the office list of testimonials waiting for review, newest first. Reviewers outside the business decide.
  app.get('/testimonials/pending', { schema: { tags: ['admin'] } }, async (req, reply) => {
    req.requireUser(); reply.header('Cache-Control', 'no-store');
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'stories.review');
      const r = (await t.query(`select x.id, x.business_id, b.display_name, b.slug, x.giver_name, x.relationship, x.material_connection, x.body, x.received_at, x.created_at, x.request_id is not null via_link,
        app.in_biz(x.business_id) own from testimonials x join businesses b on b.id = x.business_id where x.status = 'pending' and b.association_id = app.cur_assoc() order by x.created_at desc limit 100`)).rows;
      return { testimonials: r.map(x => ({ id: x.id, businessId: x.business_id, business: x.display_name, slug: x.slug, name: x.giver_name, relationship: x.relationship, materialConnection: x.material_connection,
        body: x.body, receivedAt: x.received_at, createdAt: x.created_at, viaLink: x.via_link, canReview: !x.own })) };
    });
  });
  app.post('/testimonials/:id/review', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'stories.review');
      if ((await t.query('select app.in_biz(business_id) own from testimonials where id = $1', [req.params.id])).rows[0]?.own) throw forbidden('own_business', 'Someone outside your business must review its testimonials.');
      const r = await t.query(`update testimonials set status = $2, reviewed_by = $3, reviewed_at = now() where id = $1 and status = 'pending' returning business_id`, [req.params.id, req.body.decision, a.userId]);
      if (!r.rowCount) throw notFound('pending testimonial');
      const leads = (await t.query('select u as user_id from app.biz_leads($1) as u', [r.rows[0].business_id])).rows;
      for (const l of leads) await notify(t, { userId: l.user_id, event: 'testimonial.reviewed', title: req.body.decision === 'approved' ? 'A testimonial was approved and is on your page' : 'A testimonial was not approved',
        body: req.body.decision === 'approved' ? 'It now shows on your member page.' : 'It does not show on your page.', link: '/portal/profile', dedupeKey: 'tr:' + req.params.id });
      await audit(t, { actor: a.userId, action: 'testimonial.' + req.body.decision, targetType: 'testimonial', targetId: req.params.id, businessId: r.rows[0].business_id, detail: { note: req.body.note ?? null } });
      return { ok: true };
    });
  });
};
