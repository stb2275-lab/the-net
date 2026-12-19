import { publicCredentialBadges } from '../../lib/verification.js';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { slugify } from '../../lib/slug.js';
import { bad, notFound } from '../../lib/errors.js';
import { fullAccess, VISITOR_PREVIEW } from '../../lib/access.js';
import { requireBizRole } from '../../lib/guard.js';

const https = z.string().trim().max(400).regex(/^https:\/\//, 'Links must start with https://');
const bizBody = z.object({
  legalName: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(160),
  primaryIndustryId: z.number().int().positive(),
  industryIds: z.array(z.number().int().positive()).max(10).default([]),
  trades: z.array(z.string().trim().min(1).max(60)).max(15).default([]),
  summary: z.string().max(2000).optional(),
  servicesText: z.string().max(4000).optional(),
  offersToMembers: z.string().max(2000).optional(),
  seeksFromMembers: z.string().max(2000).optional(),
  website: https.optional().nullable(),
  city: z.string().max(80).optional(), region: z.string().max(80).optional(), country: z.string().length(2).default('US'), postalCode: z.string().max(12).optional(),
  serviceArea: z.string().max(300).optional(),
  serviceScope: z.enum(['local', 'regional', 'national', 'international']).default('local'),
  businessSize: z.enum(['solo', '2_10', '11_50', '51_200', '201_plus']).optional(),
  targetCustomers: z.string().max(1000).optional(), partnershipPreferences: z.string().max(1000).optional(),
  referralPreferences: z.string().max(1000).optional(), availability: z.string().max(500).optional(), availabilityStatus: z.enum(['open', 'limited', 'closed']).optional(), qualifications: z.string().max(2000).optional(),
  // RR-117: up to 8 https links to the business's social pages.
  socialLinks: z.array(z.string().trim().regex(/^https:\/\/\S+$/).max(300)).max(8).optional(),
});

// A change sends only the fields being changed: no defaults, so a save never resets country or service scope (found in RR-87).
const bizPatch = bizBody.extend({ country: z.string().length(2).optional(), serviceScope: z.enum(['local', 'regional', 'national', 'international']).optional() }).partial();

const COLS: Record<string, string> = { legalName: 'legal_name', displayName: 'display_name', primaryIndustryId: 'primary_industry_id', summary: 'summary',
  servicesText: 'services_text', offersToMembers: 'offers_to_members', seeksFromMembers: 'seeks_from_members', website: 'website', city: 'city', region: 'region',
  country: 'country', postalCode: 'postal_code', serviceArea: 'service_area', serviceScope: 'service_scope', businessSize: 'business_size',
  targetCustomers: 'target_customers', partnershipPreferences: 'partnership_preferences', referralPreferences: 'referral_preferences', availability: 'availability', availabilityStatus: 'availability_status', qualifications: 'qualifications', socialLinks: 'social_links' };

// RR-163 (LP-0042): the four handles members tag when they share about this business. Only the ones set; stored without @.
export const HANDLE_RULES = {
  instagram: /^[A-Za-z0-9._]{1,30}$/, facebook: /^[A-Za-z0-9.]{1,50}$/, linkedin: /^(company\/|in\/)?[A-Za-z0-9-]{2,100}$/, tiktok: /^[A-Za-z0-9._]{2,24}$/,
} as const;
export function socialHandles(b: Record<string, any>) {
  const out: Record<string, string> = {};
  for (const k of Object.keys(HANDLE_RULES)) if (b[`${k}_handle`]) out[k] = b[`${k}_handle`];
  return out;
}
const handle = (re: RegExp, label: string) => z.string().trim().transform(v => v.replace(/^@/, '').replace(/^https?:\/\/(www\.)?[a-z.]+\.com\//i, '').replace(/\/$/, ''))
  .refine(v => re.test(v), { message: `${label} handle can use letters, numbers and the usual symbols for that platform, without spaces.` }).optional();

export const publicBusiness = (b: Record<string, any>) => ({
  id: b.id, slug: b.slug, name: b.display_name, primaryIndustryId: b.primary_industry_id, summary: b.summary, services: b.services_text,
  offersToMembers: b.offers_to_members, seeksFromMembers: b.seeks_from_members, website: b.website, city: b.city, region: b.region, country: b.country,
  serviceArea: b.service_area, serviceScope: b.service_scope, businessSize: b.business_size, referralPreferences: b.referral_preferences, availabilityStatus: b.availability_status, qualifications: b.qualifications ?? null, socialLinks: b.social_links ?? [], verified: (b.effective_verification ?? b.verification_status) === 'verified',
  logoAssetId: b.logo_asset_id,
  socialHandles: socialHandles(b),
});

export const businessRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post('/', { schema: { tags: ['businesses'], body: bizBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if ((await app.db.app.query(`select app.control('signups.paused') as p`)).rows[0]?.p) throw bad('signups_paused', 'New applications are paused. Try again later.');
    const out = await app.db.tx(req.ctx(), async t => {
      const base = slugify(b.displayName);
      let slug = base.length >= 3 ? base : base + '-biz';
      for (let i = 2; (await t.query('select 1 from businesses where slug = $1', [slug])).rowCount; i++) slug = `${base}-${i}`;
      const r = await t.query(`insert into businesses(slug, legal_name, display_name, primary_industry_id, summary, services_text, offers_to_members, seeks_from_members, website,
        city, region, country, postal_code, service_area, service_scope, business_size, target_customers, partnership_preferences, referral_preferences, availability, qualifications, created_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) returning id, slug`,
        [slug, b.legalName, b.displayName, b.primaryIndustryId, b.summary ?? null, b.servicesText ?? null, b.offersToMembers ?? null, b.seeksFromMembers ?? null, b.website ?? null,
          b.city ?? null, b.region ?? null, b.country, b.postalCode ?? null, b.serviceArea ?? null, b.serviceScope, b.businessSize ?? null, b.targetCustomers ?? null,
          b.partnershipPreferences ?? null, b.referralPreferences ?? null, b.availability ?? null, b.qualifications ?? null, a.userId]);
      const id = r.rows[0].id as string;
      await t.query(`insert into business_members(business_id, user_id, role) values ($1,$2,'owner')`, [id, a.userId]);
      const inds = [...new Set([b.primaryIndustryId, ...b.industryIds])];
      for (const ind of inds) await t.query('insert into business_industries(business_id, industry_id, trades) values ($1,$2,$3)', [id, ind, ind === b.primaryIndustryId ? b.trades : []]);
      await audit(t, { actor: a.userId, action: 'business.create', targetType: 'business', targetId: id, businessId: id });
      return r.rows[0];
    });
    return reply.code(201).send(out);
  });

  app.patch('/:id', { schema: { tags: ['businesses'], params: z.object({ id: z.string().uuid() }), body: bizPatch } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.id, ['owner', 'manager']);
      const sets: string[] = []; const vals: unknown[] = [req.params.id];
      for (const [k, v] of Object.entries(req.body)) { const col = COLS[k]; if (col && v !== undefined) { vals.push(v); sets.push(`${col} = $${vals.length}`); } }
      if (sets.length) await t.query(`update businesses set ${sets.join(', ')} where id = $1`, vals);
      if (req.body.industryIds || req.body.trades) {
        const cur = (await t.query('select primary_industry_id from businesses where id = $1', [req.params.id])).rows[0].primary_industry_id;
        if (req.body.industryIds) {
          await t.query('delete from business_industries where business_id = $1 and not (industry_id = any($2::int[]))', [req.params.id, [cur, ...req.body.industryIds]]);
          for (const ind of new Set([cur, ...req.body.industryIds])) await t.query('insert into business_industries(business_id, industry_id) values ($1,$2) on conflict do nothing', [req.params.id, ind]);
        }
        if (req.body.trades) await t.query('update business_industries set trades = $3 where business_id = $1 and industry_id = $2', [req.params.id, cur, req.body.trades]);
      }
      await audit(t, { actor: a.userId, action: 'business.update', targetType: 'business', targetId: req.params.id, businessId: req.params.id, detail: { fields: Object.keys(req.body) } });
    });
    return { ok: true };
  });

  // Directory search. Only businesses with an active membership appear; visitors see the same public fields as members.
  app.get('/', { schema: { tags: ['businesses'], querystring: z.object({ q: z.string().max(120).optional(), industryId: z.coerce.number().int().optional(),
    city: z.string().max(80).optional(), scope: z.enum(['local', 'regional', 'national', 'international']).optional(), verifiedOnly: z.coerce.boolean().default(false),
    limit: z.coerce.number().int().min(1).max(50).default(24), cursor: z.string().max(200).optional(), sort: z.enum(['name', 'shares']).default('name') }) } }, async (req) => {
    const q = req.query;
    // RR-160 (LP-0022): sort=shares (with an industry) puts the members who gave the most shares this Central month first, counted as on
    // the Share Scoreboard (recorded shares plus reposts and quotes of another member's post); ties and members with none follow by name.
    // Paging then uses an offset cursor "o:<n>".
    if (q.sort === 'shares') {
      if (!q.industryId) throw bad('industry_required', 'Choose an industry to sort by shares.');
      if (q.cursor && !/^o:\d{1,6}$/.test(q.cursor)) throw bad('bad_cursor', 'This page link is out of date.');
      const m = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' }).format(new Date()) + '-01';
      return app.db.tx(req.ctx(), async t => {
        const full = await fullAccess(t);
        const off = full && q.cursor ? Number(q.cursor.slice(2)) : 0;
        const limit = full ? q.limit : Math.min(q.limit, VISITOR_PREVIEW.members);
        const where = [`b.status = 'active'`, `app.biz_listed(b.id)`, `exists (select 1 from business_industries bi join industries i on i.id = bi.industry_id where bi.business_id = b.id and (i.id = $2 or i.parent_id = $2))`];
        const vals: unknown[] = [m, q.industryId];
        if (q.q) { vals.push(q.q); where.push(`(b.search @@ websearch_to_tsquery('simple', $${vals.length}) or b.display_name % $${vals.length})`); }
        if (q.city) { vals.push('%' + q.city + '%'); where.push(`(b.city ilike $${vals.length} or b.service_area ilike $${vals.length})`); }
        if (q.scope) { vals.push(q.scope); where.push(`b.service_scope = $${vals.length}`); }
        if (q.verifiedOnly) where.push(`app.business_verification_state(b.id) = 'verified'`);
        vals.push(limit + 1); const lim = vals.length; vals.push(off);
        const r = await t.query(`with given as (
            select business_id from app.month_shares_given($1::date)
          ), g as (select business_id, count(*)::int n from given group by business_id)
          select b.*, app.business_verification_state(b.id) effective_verification, coalesce(g.n, 0) shares_given from businesses b left join g on g.business_id = b.id where ${where.join(' and ')}
          order by coalesce(g.n, 0) desc, b.display_name, b.id limit $${lim} offset $${vals.length}`, vals);
        const rows = r.rows.slice(0, limit); const more = r.rows.length > limit;
        return { sort: 'shares', month: m.slice(0, 7), businesses: rows.map(b => ({ ...publicBusiness(b), sharesGiven: b.shares_given })),
          nextCursor: full && more ? `o:${off + limit}` : null, preview: full ? null : { limit, more } };
      });
    }
    return app.db.tx(req.ctx(), async t => {
      const full = await fullAccess(t);
      const limit = full ? q.limit : Math.min(q.limit, VISITOR_PREVIEW.members);
      const where = [`b.status = 'active'`, `app.biz_listed(b.id)`];
      const vals: unknown[] = [];
      if (q.q) { vals.push(q.q); where.push(`(b.search @@ websearch_to_tsquery('simple', $${vals.length}) or b.display_name % $${vals.length})`); }
      if (q.industryId) { vals.push(q.industryId); where.push(`exists (select 1 from business_industries bi join industries i on i.id = bi.industry_id where bi.business_id = b.id and (i.id = $${vals.length} or i.parent_id = $${vals.length}))`); }
      if (q.city) { vals.push('%' + q.city + '%'); where.push(`(b.city ilike $${vals.length} or b.service_area ilike $${vals.length})`); }
      if (q.scope) { vals.push(q.scope); where.push(`b.service_scope = $${vals.length}`); }
      if (q.verifiedOnly) where.push(`app.business_verification_state(b.id) = 'verified'`);
      if (q.cursor && full) { vals.push(q.cursor); where.push(`b.display_name || '|' || b.id > $${vals.length}`); }
      vals.push(limit + 1);
      const r = await t.query(`select b.*, app.business_verification_state(b.id) effective_verification from businesses b where ${where.join(' and ')} order by b.display_name || '|' || b.id limit $${vals.length}`, vals);
      const rows = r.rows.slice(0, limit); const more = r.rows.length > limit;
      return { businesses: rows.map(publicBusiness), nextCursor: full && more ? `${rows.at(-1)!.display_name}|${rows.at(-1)!.id}` : null, preview: full ? null : { limit, more } };
    });
  });

  app.get('/by-slug/:slug', { schema: { tags: ['businesses'], params: z.object({ slug: z.string().max(80) }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const b = (await t.query(`select b.*, app.business_verification_state(b.id) effective_verification from businesses b where b.slug = $1 and (app.biz_listed(b.id) or app.in_biz(b.id))`, [req.params.slug])).rows[0];
      if (!b) throw notFound('business');
      const inds = (await t.query('select bi.industry_id, bi.trades, i.slug, i.name_en, i.name_es from business_industries bi join industries i on i.id = bi.industry_id where bi.business_id = $1', [b.id])).rows;
      // RR-188: the Incubator graduate badge on the member page.
      const grad = (await t.query('select app.incubator_graduate($1) g', [b.id])).rows[0].g;
      return { business: { ...publicBusiness(b), incubatorGraduate: !!grad }, verifiedCredentials: await publicCredentialBadges(t, b.id),
        // Click test P2-W01: approved testimonials show on the member page even before the business publishes its showcase page.
        testimonials: (await t.query(`select id, giver_name, relationship, material_connection, body, received_at from testimonials where business_id = $1 and status = 'approved' order by received_at desc nulls last, created_at desc limit 50`, [b.id])).rows
          .map(x => ({ id: x.id, name: x.giver_name, relationship: x.relationship, materialConnection: x.material_connection, body: x.body, receivedAt: x.received_at })), industries: inds.map(i => ({ id: i.industry_id, slug: i.slug, nameEn: i.name_en, nameEs: i.name_es, trades: i.trades })) };
    });
  });

  // RR-161 (LP-0028): Featured by on a member page. The people of other listed member businesses who posted about this business: a recorded
  // share featuring it, or a repost or quote of its published post. First name and business only, newest first, each person once.
  // RR-173 (LP-0024): member page cards. Podcast clip: show name, episode title, length and link. Event photos: photo link, event name and date.
  const cardOut = (c: any) => ({ id: c.id, kind: c.kind, title: c.title, url: c.url, showName: c.show_name, lengthSeconds: c.length_seconds,
    eventDate: c.event_date ? (c.event_date instanceof Date ? c.event_date.toISOString().slice(0, 10) : String(c.event_date).slice(0, 10)) : null });
  app.get('/:id/page-cards', { schema: { tags: ['businesses'], params: z.object({ id: z.string().uuid() }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const ok = (await t.query(`select 1 from businesses where id = $1 and (app.biz_listed(id) or app.in_biz(id))`, [req.params.id])).rowCount;
    if (!ok) throw notFound('business');
    const r = (await t.query(`select * from page_cards where business_id = $1 order by kind, coalesce(event_date, created_at::date) desc, created_at desc`, [req.params.id])).rows;
    return { podcasts: r.filter(c => c.kind === 'podcast').map(cardOut), eventPhotos: r.filter(c => c.kind === 'event_photos').map(cardOut) };
  }));
  const cardUrl = z.string().trim().max(500).regex(/^https:\/\//, 'Links must start with https://');
  app.post('/:id/page-cards', { schema: { tags: ['businesses'], params: z.object({ id: z.string().uuid() }), body: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('podcast'), title: z.string().trim().min(2).max(160), showName: z.string().trim().min(2).max(120), url: cardUrl,
      minutes: z.number().int().min(0).max(600), seconds: z.number().int().min(0).max(59).default(0) }),
    z.object({ kind: z.literal('event_photos'), title: z.string().trim().min(2).max(160), url: cardUrl, eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  ]) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.id, ['owner', 'manager']);
      const n = (await t.query('select count(*)::int n from page_cards where business_id = $1 and kind = $2', [req.params.id, b.kind])).rows[0].n;
      if (n >= 6) throw bad('too_many_cards', 'A member page holds up to six cards of each kind. Remove one first.');
      if (b.kind === 'podcast') {
        const len = b.minutes * 60 + b.seconds;
        if (len < 1) throw bad('length_required', 'Give the clip length.');
        return (await t.query(`insert into page_cards(business_id, kind, title, url, show_name, length_seconds, created_by) values ($1,'podcast',$2,$3,$4,$5,$6) returning *`, [req.params.id, b.title, b.url, b.showName, len, a.userId])).rows[0];
      }
      if (b.eventDate > new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })) throw bad('event_date_future', 'Event photos are for events that already happened.');
      return (await t.query(`insert into page_cards(business_id, kind, title, url, event_date, created_by) values ($1,'event_photos',$2,$3,$4,$5) returning *`, [req.params.id, b.title, b.url, b.eventDate, a.userId])).rows[0];
    });
    return reply.code(201).send({ card: cardOut(out) });
  });
  app.delete('/:id/page-cards/:cardId', { schema: { tags: ['businesses'], params: z.object({ id: z.string().uuid(), cardId: z.string().uuid() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.id, ['owner', 'manager']);
      const r = await t.query('delete from page_cards where id = $1 and business_id = $2', [req.params.cardId, req.params.id]);
      if (!r.rowCount) throw notFound('card');
      return { removed: true };
    });
  });
  app.get('/:id/featured-by', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { tags: ['businesses'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const assoc = req.association?.id; if (!assoc) throw notFound('association');
    return app.db.system(async t => {
      const ok = (await t.query(`select 1 from businesses where id = $1 and association_id = $2 and status = 'active' and app.biz_listed(id)`, [req.params.id, assoc])).rowCount;
      if (!ok) throw notFound('business');
      const r = await t.query(`with f as (
          select s.user_id, s.business_id, s.created_at at from shares s where s.featured_business_id = $1
          union all
          select p.author_user_id, p.business_id, p.published_at from posts p join posts o on o.id = coalesce(p.repost_of, p.quote_of)
          where o.business_id = $1 and o.status = 'published' and p.status = 'published' and p.business_id is not null and p.business_id <> $1
        ), latest as (
          select distinct on (f.user_id) f.user_id, f.business_id, f.at from f
          join businesses b on b.id = f.business_id and b.status = 'active' and app.biz_listed(b.id)
          where f.business_id <> $1 order by f.user_id, f.at desc
        )
        select split_part(trim(u.display_name), ' ', 1) first_name, b.display_name biz, b.slug, l.at, count(*) over ()::int total
        from latest l join users u on u.id = l.user_id join businesses b on b.id = l.business_id order by l.at desc, u.id limit 8`, [req.params.id]);
      return { total: r.rows[0]?.total ?? 0, people: r.rows.map(x => ({ firstName: x.first_name, business: { name: x.biz, slug: x.slug } })) };
    });
  });

  // RR-87: a listed member business by id (the public fields only), for Invite to collaborate.
  app.get('/:id', { schema: { tags: ['businesses'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const b = (await t.query(`select b.*, app.business_verification_state(b.id) effective_verification from businesses b where b.id = $1 and (app.biz_listed(b.id) or app.in_biz(b.id))`, [req.params.id])).rows[0];
      if (!b) throw notFound('business');
      return { business: publicBusiness(b) };
    });
  });

  // RR-163 (LP-0042): owners and managers set the four social handles in one save. A handle left out is cleared.
  app.put('/:id/social-handles', { schema: { tags: ['businesses'], params: z.object({ id: z.string().uuid() }), body: z.object({
    instagram: handle(HANDLE_RULES.instagram, 'Instagram'), facebook: handle(HANDLE_RULES.facebook, 'Facebook'),
    linkedin: handle(HANDLE_RULES.linkedin, 'LinkedIn'), tiktok: handle(HANDLE_RULES.tiktok, 'TikTok') }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.id, ['owner', 'manager']);
      const b = req.body;
      const r = (await t.query(`update businesses set instagram_handle = $2, facebook_handle = $3, linkedin_handle = $4, tiktok_handle = $5 where id = $1 returning *`,
        [req.params.id, b.instagram || null, b.facebook || null, b.linkedin || null, b.tiktok || null])).rows[0];
      return { socialHandles: socialHandles(r) };
    });
  });

  // RR-83 (S25-0449): the business team and each person's role, for the team panel on My Profile.
  app.get('/:id/team', { schema: { tags: ['businesses'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const me = (await t.query(`select role from business_members where business_id = $1 and user_id = $2 and status = 'active'`, [req.params.id, a.userId])).rows[0];
      if (!me) throw notFound('business');
      const r = await t.query(`select bm.user_id, bm.role, p.display_name from business_members bm left join public_people p on p.id = bm.user_id
        where bm.business_id = $1 and bm.status = 'active' order by case bm.role when 'owner' then 0 when 'manager' then 1 when 'sales_rep' then 2 when 'assistant' then 3 else 4 end, p.display_name`, [req.params.id]);
      return { myRole: me.role, team: r.rows.map(x => ({ userId: x.user_id, name: x.display_name ?? 'Member', role: x.role, me: x.user_id === a.userId })) };
    });
  });

  app.post('/:id/team', { schema: { tags: ['businesses'], params: z.object({ id: z.string().uuid() }),
    body: z.object({ email: z.string().email(), role: z.enum(['manager', 'sales_rep', 'assistant']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.id, ['owner']);
      const u = (await app.db.app.query('select * from app.login_lookup($1)', [req.body.email.toLowerCase()])).rows[0];
      if (!u) throw notFound('account with that email');
      await t.query(`insert into business_members(business_id, user_id, role) values ($1,$2,$3) on conflict (business_id, user_id) do update set role = excluded.role, status = 'active'`, [req.params.id, u.id, req.body.role]);
      await audit(t, { actor: a.userId, action: 'business.team_add', targetType: 'user', targetId: u.id, businessId: req.params.id, detail: { role: req.body.role } });
      return { ok: true };
    });
  });

  app.delete('/:id/team/:userId', { schema: { tags: ['businesses'], params: z.object({ id: z.string().uuid(), userId: z.string().uuid() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.id, ['owner']);
      if (req.params.userId === a.userId) throw bad('owner_cannot_remove_self');
      await t.query(`update business_members set status = 'removed' where business_id = $1 and user_id = $2`, [req.params.id, req.params.userId]);
      await audit(t, { actor: a.userId, action: 'business.team_remove', targetType: 'user', targetId: req.params.userId, businessId: req.params.id });
      return { ok: true };
    });
  });
};
