import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import type { Tx } from '../../db.js';

// Find Me Someone Like This (S25 07).
// Searches the approved member directory only. Every match comes with the reasons it was chosen.
// Matching combines structured filters (industry, location, service scope, listings, verification) with full-text matching
// over the services, summary, offers and needs each business wrote. Sponsorship never changes the score; a current sponsor is labeled.
// Nothing private is returned: contact details stay behind the introduction, message and referral flows, which need consent.

const uuid = z.string().uuid();
export const SOURCE_KINDS = ['post', 'business', 'listing', 'spotlight', 'event'] as const;
export const REFINE = ['local', 'national', 'industry', 'product', 'service', 'partnership', 'supplier', 'vendor', 'subcontractor', 'professional_services', 'customer'] as const;
type Refine = typeof REFINE[number];
export const SIZES = ['solo', '2_10', '11_50', '51_200', '201_plus'] as const;

const STOP = new Set(('the and for with that this from your our you are was were have has had will can not but all any about into over more most such than then them they their there these those '
  + 'what when where which while who whom why how also just very each other some only own same so too out off per via its it’s it\'s we us my me be been being do does did done '
  + 'los las el la de del y en con para por una uno que sus nuestro nuestra business businesses company services service members member network thenet').split(/\s+/));

export function seedTerms(text: string, max = 14) {
  const counts = new Map<string, number>();
  for (const w of text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{4,}/gu) ?? []) {
    if (STOP.has(w) || /^\d+$/.test(w)) continue;
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([w]) => w);
}

type Seed = { label: string; businessId: string | null; industryIds: number[]; city: string | null; text: string };

async function loadSeed(t: Tx, kind: typeof SOURCE_KINDS[number], id: string): Promise<Seed> {
  const bizSeed = async (bid: string | null, extra: string, label: string | null) => {
    if (!bid) return { label: label ?? 'This post', businessId: null, industryIds: [], city: null, text: extra };
    const b = (await t.query(`select id, display_name, city, primary_industry_id, services_text, summary, offers_to_members, qualifications from businesses where id = $1 and app.biz_listed(id)`, [bid])).rows[0];
    if (!b) throw notFound('business');
    const inds = (await t.query('select industry_id from business_industries where business_id = $1', [bid])).rows.map(r => r.industry_id as number);
    return { label: label ?? b.display_name, businessId: b.id, industryIds: [...new Set([b.primary_industry_id, ...inds].filter((x): x is number => x != null))], city: b.city,
      text: [extra, b.services_text, b.summary, b.offers_to_members, b.qualifications].filter(Boolean).join(' ') };
  };
  if (kind === 'business') return bizSeed(id, '', null);
  if (kind === 'post') {
    const p = (await t.query(`select business_id, body, industry_id, city from posts where id = $1 and status = 'published'`, [id])).rows[0];
    if (!p) throw notFound('post');
    const s = await bizSeed(p.business_id, p.body, p.business_id ? null : 'This post');
    if (!s.industryIds.length && p.industry_id) s.industryIds = [p.industry_id];
    s.city = s.city ?? p.city;
    return s;
  }
  if (kind === 'listing') {
    const l = (await t.query(`select business_id, name, category, description from listings where id = $1`, [id])).rows[0];
    if (!l) throw notFound('listing');
    return bizSeed(l.business_id, [l.name, l.name, l.category, l.description].filter(Boolean).join(' '), l.name);
  }
  if (kind === 'spotlight') {
    const f = (await t.query(`select business_id, headline from spotlight_features where id = $1`, [id])).rows[0];
    if (!f) throw notFound('spotlight');
    return bizSeed(f.business_id, f.headline, null);
  }
  const e = (await t.query(`select organizer_business_id from events where id = $1`, [id])).rows[0];
  if (!e) throw notFound('event');
  return bizSeed(e.organizer_business_id, '', null);
}

