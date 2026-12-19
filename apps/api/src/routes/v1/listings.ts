import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { prohibitedCheck } from '../../lib/prohibited.js';
import { audit } from '../../lib/audit.js';
import { bad, notFound } from '../../lib/errors.js';
import { fullAccess, VISITOR_PREVIEW } from '../../lib/access.js';
import { requireBizRole, requirePerm } from '../../lib/guard.js';
import { notifyChange } from '../../lib/realtime.js';
import type { Tx } from '../../db.js';

const uuid = z.string().uuid();
// Storefronts showcase only: no checkout and no link out to a member's own website (Steven, 19 Dec 2026). Every action becomes an inquiry on THE NET.
const ACTIONS = ['request_quote', 'book_now', 'schedule_consultation', 'request_information'] as const;
const body = z.object({
  kind: z.enum(['physical', 'digital', 'service', 'consultation', 'subscription', 'custom_quote']),
  name: z.string().trim().min(1).max(160), category: z.string().max(80).optional(), description: z.string().max(6000).optional(),
  pricingMode: z.enum(['fixed', 'range', 'request']), priceCents: z.number().int().min(0).optional(), priceMinCents: z.number().int().min(0).optional(),
  priceMaxCents: z.number().int().min(0).optional(), memberPriceCents: z.number().int().min(0).optional(),
  availability: z.enum(['available', 'limited', 'preorder', 'unavailable', 'by_appointment']).default('available'),
  trackInventory: z.boolean().default(false), inventoryQty: z.number().int().min(0).optional(),
  shippingInfo: z.string().max(2000).optional(), serviceArea: z.string().max(500).optional(), deliveryInfo: z.string().max(2000).optional(), bookingInfo: z.string().max(2000).optional(),
  promoText: z.string().max(300).optional(), promoEndsAt: z.string().datetime().optional(),
  terms: z.string().max(6000).optional(), returnPolicy: z.string().max(4000).optional(),
  primaryAction: z.enum(ACTIONS), secondaryActions: z.array(z.enum(ACTIONS)).max(4).default([]),
  demoVideoAssetId: uuid.optional(), featured: z.boolean().default(false), visibility: z.enum(['public', 'members']).default('public'),
  mediaAssetIds: z.array(uuid).max(12).default([]),
  variants: z.array(z.object({ name: z.string().min(1).max(80), sku: z.string().max(60).optional(), priceCents: z.number().int().min(0).optional(), inventoryQty: z.number().int().min(0).optional() })).max(50).default([]),
});

// W-07: the member price is left out unless the caller says the viewer may see it (an active member, or staff reviewing the listing).
export const listingView = (l: any, showMemberPrice = false) => ({ id: l.id, businessId: l.business_id, businessName: l.business_name, businessSlug: l.business_slug, kind: l.kind, name: l.name,
  category: l.category, description: l.description, pricingMode: l.pricing_mode, priceCents: l.price_cents, priceMinCents: l.price_min_cents, priceMaxCents: l.price_max_cents,
  memberPriceCents: showMemberPrice ? l.member_price_cents ?? null : null, currency: l.currency, availability: l.availability, inventoryQty: l.track_inventory ? l.inventory_qty : null,
  shippingInfo: l.shipping_info, serviceArea: l.service_area, deliveryInfo: l.delivery_info, bookingInfo: l.booking_info,
  promoText: l.promo_ends_at && new Date(l.promo_ends_at) < new Date() ? null : l.promo_text, promoEndsAt: l.promo_ends_at,
  terms: l.terms, returnPolicy: l.return_policy, primaryAction: l.primary_action, secondaryActions: l.secondary_actions, demoVideoAssetId: l.demo_video_asset_id,
  featured: l.featured, visibility: l.visibility, status: l.status, publishedAt: l.published_at, mediaAssetIds: l.media_ids ?? [] });

