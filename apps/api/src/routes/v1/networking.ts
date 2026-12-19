import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireActiveMember, requireBizRole } from '../../lib/guard.js';
import type { Tx } from '../../db.js';

// RR-151 (C21-0127 networking dashboard, C21-0128 personalized weekly networking recommendations).
// Everything is read from the member business's own records under row level security: introductions it asked for, was asked to make or
// was introduced to, one-to-ones, referrals given and received, and collaboration rooms it is in. Nothing is estimated or scored by AI.
// Weeks start on Monday, Central time. The suggested businesses rotate each week among the listed businesses that fit, so the same
// business is not suggested every week; a business the member already deals with is never suggested.
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant'];
const CLOSED_REFERRAL = `('completed','declined','lost','withdrawn','payment_received')`;
const WON_REFERRAL = `('contract_executed','payment_received','completed')`;
const uuid = z.string().uuid();
export type RelType = 'customers' | 'suppliers' | 'subcontracting' | 'joint_marketing' | 'professional_services' | 'purchasing';
export const REL_TYPES: { key: RelType; label: string; rule: string }[] = [
  { key: 'customers', label: 'Potential customers', rule: 'Member businesses that say they are looking for what your business offers.' },
  { key: 'suppliers', label: 'Suppliers', rule: 'Member businesses that offer what your business says it is looking for.' },
  { key: 'subcontracting', label: 'Subcontracting', rule: 'Member businesses that say they give or take subcontract work, or that are in your industry and list their qualifications.' },
  { key: 'joint_marketing', label: 'Joint marketing', rule: 'Member businesses in a different industry that sell to the same customers you do.' },
  { key: 'professional_services', label: 'Professional services', rule: 'Member businesses that offer consulting, accounting, legal, insurance or other professional services.' },
  { key: 'purchasing', label: 'Business purchasing', rule: 'Member businesses with products or services listed that sell to other businesses.' },
];
const STOP = new Set(['with','that','this','from','your','their','they','have','will','what','when','about','more','also','into','other','some','than','them','then','there','these','those','very','just','like','make','help','work','need','looking','business','businesses','member','members','customers','company','companies','para','como','pero','todo','nuestro','nuestros','servicios','service','services']);
const relWords = (s: string) => [...new Set((s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter(w => !STOP.has(w)))].slice(0, 16);
const ds = (d: Date | string) => (typeof d === 'string' ? d : d.toISOString()).slice(0, 10);

// Every other business this business has dealt with: accepted introductions, one-to-ones (scheduled or held), referrals either way
// (not withdrawn) and shared collaboration rooms. One row per other business with the counts and the last contact.
const RELATIONS = `with x as (
    select case when r.business_id = $1 then r.target_business_id else r.business_id end other, 'intro' k, r.updated_at at_
      from intro_requests r where r.status = 'accepted' and $1 in (r.business_id, r.target_business_id)
    union all select case when o.business_id = $1 then o.partner_business_id else o.business_id end, 'meeting', coalesce(o.scheduled_at, o.updated_at)
      from one_to_ones o where o.status in ('accepted','completed') and $1 in (o.business_id, o.partner_business_id)
    union all select f.receiving_business_id, 'ref_sent', f.created_at from referrals f where f.referring_business_id = $1 and f.stage <> 'withdrawn'
    union all select f.referring_business_id, 'ref_received', f.created_at from referrals f where f.receiving_business_id = $1 and f.stage <> 'withdrawn'
    union all select m2.business_id, 'room', max(greatest(m1.joined_at, m2.joined_at)) from collab_room_members m1
      join collab_room_members m2 on m2.room_id = m1.room_id and m2.business_id is not null and m2.business_id <> $1
      join collab_rooms cr on cr.id = m1.room_id and cr.status = 'active'
      where m1.business_id = $1 group by m1.room_id, m2.business_id)
  select x.other, b.display_name, b.slug, max(x.at_) last_at,
    count(*) filter (where k = 'intro') intros, count(*) filter (where k = 'meeting') meetings,
    count(*) filter (where k = 'ref_sent') ref_sent, count(*) filter (where k = 'ref_received') ref_received,
    count(*) filter (where k = 'room') rooms
  from x join businesses b on b.id = x.other group by x.other, b.display_name, b.slug`;

async function introLists(t: Tx, biz: string) {
  const rows = (await t.query(`select r.id, r.status, r.created_at, r.business_id, r.target_business_id, r.connector_business_id,
      a.display_name requester, tb.display_name target, cb.display_name connector
    from intro_requests r join businesses a on a.id = r.business_id join businesses tb on tb.id = r.target_business_id left join businesses cb on cb.id = r.connector_business_id
    where r.status in ('requested','introduced') and $1 in (r.business_id, r.target_business_id, r.connector_business_id)
    order by r.created_at`, [biz])).rows;
  const view = (r: any, what: string, link: string) => ({ id: r.id, status: r.status, createdAt: r.created_at, requester: r.requester, target: r.target, connector: r.connector, what, link });
  const waitingOnYou = [], waitingOnOthers = [];
  for (const r of rows) {
    if (r.status === 'introduced' && r.target_business_id === biz) waitingOnYou.push(view(r, `${r.requester} was introduced to you. Accept or pass.`, '/portal/introductions?tab=mine'));
    else if (r.status === 'requested' && r.connector_business_id === biz) waitingOnYou.push(view(r, `${r.requester} asked you to introduce them to ${r.target}.`, '/portal/introductions?tab=make'));
    else if (r.business_id === biz) waitingOnOthers.push(view(r, r.status === 'introduced' ? `Waiting for ${r.target} to answer.` : `Waiting for ${r.connector ?? 'the membership office'} to introduce you to ${r.target}.`, '/portal/introductions?tab=mine'));
  }
  return { waitingOnYou, waitingOnOthers };
}

export const networkingRoutes: FastifyPluginAsyncZod = async (app) => {
  // C21-0127: one dashboard for pending introductions, active relationships, referrals and collaboration history.
  app.get('/overview', { schema: { tags: ['networking'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser(); const biz = req.query.businessId;
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, biz, ANY_ROLE);
      const introductions = await introLists(t, biz);
      const rel = (await t.query(`${RELATIONS} order by last_at desc nulls last, b.display_name limit 100`, [biz])).rows;
      const n = async (sql: string) => Number((await t.query(sql, [biz])).rows[0].n);
      const referrals = {
        sentOpen: await n(`select count(*) n from referrals where referring_business_id = $1 and stage not in ${CLOSED_REFERRAL}`),
        sentWon: await n(`select count(*) n from referrals where referring_business_id = $1 and stage in ${WON_REFERRAL}`),
        sentTotal: await n(`select count(*) n from referrals where referring_business_id = $1 and stage <> 'withdrawn'`),
        receivedOpen: await n(`select count(*) n from referrals where receiving_business_id = $1 and stage not in ${CLOSED_REFERRAL}`),
        receivedWon: await n(`select count(*) n from referrals where receiving_business_id = $1 and stage in ${WON_REFERRAL}`),
        receivedTotal: await n(`select count(*) n from referrals where receiving_business_id = $1 and stage <> 'withdrawn'`),
      };
      const rooms = (await t.query(`select r.id, r.name, r.kind, r.status, m.joined_at, (select count(distinct business_id) from collab_room_members x where x.room_id = r.id and x.business_id is not null) businesses
        from collab_room_members m join collab_rooms r on r.id = m.room_id where m.business_id = $1 order by m.joined_at desc limit 50`, [biz])).rows;
      const meetings = (await t.query(`select o.id, o.status, o.scheduled_at, case when o.business_id = $1 then pb.display_name else bb.display_name end other
        from one_to_ones o join businesses bb on bb.id = o.business_id join businesses pb on pb.id = o.partner_business_id
        where $1 in (o.business_id, o.partner_business_id) and o.status = 'completed' order by o.scheduled_at desc nulls last limit 20`, [biz])).rows;
      return {
        businessId: biz, introductions,
        relationships: rel.map(r => ({ businessId: r.other, name: r.display_name, slug: r.slug, lastContact: r.last_at, introductions: Number(r.intros), meetings: Number(r.meetings),
          referralsSent: Number(r.ref_sent), referralsReceived: Number(r.ref_received), rooms: Number(r.rooms) })),
        referrals,
        collaboration: {
          rooms: rooms.map(r => ({ id: r.id, name: r.name, kind: r.kind, status: r.status, joinedAt: r.joined_at, businesses: Number(r.businesses), link: `/portal/rooms?id=${r.id}` })),
          meetingsHeld: meetings.map(m => ({ id: m.id, with: m.other, at: m.scheduled_at })),
        },
        note: 'Every line comes from your own introductions, one-to-ones, referrals and collaboration rooms on THE NET.',
      };
    });
  });

  // C21-0128: the personalized weekly networking recommendation report for the current Central week.
  app.get('/weekly', { schema: { tags: ['networking'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    const a = req.requireUser(); const biz = req.query.businessId;
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, biz, ANY_ROLE);
      const wk = (await t.query(`select date_trunc('week', (now() at time zone 'America/Chicago')::date)::date s`)).rows[0].s as Date;
      const weekStart = ds(wk); const weekEnd = ds(new Date(new Date(weekStart + 'T12:00:00Z').getTime() + 6 * 86400_000));
      const me = (await t.query(`select city, primary_industry_id, concat_ws(' ', services_text, summary, offers_to_members) offers, coalesce(seeks_from_members, '') seeks from businesses where id = $1`, [biz])).rows[0];

      // 1. Businesses to meet this week: listed, open to matchmaking, not already dealt with, not asked for an introduction already.
      const meet = (await t.query(`with rel as (${RELATIONS})
        select b.id, b.display_name, b.slug, b.city, i.name_en industry,
          (b.primary_industry_id is not null and b.primary_industry_id = $2) same_industry,
          ($3::text <> '' and lower(b.city) = lower($3)) same_city,
          (b.created_at > now() - interval '30 days') is_new, app.business_verification_state(b.id) = 'verified' verified
        from businesses b left join industries i on i.id = b.primary_industry_id
        where b.id <> $1 and app.biz_listed(b.id) and b.match_discovery_enabled
          and not exists (select 1 from rel where rel.other = b.id)
          and not exists (select 1 from business_members bm where bm.business_id = b.id and bm.user_id = $4 and bm.status = 'active')
          and not exists (select 1 from intro_requests r where r.business_id = $1 and r.target_business_id = b.id and r.status in ('requested','introduced','accepted'))
        limit 400`, [biz, me?.primary_industry_id ?? null, me?.city ?? '', a.userId])).rows;
      // Free-text fit uses the business's own words: its offer against what others say they seek, and what it seeks against their offer.
      const words = (s: string) => [...new Set((s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []))].slice(0, 12);
      const offerW = words(me?.offers ?? ''), seekW = words(me?.seeks ?? '');
      const fit = offerW.length || seekW.length ? (await t.query(`select b.id,
          (cardinality($2::text[]) > 0 and (select bool_or(lower(concat_ws(' ', b.seeks_from_members, b.target_customers)) ~ ('\\m' || w || '\\M')) from unnest($2::text[]) w)) wants_mine,
          (cardinality($3::text[]) > 0 and (select bool_or(lower(concat_ws(' ', b.services_text, b.summary, b.offers_to_members)) ~ ('\\m' || w || '\\M')) from unnest($3::text[]) w)) offers_wanted
        from businesses b where b.id = any($1::uuid[])`, [meet.map(m => m.id), offerW, seekW])).rows : [];
      const fitBy = new Map(fit.map(f => [f.id, f]));
      const rot = (id: string) => { let h = 0; for (const c of id + weekStart) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
      const suggestions = meet.map(m => {
        const f = fitBy.get(m.id) ?? {}; const reasons: string[] = []; let score = 0;
        if (m.same_industry) { score += 3; reasons.push(m.industry ? `Same industry: ${m.industry}` : 'Same industry'); }
        if (f.wants_mine) { score += 3; reasons.push('Says it is looking for what you offer'); }
        if (f.offers_wanted) { score += 3; reasons.push('Offers what you say you are looking for'); }
        if (m.same_city) { score += 1.5; reasons.push(`Same city: ${m.city}`); }
        if (m.is_new) { score += 1; reasons.push('New member this month'); }
        if (m.verified) { score += 0.5; reasons.push('Verified business information'); }
        return { businessId: m.id as string, name: m.display_name as string, slug: m.slug as string, city: m.city, industry: m.industry, score, reasons,
          links: { view: `/m/${m.slug}`, introduction: `/portal/introductions?tab=ask&to=${m.id}`, referral: `/portal/referrals?tab=new&to=${m.id}` } };
      }).filter(s => s.score > 0).sort((x, y) => y.score - x.score || rot(x.businessId) - rot(y.businessId)).slice(0, 5);

      // 2. Introductions waiting on this business.
      const intros = await introLists(t, biz);

      // 3. Referral follow-ups: received and still open with no stage change for 7 days or a follow-up date by the end of the week,
      // and referrals given that the other business has not accepted after 7 days.
      const follow = (await t.query(`select f.id, f.referral_no, f.prospect_label, f.stage, f.stage_changed_at, f.follow_up_date, f.created_at,
          f.receiving_business_id = $1 received, ob.display_name other
        from referrals f join businesses ob on ob.id = case when f.receiving_business_id = $1 then f.referring_business_id else f.receiving_business_id end
        where (f.receiving_business_id = $1 and f.stage not in ${CLOSED_REFERRAL}
                and (coalesce(f.stage_changed_at, f.created_at) < now() - interval '7 days' or f.follow_up_date <= $2::date))
           or (f.referring_business_id = $1 and f.stage = 'submitted' and f.created_at < now() - interval '7 days')
        order by f.follow_up_date nulls last, f.created_at limit 20`, [biz, weekEnd])).rows;
      const referralFollowUps = follow.map(f => ({ id: f.id, number: f.referral_no, prospect: f.prospect_label, stage: f.stage, followUpDate: f.follow_up_date ? ds(f.follow_up_date) : null,
        what: f.received ? `Referral from ${f.other}: update its stage or follow up.` : `Referral you sent to ${f.other} is still waiting to be accepted.`, link: f.received ? '/portal/referrals?tab=received' : '/portal/referrals?tab=sent' }));

      // 4. Network events in the next 7 days the member has not registered for.
      const ev = (await t.query(`select e.id, e.title, e.starts_at, e.venue_name, (e.virtual_url is not null) virtual from events e
        where e.status = 'published' and e.starts_at between now() and now() + interval '7 days'
          and not exists (select 1 from event_registrations g where g.event_id = e.id and g.user_id = $1 and g.status in ('confirmed','pending_payment','waitlisted'))
        order by e.starts_at limit 10`, [a.userId])).rows;
      const events = ev.map(e => ({ id: e.id, title: e.title, startsAt: e.starts_at, place: e.venue_name ?? (e.virtual ? 'Online' : null), link: `/events/${e.id}` }));

      // 5. Relationships to pick back up: last contact between 60 and 180 days ago.
      const quiet = (await t.query(`${RELATIONS} having max(x.at_) between now() - interval '180 days' and now() - interval '60 days' order by max(x.at_) limit 3`, [biz])).rows;
      const reconnect = quiet.map(r => ({ businessId: r.other, name: r.display_name, slug: r.slug, lastContact: r.last_at, links: { view: `/m/${r.slug}`, meeting: `/portal/network?tab=meetings&to=${r.other}` } }));

      return {
        businessId: biz, weekStart, weekEnd,
        summary: { suggestions: suggestions.length, introductionsToAnswer: intros.waitingOnYou.length, referralFollowUps: referralFollowUps.length, events: events.length, reconnect: reconnect.length },
        suggestions, introductionsToAnswer: intros.waitingOnYou, referralFollowUps, events, reconnect,
        note: 'Built from your own records and the member directory. Suggestions change each week and never include a business you already deal with.',
      };
    });
  });

  // RR-176 (C21-0115, C21-0116, C21-0118, C21-0119, C21-0120, C21-0122): relationship finder. Six kinds of business relationship, each with
  // one plain rule a member can read, matched only against what member businesses wrote on their own profiles and published listings.
  // Nothing is scored by AI. Businesses the member already deals with, its own businesses and businesses that turned matchmaking off are left out.
  app.get('/relationships', { schema: { tags: ['networking'], querystring: z.object({ businessId: uuid, type: z.enum(REL_TYPES.map(r => r.key) as [RelType, ...RelType[]]).default('customers') }) } }, async (req) => {
    const a = req.requireUser(); const biz = req.query.businessId; const type = req.query.type;
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, biz, ANY_ROLE);
      const me = (await t.query(`select b.city, b.primary_industry_id,
          concat_ws(' ', b.services_text, b.summary, b.offers_to_members, (select string_agg(l.name, ' ') from listings l where l.business_id = b.id and l.status = 'published')) offers,
          coalesce(b.seeks_from_members, '') seeks, coalesce(b.target_customers, '') target
        from businesses b where b.id = $1`, [biz])).rows[0];
      const offerW = relWords(me?.offers ?? ''), seekW = relWords(me?.seeks ?? ''), targetW = relWords(me?.target ?? '');
      const need: Record<RelType, [string[], string] | null> = {
        customers: [offerW, 'Add what your business offers in My Profile (services, summary or what you offer members) so we can find businesses looking for it.'],
        suppliers: [seekW, 'Add what your business is looking for from members in My Profile so we can find businesses that supply it.'],
        subcontracting: null, joint_marketing: [targetW, 'Add who your customers are in My Profile so we can find businesses that sell to the same customers.'],
        professional_services: null, purchasing: null,
      };
      const n = need[type];
      const base = REL_TYPES.find(r => r.key === type)!;
      const types = REL_TYPES.map(r => ({ key: r.key, label: r.label, rule: r.rule }));
      if (n && !n[0].length) return { businessId: biz, type, label: base.label, rule: base.rule, types, missing: n[1], matches: [] };
      const rows = (await t.query(`with rel as (${RELATIONS}),
        c as (select b.id, b.display_name, b.slug, b.city, app.business_verification_state(b.id) verification_status, b.partnership_preferences, b.qualifications, i.name_en industry,
            (b.primary_industry_id is not null and (b.primary_industry_id = $2 or exists (select 1 from business_industries bi where bi.business_id = b.id and bi.industry_id = $2))) same_industry,
            ($3::text <> '' and lower(b.city) = lower($3)) same_city,
            lower(concat_ws(' ', b.seeks_from_members, b.target_customers)) wants,
            lower(concat_ws(' ', b.services_text, b.summary, b.offers_to_members, b.partnership_preferences, b.qualifications,
              (select string_agg(concat_ws(' ', l.name, l.category, l.description), ' ') from listings l where l.business_id = b.id and l.status = 'published'))) offers,
            lower(coalesce(b.target_customers, '')) target,
            (select count(*) from listings l where l.business_id = b.id and l.status = 'published' and l.kind in ('physical','digital','subscription') and l.availability <> 'unavailable') products,
            (select count(*) from listings l where l.business_id = b.id and l.status = 'published' and l.kind in ('service','consultation','custom_quote')) services,
            (i.slug ~* 'professional' or i.name_en ~* 'professional') prof_industry
          from businesses b left join industries i on i.id = b.primary_industry_id
          where b.id <> $1 and app.biz_listed(b.id) and b.match_discovery_enabled
            and not exists (select 1 from rel where rel.other = b.id)
            and not exists (select 1 from business_members bm where bm.business_id = b.id and bm.user_id = $4 and bm.status = 'active'))
        select c.*,
          array(select w from unnest($5::text[]) w where c.wants ~ ('\\m' || w || '\\M')) wants_mine,
          array(select w from unnest($6::text[]) w where c.offers ~ ('\\m' || w || '\\M')) offers_wanted,
          array(select w from unnest($7::text[]) w where c.target ~ ('\\m' || w || '\\M')) same_target
        from c limit 2000`, [biz, me?.primary_industry_id ?? null, me?.city ?? '', a.userId, offerW, seekW, targetW])).rows;
      const sub = /(subcontract|subcontrat|sub-contract)/;
      const supplierW = /(supplier|supply|supplies|wholesale|distribut|proveedor|suministro|mayoreo)/;
      const profW = /(professional services|servicios profesionales|consult|accounting|bookkeep|legal|insurance|contador|seguro|abogad)/;
      const b2bW = /(business|businesses|b2b|companies|company|contractor|offices|empresa|negocio)/;
      const list = (w: string[]) => w.slice(0, 4).join(', ');
      const matches = [] as any[];
      for (const r of rows) {
        const reasons: string[] = []; let score = 0; let ok = false;
        if (type === 'customers' && r.wants_mine.length) { ok = true; score += 3 + r.wants_mine.length; reasons.push(`Says it is looking for: ${list(r.wants_mine)}`); }
        if (type === 'suppliers' && r.offers_wanted.length) {
          ok = true; score += 3 + r.offers_wanted.length; reasons.push(`Offers what you are looking for: ${list(r.offers_wanted)}`);
          if (supplierW.test(r.offers)) { score += 1; reasons.push('Describes itself as a supplier, wholesaler or distributor'); }
          if (Number(r.products) > 0) { score += 0.5; reasons.push(`${r.products} product${Number(r.products) === 1 ? '' : 's'} listed`); }
        }
        if (type === 'subcontracting') {
          if (sub.test(r.offers)) { ok = true; score += 3; reasons.push('Says it gives or takes subcontract work'); }
          if (r.same_industry && (r.qualifications ?? '').trim()) { ok = true; score += 2; reasons.push('Same industry and lists its qualifications'); }
          else if (r.same_industry && ok) { score += 1; reasons.push(r.industry ? `Same industry: ${r.industry}` : 'Same industry'); }
        }
        if (type === 'joint_marketing' && r.same_target.length && !r.same_industry) {
          ok = true; score += 3 + r.same_target.length; reasons.push(`Sells to the same customers: ${list(r.same_target)}`); reasons.push('Different industry, so you are not competing');
          if ((r.partnership_preferences ?? '').trim()) { score += 1; reasons.push('Open to partnerships'); }
        }
        if (type === 'professional_services' && (r.prof_industry || profW.test(r.offers))) {
          ok = true; score += 2; reasons.push(r.prof_industry && r.industry ? `Industry: ${r.industry}` : 'Offers professional services such as consulting, accounting, legal or insurance');
          if (Number(r.services) > 0) { score += 0.5; reasons.push(`${r.services} service${Number(r.services) === 1 ? '' : 's'} listed`); }
        }
        if (type === 'purchasing' && Number(r.products) + Number(r.services) > 0 && b2bW.test(r.target)) {
          ok = true; score += 2; reasons.push('Sells to other businesses');
          reasons.push(`${Number(r.products) + Number(r.services)} product${Number(r.products) + Number(r.services) === 1 ? '' : 's'} or service${Number(r.products) + Number(r.services) === 1 ? '' : 's'} listed`);
          if (r.offers_wanted.length) { score += 2 + r.offers_wanted.length; reasons.push(`Offers what you are looking for: ${list(r.offers_wanted)}`); }
        }
        if (!ok) continue;
        if (r.same_city) { score += 1; reasons.push(`Same city: ${r.city}`); }
        if (r.verification_status === 'verified') { score += 0.5; reasons.push('Verified business information'); }
        matches.push({ businessId: r.id, name: r.display_name, slug: r.slug, city: r.city, industry: r.industry, score: Math.round(score * 100) / 100, reasons,
          links: { view: `/m/${r.slug}`, introduction: `/portal/introductions?tab=ask&to=${r.id}`, referral: `/portal/referrals?tab=new&to=${r.id}` } });
      }
      matches.sort((x, y) => y.score - x.score || String(x.name).localeCompare(String(y.name)));
      return { businessId: biz, type, label: base.label, rule: base.rule, types, missing: null, total: matches.length, matches: matches.slice(0, 20) };
    });
  });
};
