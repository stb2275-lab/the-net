import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { socialHandles } from './businesses.js';
import { audit } from '../../lib/audit.js';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { requireBizRole } from '../../lib/guard.js';

// S-14 Share kit: copy caption, copy link, download approved assets and native share on approved items. Members post on their own accounts;
// THE NET never asks for social passwords or posts for them. Three separate records: share intent (a kit button was used), confirmed posts
// (the member records the public link of the post, in shares), and clicks on the member's tracked link to the approved destination.
const uuid = z.string().uuid();
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant'];

export const shareKitRoutes: FastifyPluginAsyncZod = async (app) => {
  const web = app.cfg.PUBLIC_WEB_URL;

  // Items a member can share now, with the member business's tracked link when it has one and the counts it may see.
  app.get('/items', { schema: { tags: ['share-kit'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const rows = (await t.query(`select i.id, i.kind, i.title, i.url, i.caption, i.business_id, b.display_name, b.slug, b.instagram_handle, b.facebook_handle, b.linkedin_handle, b.tiktok_handle, l.token,
          (select count(*)::int from share_intents s where s.item_id = i.id and (s.business_id = $1 or i.business_id = $1)) intents,
          (select count(*)::int from shares s where s.item_id = i.id and (s.business_id = $1 or i.business_id = $1)) posts,
          (select coalesce(sum(k.clicks), 0)::int from share_links k where k.item_id = i.id and (k.business_id = $1 or i.business_id = $1)) clicks
        from library_items i join businesses b on b.id = i.business_id left join share_links l on l.item_id = i.id and l.business_id = $1
        where app.item_shareable(i.id) order by i.approved_at desc limit 200`, [req.query.businessId])).rows;
      return { items: rows.map(r => ({ id: r.id, kind: r.kind, title: r.title, assetUrl: r.url, caption: r.caption, business: { id: r.business_id, name: r.display_name, slug: r.slug, socialHandles: socialHandles(r) },
        own: r.business_id === req.query.businessId, trackedLink: r.token ? `${web}/s/${r.token}` : null, counts: { intents: r.intents, confirmedPosts: r.posts, trackedClicks: r.clicks } })) };
    });
  });

  // The member business's tracked link for an item, made once and reused.
  app.post('/items/:id/link', { schema: { tags: ['share-kit'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.body.businessId, ANY_ROLE);
      if (!(await t.query('select app.item_shareable($1) s', [req.params.id])).rows[0].s) throw notFound('item that can be shared');
      if (!(await t.query('select app.active_member() m')).rows[0].m) throw forbidden('members_only', 'Sharing tools are for active members.');
      const old = (await t.query('select token from share_links where item_id = $1 and business_id = $2', [req.params.id, req.body.businessId])).rows[0];
      const token = old?.token ?? (await t.query('insert into share_links(item_id, business_id, created_by, token) values ($1,$2,$3,$4) returning token',
        [req.params.id, req.body.businessId, a.userId, randomBytes(12).toString('base64url')])).rows[0].token;
      return { trackedLink: `${web}/s/${token}` };
    });
  });

  // A kit button was used. This is intent only; it never counts as a post.
  app.post('/items/:id/intent', { config: { rateLimit: { max: 120, timeWindow: '1 hour' } }, schema: { tags: ['share-kit'], params: z.object({ id: uuid }),
    body: z.object({ businessId: uuid, action: z.enum(['copy_caption', 'copy_link', 'download', 'native_share', 'channel']), channel: z.enum(['linkedin', 'facebook', 'x', 'email']).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if ((b.action === 'channel') !== !!b.channel) throw bad('channel', 'Name the channel for a channel share, and only then.');
    await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b.businessId, ANY_ROLE);
      if (!(await t.query('select app.item_shareable($1) s', [req.params.id])).rows[0].s) throw notFound('item that can be shared');
      await t.query('insert into share_intents(item_id, business_id, user_id, action, channel) values ($1,$2,$3,$4,$5)', [req.params.id, b.businessId, a.userId, b.action, b.channel ?? null]);
    });
    return reply.code(204).send();
  });

  // Counts for one item: the featured business sees every sharer, a sharer sees its own.
  app.get('/items/:id/stats', { schema: { tags: ['share-kit'], params: z.object({ id: uuid }), querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const owner = (await t.query('select app.item_owner($1) o', [req.params.id])).rows[0].o;
      if (!owner) throw notFound('item');
      const all = owner === req.query.businessId; const p = [req.params.id, req.query.businessId];
      const scope = all ? '' : ' and business_id = $2';
      const intents = (await t.query(`select action, channel, count(*)::int n from share_intents where item_id = $1${scope} group by 1, 2 order by 1, 2`, all ? [p[0]] : p)).rows;
      const posts = (await t.query(`select count(*)::int n from shares where item_id = $1${scope}`, all ? [p[0]] : p)).rows[0].n;
      const clicks = (await t.query(`select coalesce(sum(clicks), 0)::int n from share_links where item_id = $1${scope}`, all ? [p[0]] : p)).rows[0].n;
      return { scope: all ? 'all sharers' : 'your business', intents, confirmedPosts: posts, trackedClicks: clicks };
    });
  });

  // Public: a tracked link. Counts the click and gives the approved destination, or 404 once the item is withdrawn or can no longer be shared.
  app.get('/go/:token', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { tags: ['share-kit'], params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16}$/) }) } }, async (req) => {
    const url = await app.db.tx(req.ctx(), async t => (await t.query('select app.share_click($1) u', [req.params.token])).rows[0].u);
    if (!url) throw notFound('link');
    return { url };
  });

  // The featured business withdraws permission: the item leaves the active feed and the Event Gallery, and its kit and tracked links stop.
  app.post('/items/:id/withdraw', { schema: { tags: ['share-kit'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const i = (await t.query('select * from library_items where id = $1', [req.params.id])).rows[0];
      if (!i) throw notFound('item');
      await requireBizRole(t, i.business_id, ['owner', 'manager']);
      if (i.withdrawn_at) return { ok: true };
      await t.query('update library_items set withdrawn_at = now(), withdrawn_by = $2, withdrawn_reason = $3, public_at = null where id = $1', [i.id, a.userId, req.body.reason || null]);
      await audit(t, { actor: a.userId, action: 'library.withdraw', targetType: 'library_item', targetId: i.id, businessId: i.business_id, detail: { reason: req.body.reason ?? null } });
      return { ok: true };
    });
  });
};