async function saveChildren(t: Tx, id: string, b: z.infer<typeof body>, businessId: string) {
  await t.query('delete from listing_media where listing_id = $1', [id]);
  for (const [i, m] of b.mediaAssetIds.entries()) {
    const ok = (await t.query('select 1 from media_assets where id = $1 and business_id = $2', [m, businessId])).rowCount;
    if (!ok) throw bad('media_not_in_business');
    await t.query('insert into listing_media(listing_id, asset_id, sort) values ($1,$2,$3)', [id, m, i]);
  }
  await t.query('delete from listing_variants where listing_id = $1', [id]);
  for (const [i, v] of b.variants.entries()) await t.query('insert into listing_variants(listing_id, name, sku, price_cents, inventory_qty, sort) values ($1,$2,$3,$4,$5,$6)', [id, v.name, v.sku ?? null, v.priceCents ?? null, v.inventoryQty ?? null, i]);
}

const SELECT = `select l.*, b.display_name as business_name, b.slug as business_slug,
  (select coalesce(array_agg(asset_id order by sort), '{}') from listing_media where listing_id = l.id) as media_ids from listings l join businesses b on b.id = l.business_id`;

export const listingRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post('/', { schema: { tags: ['storefront'], body: body.extend({ businessId: uuid }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b.businessId, ['owner', 'manager']);
      const r = await t.query(`insert into listings(business_id, kind, name, category, description, pricing_mode, price_cents, price_min_cents, price_max_cents, member_price_cents,
        availability, track_inventory, inventory_qty, shipping_info, service_area, delivery_info, booking_info, promo_text, promo_ends_at, external_url, terms, return_policy,
        primary_action, secondary_actions, demo_video_asset_id, featured, visibility) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27) returning id`,
        [b.businessId, b.kind, b.name, b.category ?? null, b.description ?? null, b.pricingMode, b.priceCents ?? null, b.priceMinCents ?? null, b.priceMaxCents ?? null, b.memberPriceCents ?? null,
          b.availability, b.trackInventory, b.inventoryQty ?? null, b.shippingInfo ?? null, b.serviceArea ?? null, b.deliveryInfo ?? null, b.bookingInfo ?? null, b.promoText ?? null,
          b.promoEndsAt ?? null, null, b.terms ?? null, b.returnPolicy ?? null, b.primaryAction, b.secondaryActions, b.demoVideoAssetId ?? null, b.featured, b.visibility]);
      await saveChildren(t, r.rows[0].id, b, b.businessId);
      await audit(t, { actor: a.userId, action: 'listing.create', targetType: 'listing', targetId: r.rows[0].id, businessId: b.businessId });
      return { id: r.rows[0].id, status: 'draft' };
    });
    return reply.code(201).send(out);
  });

  app.put('/:id', { schema: { tags: ['storefront'], params: z.object({ id: uuid }), body } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const l = (await t.query('select business_id, status from listings where id = $1 for update', [req.params.id])).rows[0];
      if (!l) throw notFound('listing');
      await requireBizRole(t, l.business_id, ['owner', 'manager']);
      if (['suspended'].includes(l.status)) throw bad('listing_suspended', 'This listing was suspended by a moderator.');
      await t.query(`update listings set kind=$2, name=$3, category=$4, description=$5, pricing_mode=$6, price_cents=$7, price_min_cents=$8, price_max_cents=$9, member_price_cents=$10,
        availability=$11, track_inventory=$12, inventory_qty=$13, shipping_info=$14, service_area=$15, delivery_info=$16, booking_info=$17, promo_text=$18, promo_ends_at=$19,
        external_url=$20, terms=$21, return_policy=$22, primary_action=$23, secondary_actions=$24, demo_video_asset_id=$25, featured=$26, visibility=$27,
        status = case when status = 'published' then 'pending_review' else status end where id = $1`,
        [req.params.id, b.kind, b.name, b.category ?? null, b.description ?? null, b.pricingMode, b.priceCents ?? null, b.priceMinCents ?? null, b.priceMaxCents ?? null, b.memberPriceCents ?? null,
          b.availability, b.trackInventory, b.inventoryQty ?? null, b.shippingInfo ?? null, b.serviceArea ?? null, b.deliveryInfo ?? null, b.bookingInfo ?? null, b.promoText ?? null,
          b.promoEndsAt ?? null, null, b.terms ?? null, b.returnPolicy ?? null, b.primaryAction, b.secondaryActions, b.demoVideoAssetId ?? null, b.featured, b.visibility]);
      await saveChildren(t, req.params.id, b, l.business_id);
      // An edited published listing is re-checked before it shows again.
      if (l.status === 'published') await publishCheck(t, req.params.id, a.userId);
      await audit(t, { actor: a.userId, action: 'listing.update', targetType: 'listing', targetId: req.params.id, businessId: l.business_id });
      await notifyChange(t, 'listing', req.params.id, { public: true });
      return { ok: true };
    });
  });

  async function publishCheck(t: Tx, id: string, actor: string) {
    const l = (await t.query('select * from listings where id = $1', [id])).rows[0];
    const hit = await prohibitedCheck(t, [l.name, l.category, l.description, l.promo_text, l.terms].filter(Boolean).join(' '));
    if (hit?.action === 'block') {
      await t.query(`update listings set status = 'rejected', moderation_note = $2 where id = $1`, [id, 'Contains prohibited terms: ' + hit.terms.join(', ')]);
      await audit(t, { actor, action: 'listing.blocked_prohibited', targetType: 'listing', targetId: id, businessId: l.business_id, detail: { terms: hit.terms } });
      return 'rejected';
    }
    const status = hit ? 'pending_review' : 'published';
    await t.query(`update listings set status = $2, moderation_note = $3, published_at = case when $2 = 'published' then coalesce(published_at, now()) else published_at end where id = $1`,
      [id, status, hit ? 'Held for review: ' + hit.terms.join(', ') : null]);
    return status;
  }

  app.post('/:id/publish', { schema: { tags: ['storefront'], params: z.object({ id: uuid }), body: z.object({ publish: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const l = (await t.query('select business_id, status from listings where id = $1 for update', [req.params.id])).rows[0];
      if (!l) throw notFound('listing');
      await requireBizRole(t, l.business_id, ['owner', 'manager']);
      if (l.status === 'suspended') throw bad('listing_suspended');
      if (!req.body.publish) { await t.query(`update listings set status = 'archived' where id = $1`, [req.params.id]); return { status: 'archived' }; }
      if (!(await t.query('select app.biz_listed($1) as l', [l.business_id])).rows[0].l) throw bad('membership_not_active');
      const status = await publishCheck(t, req.params.id, a.userId);
      await audit(t, { actor: a.userId, action: 'listing.publish', targetType: 'listing', targetId: req.params.id, businessId: l.business_id, detail: { result: status } });
      await notifyChange(t, 'listing', req.params.id, { public: true });
      return { status };
    });
  });

  app.get('/', { schema: { tags: ['storefront'], querystring: z.object({ q: z.string().max(120).optional(), businessId: uuid.optional(), manage: z.coerce.boolean().optional(), kind: z.string().optional(),
    category: z.string().max(80).optional(), featured: z.coerce.boolean().optional(), minCents: z.coerce.number().int().optional(), maxCents: z.coerce.number().int().optional(),
    collectionId: uuid.optional(), saved: z.coerce.boolean().optional(), limit: z.coerce.number().int().min(1).max(60).default(24), offset: z.coerce.number().int().min(0).max(5000).default(0) }) } }, async (req) => {
    const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      // manage=true lets a member's own team see every listing of theirs, drafts included.
      const w = q.manage && q.businessId ? [`app.in_biz(l.business_id)`] : [`l.status = 'published'`, `app.biz_listed(l.business_id)`]; const v: unknown[] = [];
      if (q.q) { v.push(q.q); w.push(`l.search @@ websearch_to_tsquery('simple', $${v.length})`); }
      if (q.businessId) { v.push(q.businessId); w.push(`l.business_id = $${v.length}`); }
      if (q.kind) { v.push(q.kind.split(',')); w.push(`l.kind = any($${v.length})`); }
      if (q.category) { v.push(q.category); w.push(`l.category ilike $${v.length}`); }
      if (q.featured) w.push('l.featured');
      if (q.minCents != null) { v.push(q.minCents); w.push(`coalesce(l.price_cents, l.price_max_cents) >= $${v.length}`); }
      if (q.maxCents != null) { v.push(q.maxCents); w.push(`coalesce(l.price_cents, l.price_min_cents) <= $${v.length}`); }
      if (q.collectionId) { v.push(q.collectionId); w.push(`exists (select 1 from collection_items ci where ci.listing_id = l.id and ci.collection_id = $${v.length})`); }
      if (q.saved) { w.push(`exists (select 1 from saved_listings s where s.listing_id = l.id and s.user_id = app.uid())`); }
      // One member's own storefront (businessId) stays open like the member page; the network-wide list is capped for visitors.
      const full = q.businessId ? true : await fullAccess(t);
      const limit = full ? q.limit : Math.min(q.limit, VISITOR_PREVIEW.listings);
      v.push(limit + 1, full ? q.offset : 0);
      const r = await t.query(`${SELECT} where ${w.join(' and ')} order by l.featured desc, l.published_at desc limit $${v.length - 1} offset $${v.length}`, v);
      const member = (await t.query('select app.active_member() as m')).rows[0].m;
      const more = r.rows.length > limit;
      return { listings: r.rows.slice(0, limit).map(l => listingView(l, member)), preview: full ? null : { limit, more } };
    });
  });

  // Steven, 19 Dec 2026: a member features up to six fellow members' products or services on its own THE NET page.
  // Each item only shows while the listing is published and visible to this viewer; asking about it goes to the listing's own business.
  app.get('/featured-on/:businessId', { schema: { tags: ['storefront'], params: z.object({ businessId: uuid }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const r = await t.query(`${SELECT} join page_featured_listings f on f.listing_id = l.id where f.business_id = $1 and l.status = 'published' and app.biz_listed(l.business_id)
      order by f.sort, f.created_at`, [req.params.businessId]);
    const member = (await t.query('select app.active_member() as m')).rows[0].m;
    return { listings: r.rows.map(l => listingView(l, member)) };
  }));

  app.put('/featured-on/:businessId', { schema: { tags: ['storefront'], params: z.object({ businessId: uuid }), body: z.object({ listingIds: z.array(uuid).max(6).default([]) }) } }, async (req) => {
    const a = req.requireUser(); const ids = [...new Set(req.body.listingIds)];
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.params.businessId, ['owner', 'manager']);
      const ok = (await t.query(`select id from listings l where l.id = any($1) and l.business_id <> $2 and l.status = 'published' and app.biz_listed(l.business_id)`, [ids, req.params.businessId])).rows.map(r => r.id as string);
      if (ok.length !== ids.length) throw bad('featured_listing_invalid', "Choose published products or services from other member businesses. Your own items already show in your storefront.");
      await t.query('delete from page_featured_listings where business_id = $1 and not (listing_id = any($2))', [req.params.businessId, ids]);
      for (const [i, id] of ids.entries())
        await t.query(`insert into page_featured_listings(business_id, listing_id, sort, created_by) values ($1,$2,$3,$4) on conflict (business_id, listing_id) do update set sort = excluded.sort, created_by = excluded.created_by`, [req.params.businessId, id, i, a.userId]);
      await audit(t, { actor: a.userId, action: 'storefront.featured_members', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId, detail: { listings: ids.length } });
      return { ok: true, count: ids.length };
    });
  });

  app.get('/:id', { schema: { tags: ['storefront'], params: z.object({ id: uuid }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const l = (await t.query(`${SELECT} where l.id = $1`, [req.params.id])).rows[0];
      if (!l) throw notFound('listing');
      const member = (await t.query('select app.active_member() as m')).rows[0].m;
      const variants = (await t.query('select id, name, sku, price_cents, inventory_qty from listing_variants where listing_id = $1 order by sort', [l.id])).rows;
      const related = (await t.query(`${SELECT} where l.id <> $1 and l.status = 'published' and app.biz_listed(l.business_id) and (l.business_id = $2 or (l.category is not null and l.category = $3))
        order by (l.business_id = $2) desc, l.published_at desc limit 6`, [l.id, l.business_id, l.category])).rows;
      const saved = req.auth ? !!(await t.query('select 1 from saved_listings where user_id = $1 and listing_id = $2', [req.auth.userId, l.id])).rowCount : false;
      return { listing: listingView(l, member), variants: variants.map(v => ({ id: v.id, name: v.name, sku: v.sku, priceCents: v.price_cents, inventoryQty: v.inventory_qty })),
        related: related.map(x => listingView(x, member)), saved };
    });
  });

  app.post('/:id/save', { schema: { tags: ['storefront'], params: z.object({ id: uuid }), body: z.object({ saved: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), t => req.body.saved
      ? t.query('insert into saved_listings(user_id, listing_id) values ($1,$2) on conflict do nothing', [a.userId, req.params.id])
      : t.query('delete from saved_listings where user_id = $1 and listing_id = $2', [a.userId, req.params.id]));
    return { ok: true };
  });

  // Collections
  app.post('/collections', { schema: { tags: ['storefront'], body: z.object({ businessId: uuid, name: z.string().min(1).max(80), description: z.string().max(500).optional(), listingIds: z.array(uuid).max(200).default([]) }) } }, async (req, reply) => {
    req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.body.businessId, ['owner', 'manager']);
      const r = await t.query('insert into collections(business_id, name, description) values ($1,$2,$3) returning id', [req.body.businessId, req.body.name, req.body.description ?? null]);
      for (const [i, l] of req.body.listingIds.entries()) await t.query('insert into collection_items(collection_id, listing_id, sort) select $1, id, $3 from listings where id = $2 and business_id = $4', [r.rows[0].id, l, i, req.body.businessId]);
      return { id: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });
  app.get('/collections/of/:businessId', { schema: { tags: ['storefront'], params: z.object({ businessId: uuid }) } }, async (req) => {
    const r = await app.db.tx(req.ctx(), t => t.query(`select c.id, c.name, c.description, coalesce(array_agg(ci.listing_id order by ci.sort) filter (where ci.listing_id is not null), '{}') as listing_ids
      from collections c left join collection_items ci on ci.collection_id = c.id where c.business_id = $1 group by c.id order by c.sort, c.name`, [req.params.businessId]));
    return { collections: r.rows.map(c => ({ id: c.id, name: c.name, description: c.description, listingIds: c.listing_ids })) };
  });

  // Moderation
  app.get('/moderation/queue', { schema: { tags: ['admin'] } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'products.moderate');
      const r = await t.query(`${SELECT} where l.status in ('pending_review') order by l.updated_at`);
      return { listings: r.rows.map(l => ({ ...listingView(l, true), moderationNote: l.moderation_note })) };
    });
  });
  app.post('/:id/moderate', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['publish', 'reject', 'suspend']), note: z.string().min(3).max(1000) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'products.moderate');
      const st = { publish: 'published', reject: 'rejected', suspend: 'suspended' }[req.body.decision];
      const r = await t.query(`update listings set status = $2, moderation_note = $3, moderated_by = $4, published_at = case when $2 = 'published' then coalesce(published_at, now()) else published_at end where id = $1 returning business_id`,
        [req.params.id, st, req.body.note, a.userId]);
      if (!r.rowCount) throw notFound('listing');
      await audit(t, { actor: a.userId, action: 'listing.moderate_' + req.body.decision, targetType: 'listing', targetId: req.params.id, businessId: r.rows[0].business_id, detail: { note: req.body.note } });
      await notifyChange(t, 'listing', req.params.id, { public: true });
      return { ok: true, status: st };
    });
  });
  // RR-54: moderators can see and remove the terms that screen listings, posts and comments.
  app.get('/moderation/prohibited-terms', { schema: { tags: ['admin'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'products.moderate');
      return { terms: (await t.query('select term, category, action from prohibited_terms order by term')).rows };
    });
  });
  app.delete('/moderation/prohibited-terms', { schema: { tags: ['admin'], body: z.object({ term: z.string().min(2).max(80) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'products.moderate');
      const r = await t.query('delete from prohibited_terms where term = $1', [req.body.term.toLowerCase()]);
      if (!r.rowCount) throw notFound('prohibited_term');
      await audit(t, { actor: a.userId, action: 'prohibited_term.remove', targetType: 'prohibited_term', targetId: req.body.term });
      return { ok: true };
    });
  });
  app.post('/moderation/prohibited-terms', { schema: { tags: ['admin'], body: z.object({ term: z.string().min(2).max(80), category: z.string().min(2).max(60), action: z.enum(['block', 'review']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'products.moderate');
      await t.query('insert into prohibited_terms(term, category, action, added_by) values ($1,$2,$3,$4) on conflict (term) do update set category = excluded.category, action = excluded.action', [req.body.term.toLowerCase(), req.body.category, req.body.action, a.userId]);
      await audit(t, { actor: a.userId, action: 'prohibited_term.set', targetType: 'prohibited_term', targetId: req.body.term, detail: { action: req.body.action } });
      return { ok: true };
    });
  });
};
