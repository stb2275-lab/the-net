import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';

// RR-139 (C21-0156 cross-promotion requests, C21-0154 campaign collaboration; matching member app R-139).
// The owner or a manager sends a campaign to partner businesses in good standing. A partner that already has an open (Requested) or
// Accepted request for that campaign is skipped; a partner that declined gets a new request. Each request carries the campaign name,
// goal, dates, the campaign link tagged utm_source=partner_<partner slug> and the sending business. The partner's owner or a manager
// accepts or declines once; after accepting they get the link and a ready post. People in either business see the request; nothing is
// posted for anyone and the office is not involved.
const uuid = z.string().uuid();
const ds = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v) : null);
const LABEL: Record<string, string> = { requested: 'Requested', accepted: 'Accepted', declined: 'Declined' };
async function roleIn(t: Tx, b: string) {
  const r = (await t.query('select app.biz_role($1) r', [b])).rows[0].r as string | null;
  if (!r) throw forbidden('business_only', 'Only people in this business can see its cross-promotions.');
  return r;
}
const postText = (from: string, campaign: string, link: string) => `Proud to cross-promote with ${from}: ${campaign}. ${link}`;

export const crossPromotionRoutes: FastifyPluginAsyncZod = async (app) => {
  // Everything one business sees: requests sent to it, its campaigns' partners with their answers, and the businesses it can ask.
  app.get('/', { schema: { tags: ['crm'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser(); const biz = req.query.businessId;
    return app.db.tx(req.ctx(), async t => {
      const role = await roleIn(t, biz);
      const rows = (await t.query(`select x.*, f.display_name from_name, o.display_name to_name from cross_promotions x
        left join businesses f on f.id = x.from_business_id left join businesses o on o.id = x.to_business_id
        where x.from_business_id = $1 or x.to_business_id = $1 order by x.sent_at desc`, [biz])).rows;
      const incoming = rows.filter(r => r.to_business_id === biz).map(r => ({ id: r.id, from: r.from_name, fromBusinessId: r.from_business_id, campaign: r.campaign_name, goal: r.goal,
        startsOn: ds(r.starts_on), endsOn: ds(r.ends_on), status: r.status, statusLabel: LABEL[r.status], sentAt: r.sent_at, answeredAt: r.answered_at,
        ...(r.status === 'accepted' ? { link: r.link, post: postText(r.from_name, r.campaign_name, r.link) } : {}) }));
      const camps = (await t.query('select id, name from crm_campaigns where business_id = $1 order by created_at desc', [biz])).rows;
      const outgoing = camps.map(c => ({ campaignId: c.id, campaign: c.name, partners: rows.filter(r => r.campaign_id === c.id).map(r => ({ requestId: r.id, businessId: r.to_business_id, business: r.to_name,
        status: r.status, statusLabel: LABEL[r.status], sentAt: r.sent_at, answeredAt: r.answered_at })) }));
      const partners = (await t.query(`select b.id, b.display_name from businesses b where b.id <> $1 and b.association_id = app.cur_assoc() and app.biz_listed(b.id) order by b.display_name limit 500`, [biz])).rows
        .map(b => ({ businessId: b.id, name: b.display_name }));
      return { canManage: ['owner', 'manager'].includes(role), incoming, outgoing, partners };
    });
  });

  app.post('/send', { schema: { tags: ['crm'], body: z.object({ businessId: uuid, campaignId: uuid, goal: z.string().trim().max(300).optional(), partnerIds: z.array(uuid).min(1).max(50) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const role = await roleIn(t, b.businessId);
      if (!['owner', 'manager'].includes(role)) throw forbidden('owner_or_manager', 'The owner or a manager sends cross-promotion requests.');
      const c = (await t.query('select * from crm_campaigns where id = $1 and business_id = $2', [b.campaignId, b.businessId])).rows[0];
      if (!c) throw notFound('campaign');
      const from = (await t.query('select display_name from businesses where id = $1', [b.businessId])).rows[0].display_name as string;
      await t.query('select pg_advisory_xact_lock(hashtext($1))', ['xpromo:' + c.id]);
      const sent: string[] = []; const skipped: { businessId: string; reason: string }[] = [];
      for (const p of [...new Set(b.partnerIds)]) {
        if (p === b.businessId) { skipped.push({ businessId: p, reason: 'own_business' }); continue; }
        const biz = (await t.query('select slug, app.biz_listed(id) ok from businesses where id = $1', [p])).rows[0];
        if (!biz?.ok) { skipped.push({ businessId: p, reason: 'not_in_standing' }); continue; }
        if ((await t.query(`select 1 from cross_promotions where campaign_id = $1 and to_business_id = $2 and status in ('requested','accepted')`, [c.id, p])).rowCount) { skipped.push({ businessId: p, reason: 'already_asked' }); continue; }
        const u = new URL(c.destination_url);
        u.searchParams.set('utm_source', `partner_${biz.slug}`); u.searchParams.set('utm_medium', c.utm_medium); u.searchParams.set('utm_campaign', c.utm_campaign);
        const x = (await t.query(`insert into cross_promotions(campaign_id, from_business_id, to_business_id, campaign_name, goal, starts_on, ends_on, link, sent_by)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`, [c.id, b.businessId, p, c.name, b.goal || null, c.starts_on, c.ends_on, u.toString(), a.userId])).rows[0];
        for (const lead of (await t.query('select * from app.biz_leads($1) u', [p])).rows.map(r => r.u as string))
          await notify(t, { userId: lead, event: 'crosspromo.request', title: `Cross-promotion request from ${from}: ${c.name}`, link: '/portal/crm?tab=social', dedupeKey: `xpromo:${x.id}:${lead}` });
        await audit(t, { actor: a.userId, action: 'crosspromo.sent', targetType: 'cross_promotion', targetId: x.id, businessId: b.businessId, detail: { campaignId: c.id, to: p } });
        sent.push(p);
      }
      if (!sent.length && !skipped.length) throw bad('no_partners', 'Choose at least one partner business.');
      return { sent, skipped };
    });
  });

  app.post('/:id/answer', { schema: { tags: ['crm'], params: z.object({ id: uuid }), body: z.object({ accept: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const x = (await t.query('select x.*, f.display_name from_name from cross_promotions x left join businesses f on f.id = x.from_business_id where x.id = $1', [req.params.id])).rows[0];
      if (!x) throw notFound('cross-promotion request');
      const role = (await t.query('select app.biz_role($1) r', [x.to_business_id])).rows[0].r as string | null;
      if (!['owner', 'manager'].includes(role ?? '')) throw forbidden('owner_or_manager', 'The owner or a manager of the partner business answers this request.');
      x.status = (await t.query('select status from cross_promotions where id = $1 for update', [x.id])).rows[0].status;
      if (x.status !== 'requested') throw conflict('already_answered', 'This request was already answered.');
      const status = req.body.accept ? 'accepted' : 'declined';
      await t.query('update cross_promotions set status = $2, answered_by = $3, answered_at = now() where id = $1', [x.id, status, a.userId]);
      await audit(t, { actor: a.userId, action: `crosspromo.${status}`, targetType: 'cross_promotion', targetId: x.id, businessId: x.to_business_id });
      return { ok: true, status, ...(req.body.accept ? { link: x.link, post: postText(x.from_name, x.campaign_name, x.link) } : {}) };
    });
  });
};
