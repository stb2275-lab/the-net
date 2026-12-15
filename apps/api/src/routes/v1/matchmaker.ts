import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { notFound } from '../../lib/errors.js';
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
    kind: z.enum(SOURCE_KINDS), id: uuid, refine: z.string().max(300).optional(), limit: z.coerce.number().int().min(1).max(40).default(20) }) } }, async (req) => {
    const q = req.query; const viewer = req.auth?.userId ?? null;
    const refine = [...new Set((q.refine ?? '').split(',').map(s => s.trim()).filter((s): s is Refine => (REFINE as readonly string[]).includes(s)))];
    return app.db.tx(req.ctx(), async t => {
      const seed = await loadSeed(t, q.kind, q.id);
      const terms = seedTerms(seed.text);
      const params: unknown[] = [seed.businessId, seed.industryIds, seed.city, terms, viewer];
      const named = (sql: string) => sql.replace(/\$city/g, '$3').replace(/\$inds/g, '$2').replace(/\$terms/g, '$4');
      const where = [`app.biz_listed(b.id)`, `($1::uuid is null or b.id <> $1)`,
        `($5::uuid is null or not exists (select 1 from business_members bm where bm.business_id = b.id and bm.user_id = $5 and bm.status = 'active'))`,
        named(`(${REFINE_SQL.industry} or (cardinality($terms::text[]) > 0 and b.search @@ to_tsquery('simple', array_to_string($terms::text[], ' | '))) or ($city::text is not null and lower(b.city) = lower($city)))`),
        ...refine.map(r => named(REFINE_SQL[r]))];
      const rows = (await t.query(`select b.id, b.display_name, b.slug, b.city, b.region, b.service_scope, b.verification_status, b.partnership_preferences,
          i.name_en industry, i.name_es industry_es,
          ${named(REFINE_SQL.industry)} as same_industry,
          ($3::text is not null and lower(b.city) = lower($3)) as same_city,
          case when cardinality($4::text[]) > 0 then ts_rank(b.search, to_tsquery('simple', array_to_string($4::text[], ' | '))) else 0 end as text_rank,
          lower(concat_ws(' ', b.display_name, b.services_text, b.summary, b.offers_to_members, b.qualifications)) as hay,
          ${named(REFINE_SQL.customer)} as wants_this,
          (select st.name from sponsor_applications sa join sponsor_tiers st on st.id = sa.tier_id where sa.business_id = b.id and sa.status = 'approved'
             and (sa.starts_on is null or sa.starts_on <= current_date) and (sa.ends_on is null or sa.ends_on >= current_date) order by st.rank limit 1) as sponsor_tier
        from businesses b left join industries i on i.id = b.primary_industry_id
        where ${where.map(w => `(${w})`).join(' and ')} limit 400`, params)).rows;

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
        return { businessId: r.id as string, name: r.display_name as string, slug: r.slug as string, city: r.city, region: r.region, industry: r.industry, industryEs: r.industry_es,
          verified: r.verification_status === 'verified', sponsored: r.sponsor_tier ? { label: `Sponsor, ${r.sponsor_tier}`, affectsRank: false } : null,
          score: Math.round(score * 100) / 100, reasons };
      }).filter(m => m.score > 0).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, q.limit);

      if (viewer) await t.query(`insert into match_searches(user_id, source_kind, source_id, refine, result_business_ids) values ($1,$2,$3,$4,$5)`,
        [viewer, q.kind, q.id, refine, scored.map(m => m.businessId)]);

      return {
        source: { kind: q.kind, id: q.id, label: seed.label, businessId: seed.businessId },
        refine, terms,
        matches: scored.map(m => ({ ...m, actions: {
          view: `/m/${m.slug}`,
          requestIntroduction: viewer ? `/portal/introductions?to=${m.businessId}` : null,
          sendMessage: viewer ? `/portal/messages?biz=${m.businessId}` : null,
          requestQuote: viewer ? `/portal/network?tab=quotes&to=${m.businessId}` : null,
          saveBusiness: viewer ? { method: 'POST', path: '/v1/ecosystem/saved', body: { kind: 'business', refId: m.businessId } } : null,
          createReferral: viewer ? `/portal/referrals?tab=new&to=${m.businessId}` : null,
          inviteToCollaborate: viewer ? `/portal/network?tab=meetings&to=${m.businessId}` : null,
        } })),
        message: scored.length ? null : 'No verified match was found in THE NET member directory.',
        external: { available: false, note: 'External business discovery is not connected. Every result here is a THE NET member.' },
      };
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