const REFINE_SQL: Record<Refine, string> = {
  local: `($city::text is not null and (lower(b.city) = lower($city) or b.service_area ilike '%' || $city || '%'))`,
  national: `b.service_scope in ('national','international')`,
  industry: `(b.primary_industry_id = any($inds) or exists (select 1 from business_industries bi where bi.business_id = b.id and bi.industry_id = any($inds)))`,
  product: `exists (select 1 from listings l where l.business_id = b.id and l.kind in ('physical','digital','subscription') and l.availability <> 'unavailable')`,
  service: `(exists (select 1 from listings l where l.business_id = b.id and l.kind in ('service','consultation','custom_quote')) or coalesce(b.services_text,'') <> '')`,
  partnership: `coalesce(b.partnership_preferences,'') <> ''`,
  supplier: `concat_ws(' ', b.services_text, b.summary, b.offers_to_members, b.partnership_preferences) ~* '(supplier|supply|supplies|wholesale|distribut|proveedor|suministro)'`,
  vendor: `concat_ws(' ', b.services_text, b.summary, b.offers_to_members, b.partnership_preferences) ~* '(vendor|vendedor)'`,
  subcontractor: `concat_ws(' ', b.services_text, b.summary, b.offers_to_members, b.partnership_preferences, b.qualifications) ~* '(subcontract|subcontrat)'`,
  professional_services: `(i.slug ~* 'professional' or i.name_en ~* 'professional' or concat_ws(' ', b.services_text, b.summary) ~* '(professional services|servicios profesionales|consult|accounting|legal|insurance)')`,
  customer: `(cardinality($terms::text[]) > 0 and to_tsvector('simple', concat_ws(' ', b.seeks_from_members, b.target_customers)) @@ to_tsquery('simple', array_to_string($terms::text[], ' | ')))`,
};

export const matchmakerRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/like-this', { config: { rateLimit: { max: 60, timeWindow: '1 hour' } }, schema: { tags: ['matchmaker'], querystring: z.object({
    kind: z.enum(SOURCE_KINDS), id: uuid, refine: z.string().max(300).optional(), limit: z.coerce.number().int().min(1).max(40).default(20),
    // RR-87 (S25-0233, S25-0236, S25-0237): business size, referral preferences and availability. A business that has not set one only shows when that filter is any.
    size: z.enum(['any', ...SIZES]).default('any'), wants: z.string().trim().max(100).optional(), availability: z.enum(['any', 'open', 'open_or_limited']).default('any'),
    // RR-94 (S25-0230, S25-0231, S25-0232): service territory, business capabilities and professional qualifications as their own filters.
    territory: z.string().trim().max(100).optional(), capability: z.string().trim().max(100).optional(), qualification: z.string().trim().max(100).optional() }) } }, async (req) => {
    const q = req.query; const viewer = req.auth?.userId ?? null;
    const refine = [...new Set((q.refine ?? '').split(',').map(s => s.trim()).filter((s): s is Refine => (REFINE as readonly string[]).includes(s)))];
    return app.db.tx(req.ctx(), async t => {
      const seed = await loadSeed(t, q.kind, q.id);
      const terms = seedTerms(seed.text);
      const params: unknown[] = [seed.businessId, seed.industryIds, seed.city, terms, viewer];
      const named = (sql: string) => sql.replace(/\$city/g, '$3').replace(/\$inds/g, '$2').replace(/\$terms/g, '$4');
      // RR-63: a business that turned off matchmaking discovery is never suggested.
      const where = [`app.biz_listed(b.id)`, `b.match_discovery_enabled`, `($1::uuid is null or b.id <> $1)`,
        `($5::uuid is null or not exists (select 1 from business_members bm where bm.business_id = b.id and bm.user_id = $5 and bm.status = 'active'))`,
        named(`(${REFINE_SQL.industry} or (cardinality($terms::text[]) > 0 and b.search @@ to_tsquery('simple', array_to_string($terms::text[], ' | '))) or ($city::text is not null and lower(b.city) = lower($city)))`),
        ...refine.map(r => named(REFINE_SQL[r]))];
      if (q.size !== 'any') { params.push(q.size); where.push(`b.business_size = $${params.length}`); }
      if (q.availability !== 'any') where.push(q.availability === 'open' ? `b.availability_status = 'open'` : `b.availability_status in ('open', 'limited')`);
      const wantTerms = seedTerms(q.wants ?? '', 6);
      if (q.wants && !wantTerms.length) wantTerms.push(...(q.wants.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).slice(0, 6));
      if (wantTerms.length) { params.push(wantTerms); where.push(`(select bool_and(lower(coalesce(b.referral_preferences, '')) like '%' || w || '%') from unnest($${params.length}::text[]) w)`); }
      // Every word typed must appear. Territory reads city, region and service area; a business serving customers nationally or internationally
      // covers any territory. Capability reads services, summary, offers to members and the business's own listings. Qualification reads qualifications.
      const words = (v?: string) => [...new Set((v ?? '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])].filter(w => !STOP.has(w)).slice(0, 6);
      const allIn = (hay: string, ws: string[]) => { params.push(ws); return `(select bool_and(${hay} like '%' || w || '%') from unnest($${params.length}::text[]) w)`; };
      const terrW = words(q.territory), capW = words(q.capability), qualW = words(q.qualification);
      const CAP_HAY = `lower(concat_ws(' ', b.services_text, b.summary, b.offers_to_members, (select string_agg(concat_ws(' ', l.name, l.category, l.description), ' ') from listings l where l.business_id = b.id and l.status = 'published')))`;
      if (terrW.length) where.push(`(b.service_scope in ('national', 'international') or ${allIn(`lower(concat_ws(' ', b.city, b.region, b.service_area))`, terrW)})`);
      if (capW.length) where.push(allIn(CAP_HAY, capW));
      if (qualW.length) where.push(allIn(`lower(coalesce(b.qualifications, ''))`, qualW));
      const rows = (await t.query(`select b.id, b.display_name, b.slug, b.city, b.region, b.service_scope, app.business_verification_state(b.id) verification_status, b.partnership_preferences, b.business_size, b.availability_status, b.referral_preferences,
          b.service_area, b.qualifications,
          i.name_en industry, i.name_es industry_es,
          ${named(REFINE_SQL.industry)} as same_industry,
          ($3::text is not null and lower(b.city) = lower($3)) as same_city,
          case when cardinality($4::text[]) > 0 then ts_rank(b.search, to_tsquery('simple', array_to_string($4::text[], ' | '))) else 0 end as text_rank,
          lower(concat_ws(' ', b.display_name, b.services_text, b.summary, b.offers_to_members, b.qualifications)) as hay,
          ${named(REFINE_SQL.customer)} as wants_this,
          (select cs.tier from app.current_sponsor_rows() cs where cs.business_id = b.id order by cs.rank limit 1) as sponsor_tier
        from businesses b left join industries i on i.id = b.primary_industry_id
        where ${where.map(w => `(${w})`).join(' and ')} order by text_rank desc, same_industry desc, same_city desc, b.id limit 400`, params)).rows;

      const scored = rows.map(r => {
        const hits = terms.filter(w => r.hay.includes(w));
        const reasons: string[] = [];
        let score = 0;
        if (r.same_industry) { score += 3; reasons.push(r.industry ? `Same industry: ${r.industry}` : 'Same industry'); }
        if (hits.length) { score += Math.min(4, hits.length) + Number(r.text_rank) * 10; reasons.push(`Offers similar work: ${hits.slice(0, 5).join(', ')}`); }
        if (r.same_city) { score += 1.5; reasons.push(`Same city: ${r.city}`); }
        if (r.wants_this) { score += 1; reasons.push('Says it is looking for what this business offers'); }
        if (['national', 'international'].includes(r.service_scope)) reasons.push(r.service_scope === 'national' ? 'Serves customers nationally' : 'Serves customers internationally');
        if (r.partnership_preferences) reasons.push('Open to partnerships');
        if (r.verification_status === 'verified') { score += 0.5; reasons.push('Verified business information'); }
        if (terrW.length) { score += 1; reasons.push(['national', 'international'].includes(r.service_scope) ? `Covers ${q.territory} (serves customers ${r.service_scope}ly)` : `Serves ${q.territory}`); }
        if (capW.length) { score += 1; reasons.push(`Lists the capability: ${q.capability}`); }
        if (qualW.length) { score += 1; reasons.push(`Lists the qualification: ${q.qualification}`); }
        return { businessId: r.id as string, name: r.display_name as string, slug: r.slug as string, city: r.city, region: r.region, industry: r.industry, industryEs: r.industry_es,
          verified: r.verification_status === 'verified', sponsored: r.sponsor_tier ? { label: `Sponsor, ${r.sponsor_tier}`, affectsRank: false } : null,
          score: Math.round(score * 100) / 100, reasons,
          businessSize: r.business_size ?? null, availability: r.availability_status ?? null, referralsWanted: r.referral_preferences ?? null,
          serviceArea: r.service_area ?? null, serviceScope: r.service_scope, qualifications: r.qualifications ?? null };
      }).filter(m => m.score > 0).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, q.limit);

      if (viewer) await t.query(`insert into match_searches(user_id, source_kind, source_id, refine, result_business_ids) values ($1,$2,$3,$4,$5)`,
        [viewer, q.kind, q.id, refine, scored.map(m => m.businessId)]);

      return {
        source: { kind: q.kind, id: q.id, label: seed.label, businessId: seed.businessId },
        refine, terms, filters: { size: q.size, wants: q.wants ?? null, availability: q.availability, territory: q.territory || null, capability: q.capability || null, qualification: q.qualification || null },
        matches: scored.map(m => ({ ...m, actions: {
          view: `/m/${m.slug}`,
          requestIntroduction: viewer ? `/portal/introductions?to=${m.businessId}` : null,
          sendMessage: viewer ? `/portal/messages?biz=${m.businessId}` : null,
          requestQuote: viewer ? `/portal/network?tab=quotes&to=${m.businessId}` : null,
          saveBusiness: viewer ? { method: 'POST', path: '/v1/ecosystem/saved', body: { kind: 'business', refId: m.businessId } } : null,
          createReferral: viewer ? `/portal/referrals?tab=new&to=${m.businessId}` : null,
          inviteToCollaborate: viewer ? `/portal/rooms?invite=${m.businessId}` : null,
          addToCrm: viewer ? { method: 'POST', path: '/v1/matchmaker/to-crm', body: { matchBusinessId: m.businessId } } : null,
        } })),
        message: scored.length ? null : 'No verified match was found in THE NET member directory.',
        external: { available: false, note: 'External business discovery is not connected. Every result here is a THE NET member.' },
      };
    });
  });

  // RR-81 (S25-0408): a business found through Find me someone like this goes into the member's own CRM as a lead
  // (source matchmaker), linked to the member business. No email or phone is copied; an existing contact for that business is reused.
  app.post('/to-crm', { schema: { tags: ['matchmaker'], body: z.object({ matchBusinessId: uuid, businessId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const mine = (await t.query(`select business_id from business_members where user_id = $1 and status = 'active' and role in ('owner','manager','sales_rep')
          and ($2::uuid is null or business_id = $2) order by (role = 'owner') desc, business_id limit 1`, [a.userId, b.businessId ?? null])).rows[0];
      if (!mine) throw forbidden('no_crm_business', 'Your account has no business CRM you can add contacts to.');
      if ((await t.query(`select 1 from business_members where user_id = $1 and business_id = $2 and status = 'active'`, [a.userId, b.matchBusinessId])).rowCount)
        throw bad('own_business', 'That business is already yours.');
      const m = (await t.query(`select id, display_name from businesses where id = $1 and app.biz_listed(id) and match_discovery_enabled`, [b.matchBusinessId])).rows[0];
      if (!m) throw notFound('business');
      const biz = mine.business_id as string;
      const found = (await t.query(`select id from crm_contacts where business_id = $1 and linked_business_id = $2 and archived_at is null and merged_into is null order by created_at limit 1`, [biz, m.id])).rows[0];
      if (found) return { contactId: found.id, existing: true, link: `/portal/crm?contact=${found.id}` };
      const c = (await t.query(`insert into crm_contacts(business_id, first_name, source, source_detail, linked_business_id, owner_user_id, created_by)
        values ($1,$2,'matchmaker','Find me someone like this',$3,$4,$4) returning id`, [biz, String(m.display_name).slice(0, 80), m.id, a.userId])).rows[0];
      await t.query(`insert into crm_activities(business_id, contact_id, kind, body, actor_user_id, owner_user_id) values ($1,$2,'note',$3,$4,$4)`,
        [biz, c.id, `Added from Find me someone like this: ${m.display_name}`, a.userId]);
      await audit(t, { actor: a.userId, action: 'crm.contact.matchmaker', targetType: 'crm_contact', targetId: c.id, businessId: biz, detail: { matchBusinessId: m.id } });
      reply.code(201); return { contactId: c.id, existing: false, link: `/portal/crm?contact=${c.id}` };
    });
  });

  app.get('/searches', { schema: { tags: ['matchmaker'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`select id, source_kind, source_id, refine, cardinality(result_business_ids) n, created_at from match_searches where user_id = $1 order by created_at desc limit 50`, [a.userId])).rows;
      return { searches: r.map(x => ({ id: x.id, kind: x.source_kind, sourceId: x.source_id, refine: x.refine, results: x.n, createdAt: x.created_at })) };
    });
  });
};
