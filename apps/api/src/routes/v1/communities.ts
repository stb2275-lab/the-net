import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { requireActiveMember, requireBizRole, requirePerm } from '../../lib/guard.js';
import { BID_CHECKLIST } from './ecosystem.js';
import type { Tx } from '../../db.js';

// RR-97 (PROMPT 15): industry communities. Administrators with communities.manage create as many as they need, each covering one or more
// catalog industries, with moderators and sponsors. Active members join one or many. A community page gathers, for its industries:
// the member feed, the business directory with introductions and the referrals each business wants, upcoming events, open business
// opportunities (wanted and barter requests and job openings), current sponsors named for the community, and its group messaging room.
const uuid = z.string().uuid();
const slugOf = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
const body = z.object({ name: z.string().trim().min(3).max(120), slug: z.string().trim().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).min(3).max(80).refine(v => v !== 'public', 'reserved').optional(),
  description: z.string().trim().max(2000).optional(), industryIds: z.array(z.coerce.number().int().positive()).min(1).max(20) });

async function inds(t: Tx, ids: number[]) {
  const ok = (await t.query('select id from industries where id = any($1)', [ids])).rows.map(r => r.id as number);
  if (ok.length !== new Set(ids).size) throw bad('unknown_industry', 'Choose industries from the list.');
  return ok;
}
async function bySlugOrId(t: Tx, key: string) {
  const c = (await t.query(`select * from industry_communities where ${/^[0-9a-f-]{36}$/.test(key) ? 'id = $1::uuid' : 'slug = $1'}`, [key])).rows[0];
  if (!c) throw notFound('community');
  return c;
}

export const communityRoutes: FastifyPluginAsyncZod = async (app) => {
  // RR-100 (PROMPT 23: S25-0777, S25-0792, S25-0794, S25-0795): what visitors see on the public website. Active communities with their
  // industries and member counts, and open government bids and grants with their official source and check time. No member names.
  app.get('/public', async (req) => app.db.tx(req.ctx(), async t => ({
    communities: (await t.query('select * from app.public_communities()')).rows.map(c => ({ slug: c.slug, name: c.name, description: c.description, industries: c.industries, members: c.members })),
  })));
  app.get('/public/opportunities', { schema: { querystring: z.object({ kind: z.enum(['bid', 'grant']) }) } }, async (req) => app.db.tx(req.ctx(), async t => ({
    opportunities: (await t.query('select * from app.public_community_opportunities($1)', [req.query.kind])).rows.map(o => ({ id: o.id, community: o.community, title: o.title, issuer: o.issuer,
      level: o.level, number: o.number, sourceUrl: o.source_url, dueAt: o.due_at, estValueCents: o.est_value_cents == null ? null : Number(o.est_value_cents), summary: o.summary, sourceCheckedAt: o.source_checked_at })),
  })));
  app.get('/', async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const admin = (await t.query(`select app.has_perm('communities.manage') ok`)).rows[0].ok as boolean;
      if (!admin) await requireActiveMember(t);
      const rows = (await t.query(`select c.*, (select count(*)::int from industry_community_members m where m.community_id = c.id) members,
          exists (select 1 from industry_community_members m where m.community_id = c.id and m.user_id = $1) joined,
          coalesce((select json_agg(json_build_object('id', i.id, 'name', i.name_en) order by i.name_en) from industry_community_industries x join industries i on i.id = x.industry_id where x.community_id = c.id), '[]') industries
        from industry_communities c order by c.status, c.name`, [a.userId])).rows;
      return { canManage: admin, communities: rows.map(c => ({ id: c.id, slug: c.slug, name: c.name, description: c.description, status: c.status, members: c.members, joined: c.joined, industries: c.industries })) };
    });
  });

  app.post('/', { schema: { body } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      const ids = await inds(t, b.industryIds);
      const slug = b.slug ?? slugOf(b.name);
      if (slug.length < 3 || slug === 'public') throw bad('bad_slug', 'Give the community a longer name or a web address of at least 3 letters other than public.');
      if ((await t.query('select 1 from industry_communities where slug = $1', [slug])).rowCount) throw bad('slug_taken', 'Another community already uses that web address.');
      const room = (await t.query(`insert into collab_rooms(name, kind, industry_id, description, open_to_join, created_by) values ($1, 'industry', $2, $3, false, $4) returning id`,
        [`${b.name} members`.slice(0, 120), ids[0], `Group messages for the ${b.name} community.`, a.userId])).rows[0].id;
      await t.query(`insert into collab_room_members(room_id, user_id, role) values ($1, $2, 'host')`, [room, a.userId]);
      const c = (await t.query(`insert into industry_communities(slug, name, description, room_id, created_by) values ($1,$2,$3,$4,$5) returning id, slug`, [slug, b.name, b.description ?? null, room, a.userId])).rows[0];
      for (const i of ids) await t.query('insert into industry_community_industries(community_id, industry_id) values ($1,$2)', [c.id, i]);
      await audit(t, { actor: a.userId, action: 'community.create', targetType: 'industry_community', targetId: c.id, detail: { name: b.name, industryIds: ids } });
      return c;
    });
    return reply.code(201).send(out);
  });

  app.patch('/:id', { schema: { params: z.object({ id: uuid }), body: body.partial().extend({ status: z.enum(['active', 'archived']).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      const c = await bySlugOrId(t, req.params.id);
      if (b.slug && b.slug !== c.slug && (await t.query('select 1 from industry_communities where slug = $1', [b.slug])).rowCount) throw bad('slug_taken', 'Another community already uses that web address.');
      await t.query(`update industry_communities set name = coalesce($2, name), slug = coalesce($3, slug), description = coalesce($4, description), status = coalesce($5, status), updated_at = now() where id = $1`,
        [c.id, b.name ?? null, b.slug ?? null, b.description ?? null, b.status ?? null]);
      if (b.status && c.room_id) await t.query('update collab_rooms set status = $2 where id = $1', [c.room_id, b.status]);
      if (b.industryIds) {
        const ids = await inds(t, b.industryIds);
        await t.query('delete from industry_community_industries where community_id = $1 and industry_id <> all($2)', [c.id, ids]);
        for (const i of ids) await t.query('insert into industry_community_industries(community_id, industry_id) values ($1,$2) on conflict do nothing', [c.id, i]);
      }
      await audit(t, { actor: a.userId, action: 'community.update', targetType: 'industry_community', targetId: c.id, detail: b });
      return { ok: true };
    });
  });

  // Moderators: active members named by an administrator. Sponsors: businesses with a current sponsorship, named for the community.
  app.post('/:id/moderators', { schema: { params: z.object({ id: uuid }), body: z.object({ userId: uuid, remove: z.boolean().default(false) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      const c = await bySlugOrId(t, req.params.id);
      if (b.remove) await t.query('delete from industry_community_moderators where community_id = $1 and user_id = $2', [c.id, b.userId]);
      else {
        const ok = (await t.query(`select exists (select 1 from business_members bm where bm.user_id = $1 and bm.status = 'active' and app.biz_listed(bm.business_id)) ok`, [b.userId])).rows[0].ok;
        if (!ok) throw bad('not_a_member', 'A moderator must be on the team of a member business.');
        await t.query('insert into industry_community_moderators(community_id, user_id, added_by) values ($1,$2,$3) on conflict do nothing', [c.id, b.userId, a.userId]);
        await t.query('select app.community_join_for($1, $2)', [c.id, b.userId]);
      }
      await audit(t, { actor: a.userId, action: b.remove ? 'community.moderator_remove' : 'community.moderator_add', targetType: 'industry_community', targetId: c.id, detail: { userId: b.userId } });
      return { ok: true };
    });
  });
  app.post('/:id/sponsors', { schema: { params: z.object({ id: uuid }), body: z.object({ businessId: uuid, remove: z.boolean().default(false) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      const c = await bySlugOrId(t, req.params.id);
      if (b.remove) await t.query('delete from industry_community_sponsors where community_id = $1 and business_id = $2', [c.id, b.businessId]);
      else {
        if (!(await t.query('select 1 from app.current_sponsor_rows() where business_id = $1', [b.businessId])).rowCount) throw bad('not_a_sponsor', 'Only a business with a current sponsorship can sponsor a community.');
        await t.query('insert into industry_community_sponsors(community_id, business_id, added_by) values ($1,$2,$3) on conflict do nothing', [c.id, b.businessId, a.userId]);
      }
      await audit(t, { actor: a.userId, action: b.remove ? 'community.sponsor_remove' : 'community.sponsor_add', targetType: 'industry_community', targetId: c.id, detail: { businessId: b.businessId } });
      return { ok: true };
    });
  });

  app.post('/:id/join', { schema: { params: z.object({ id: uuid }), body: z.object({ leave: z.boolean().default(false) }).default({ leave: false }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (req.body.leave) { await t.query('select app.community_leave($1)', [req.params.id]); return { ok: true, joined: false }; }
      if (!(await t.query('select app.community_join($1) ok', [req.params.id])).rows[0].ok) throw notFound('community');
      return { ok: true, joined: true };
    });
  });
  // An active member removed by a moderator (or who left) is simply no longer listed; a moderator may remove a member from the community.
  app.post('/:id/members/:userId/remove', { schema: { params: z.object({ id: uuid, userId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.community_mod($1) ok', [req.params.id])).rows[0].ok) throw forbidden();
      await t.query('select app.community_remove($1, $2)', [req.params.id, req.params.userId]);
      await audit(t, { actor: a.userId, action: 'community.member_remove', targetType: 'industry_community', targetId: req.params.id, detail: { userId: req.params.userId } });
      return { ok: true };
    });
  });

  // RR-98 (S25-0519, S25-0520, S25-0525): the community forum and educational resources, with moderation.
  async function needMod(t: Tx, cid: string) { if (!(await t.query('select app.community_mod($1) ok', [cid])).rows[0].ok) throw forbidden(); }
  app.post('/:id/discussions', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { params: z.object({ id: uuid }), body: z.object({ title: z.string().trim().min(3).max(160), body: z.string().trim().min(5).max(8000) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (!(await t.query('select app.community_member($1) ok', [req.params.id])).rows[0].ok) throw forbidden('community_members_only', 'Join the community to start a topic.');
      return (await t.query(`insert into discussions(category, title, body, author_user_id, community_id) values ('general', $1, $2, $3, $4) returning id`, [req.body.title, req.body.body, a.userId, req.params.id])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/:id/discussions/:did/moderate', { schema: { params: z.object({ id: uuid, did: uuid }), body: z.object({ action: z.enum(['lock', 'unlock', 'remove']) }) } }, async (req) => {
    const a = req.requireUser(); const act = req.body.action;
    return app.db.tx(req.ctx(), async t => {
      await needMod(t, req.params.id);
      const r = await t.query(`update discussions set locked = case when $3 = 'lock' then true when $3 = 'unlock' then false else locked end,
        removed_at = case when $3 = 'remove' then now() else removed_at end, removed_by = case when $3 = 'remove' then $4::uuid else removed_by end
        where id = $1 and community_id = $2 and removed_at is null returning id`, [req.params.did, req.params.id, act, a.userId]);
      if (!r.rowCount) throw notFound('topic');
      await audit(t, { actor: a.userId, action: `community.topic_${act}`, targetType: 'discussion', targetId: req.params.did, detail: { communityId: req.params.id } });
      return { ok: true };
    });
  });
  app.post('/:id/replies/:rid/remove', { schema: { params: z.object({ id: uuid, rid: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await needMod(t, req.params.id);
      const r = await t.query(`update discussion_replies r set removed_at = now(), removed_by = $3 from discussions d
        where r.id = $1 and d.id = r.discussion_id and d.community_id = $2 and r.removed_at is null returning r.id`, [req.params.rid, req.params.id, a.userId]);
      if (!r.rowCount) throw notFound('reply');
      await audit(t, { actor: a.userId, action: 'community.reply_remove', targetType: 'discussion_reply', targetId: req.params.rid, detail: { communityId: req.params.id } });
      return { ok: true };
    });
  });
  const RIGHTS = ['member_use', 'internal_only', 'public_domain', 'licensed', 'permission_on_file'] as const;
  app.post('/:id/resources', { schema: { params: z.object({ id: uuid }), body: z.object({ title: z.string().trim().min(3).max(160), kind: z.enum(['guide', 'template', 'checklist', 'video', 'tool', 'article', 'official_source']),
    url: z.string().url().regex(/^https:\/\//).max(500), description: z.string().max(2000).optional(), source: z.string().trim().min(2).max(200), usageRights: z.enum(RIGHTS).default('member_use'),
    reviewOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await needMod(t, req.params.id);
      const c = (await t.query('select name from industry_communities where id = $1', [req.params.id])).rows[0];
      if (!c) throw notFound('community');
      const r = (await t.query(`insert into resources(user_id, owner_user_id, title, kind, category, url, description, source_name, usage_rights, review_on, community_id)
        values ($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`, [a.userId, b.title, b.kind, c.name.slice(0, 60), b.url, b.description ?? null, b.source, b.usageRights, b.reviewOn, req.params.id])).rows[0];
      await audit(t, { actor: a.userId, action: 'community.resource_add', targetType: 'resource', targetId: r.id, detail: { communityId: req.params.id, title: b.title } });
      return r;
    });
    return reply.code(201).send(out);
  });
  app.post('/:id/resources/:rid/remove', { schema: { params: z.object({ id: uuid, rid: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await needMod(t, req.params.id);
      const r = await t.query('delete from resources where id = $1 and community_id = $2 returning id', [req.params.rid, req.params.id]);
      if (!r.rowCount) throw notFound('resource');
      await audit(t, { actor: a.userId, action: 'community.resource_remove', targetType: 'resource', targetId: req.params.rid, detail: { communityId: req.params.id } });
      return { ok: true };
    });
  });

  // RR-99 (S25-0517, S25-0518, S25-0526, S25-0528): government bids and grant opportunities for the community. Each one carries its
  // official https source and when a moderator last checked it. Members track a bid in their bidding portal or save a grant to their
  // grant leads (where the grant agent picks it up); the source and the check time go with it.
  const LEVELS = ['federal', 'state', 'county', 'city', 'school_district', 'transit', 'other'] as const;
  const day = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : '');
  app.post('/:id/opportunities', { schema: { params: z.object({ id: uuid }), body: z.object({ kind: z.enum(['bid', 'grant']), title: z.string().trim().min(3).max(200),
    issuer: z.string().trim().min(2).max(200), level: z.enum(LEVELS).optional(), number: z.string().trim().max(80).optional(), sourceUrl: z.string().url().regex(/^https:\/\//).max(500),
    dueAt: z.string().datetime({ offset: true }).optional(), estValueCents: z.number().int().min(0).optional(), summary: z.string().trim().max(2000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await needMod(t, req.params.id);
      const r = (await t.query(`insert into community_opportunities(community_id, kind, title, issuer, level, number, source_url, due_at, est_value_cents, summary, source_checked_by, posted_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) returning id, source_checked_at`, [req.params.id, b.kind, b.title, b.issuer, b.kind === 'bid' ? (b.level ?? 'federal') : null, b.number || null,
        b.sourceUrl, b.dueAt ?? null, b.estValueCents ?? null, b.summary || null, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'community.opportunity_add', targetType: 'community_opportunity', targetId: r.id, detail: { communityId: req.params.id, kind: b.kind, title: b.title, sourceUrl: b.sourceUrl } });
      return { id: r.id, sourceCheckedAt: r.source_checked_at };
    });
    return reply.code(201).send(out);
  });
  app.post('/:id/opportunities/:oid', { schema: { params: z.object({ id: uuid, oid: uuid }), body: z.object({ status: z.enum(['open', 'closed', 'withdrawn']).optional(), sourceChecked: z.literal(true).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await needMod(t, req.params.id);
      const r = (await t.query(`update community_opportunities set status = coalesce($3, status), source_checked_at = case when $4 then now() else source_checked_at end,
          source_checked_by = case when $4 then $5::uuid else source_checked_by end where id = $1 and community_id = $2 returning id, status, source_checked_at`,
        [req.params.oid, req.params.id, b.status ?? null, !!b.sourceChecked, a.userId])).rows[0];
      if (!r) throw notFound('opportunity');
      await audit(t, { actor: a.userId, action: 'community.opportunity_update', targetType: 'community_opportunity', targetId: r.id, detail: { communityId: req.params.id, ...b } });
      return { ok: true, status: r.status, sourceCheckedAt: r.source_checked_at };
    });
  });
  app.post('/:id/opportunities/:oid/track', { schema: { params: z.object({ id: uuid, oid: uuid }), body: z.object({ businessId: uuid }) } }, async (req, reply) => {
    const a = req.requireUser(); const bid = req.body.businessId;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (!(await t.query('select app.community_member($1) ok', [req.params.id])).rows[0].ok) throw forbidden('community_members_only', 'Join the community to track its opportunities.');
      await requireBizRole(t, bid, ['owner', 'manager', 'sales_rep', 'assistant']);
      const o = (await t.query(`select o.*, c.name community from community_opportunities o join industry_communities c on c.id = o.community_id where o.id = $1 and o.community_id = $2`, [req.params.oid, req.params.id])).rows[0];
      if (!o) throw notFound('opportunity');
      if (o.status !== 'open') throw bad('opportunity_closed', 'This opportunity is no longer open.');
      const note = `From the ${o.community} industry community.${o.summary ? ' ' + o.summary : ''}`.slice(0, 4000);
      if (o.kind === 'bid') {
        const had = (await t.query('select id from gov_bids where business_id = $1 and community_opportunity_id = $2', [bid, o.id])).rows[0];
        if (had) return { kind: 'bid', id: had.id, already: true, link: `/portal/bids` };
        const r = (await t.query(`insert into gov_bids(business_id, user_id, title, agency, level, solicitation_no, source_url, due_at, est_value_cents, notes, checklist, source_checked_at, community_opportunity_id)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`, [bid, a.userId, o.title, o.issuer, o.level ?? 'other', o.number, o.source_url, o.due_at, o.est_value_cents, note,
          JSON.stringify(BID_CHECKLIST.map(label => ({ label, done: false }))), o.source_checked_at, o.id])).rows[0];
        await audit(t, { actor: a.userId, action: 'community.opportunity_track', targetType: 'community_opportunity', targetId: o.id, detail: { businessId: bid, bidId: r.id } });
        return { kind: 'bid', id: r.id, already: false, link: `/portal/bids` };
      }
      const r = (await t.query(`insert into grant_leads(business_id, added_by, origin, external_id, title, issuer, number, status, close_date, url, description, source_checked_at)
        values ($1,$2,'manual',$3,$4,$5,$6,'Open',$7,$8,$9,$10) on conflict (business_id, origin, external_id) do nothing returning id`,
        [bid, a.userId, `community-${o.id}`, o.title, o.issuer, o.number, day(o.due_at) || null, o.source_url, note, o.source_checked_at])).rows[0];
      const id = r?.id ?? (await t.query(`select id from grant_leads where business_id = $1 and origin = 'manual' and external_id = $2`, [bid, `community-${o.id}`])).rows[0].id;
      if (r) await audit(t, { actor: a.userId, action: 'community.opportunity_track', targetType: 'community_opportunity', targetId: o.id, detail: { businessId: bid, grantLeadId: id } });
      return { kind: 'grant', id, already: !r, link: `/portal/grants` };
    });
    return reply.code(out.already ? 200 : 201).send(out);
  });

  // RR-103 (S25-0599, S25-0602, S25-0603): the administrators' view of every community, and of the government bids and grant
  // opportunities posted across them: status, people, moderation counts, sources not checked in 30 days, and how many businesses track each
  // one. Counts only; no member's own bid or grant record is shown.
  const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d ? String(d) : null);
  app.get('/admin/overview', async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      const rows = (await t.query('select * from app.community_admin_overview()')).rows;
      return { communities: rows.map(c => ({ id: c.id, slug: c.slug, name: c.name, status: c.status, createdAt: iso(c.created_at), members: c.members, moderators: c.moderators,
        sponsors: c.sponsors, topics: c.topics, lockedTopics: c.locked_topics, removedTopics: c.removed_topics, removedReplies: c.removed_replies, resources: c.resources,
        openBids: c.open_bids, openGrants: c.open_grants, uncheckedSources: c.unchecked_sources, lastActivity: iso(c.last_activity) })) };
    });
  });
  app.get('/admin/opportunities', { schema: { querystring: z.object({ kind: z.enum(['bid', 'grant']), status: z.enum(['open', 'closed', 'withdrawn', 'all']).default('open') }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'communities.manage');
      const rows = (await t.query('select * from app.community_opportunity_admin($1)', [q.kind])).rows.filter(o => q.status === 'all' || o.status === q.status);
      const stale = Date.now() - 30 * 86400000;
      return { kind: q.kind, status: q.status, opportunities: rows.map(o => ({ id: o.id, communityId: o.community_id, community: o.community, communitySlug: o.community_slug, title: o.title,
        issuer: o.issuer, level: o.level, number: o.number, sourceUrl: o.source_url, dueAt: iso(o.due_at), estValueCents: o.est_value_cents === null ? null : Number(o.est_value_cents),
        status: o.status, sourceCheckedAt: iso(o.source_checked_at), checkedBy: o.checked_by, postedBy: o.posted_by, createdAt: iso(o.created_at), tracked: o.tracked,
        sourceStale: o.status === 'open' && (!o.source_checked_at || new Date(o.source_checked_at).getTime() < stale) })) };
    });
  });

  app.get('/:slug', { schema: { params: z.object({ slug: z.string().min(3).max(80) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const admin = (await t.query(`select app.has_perm('communities.manage') ok`)).rows[0].ok as boolean;
      if (!admin) await requireActiveMember(t);
      const c = await bySlugOrId(t, req.params.slug);
      const ind = (await t.query('select i.id, i.name_en name from industry_community_industries x join industries i on i.id = x.industry_id where x.community_id = $1 order by i.name_en', [c.id])).rows;
      const ids = ind.map(i => i.id as number);
      const q = async (sql: string, p: unknown[] = []) => (await t.query(sql, [ids, ...p])).rows;
      const mods = (await t.query(`select m.user_id, p.display_name name from industry_community_moderators m join public_people p on p.id = m.user_id where m.community_id = $1 order by p.display_name`, [c.id])).rows;
      const people = (await t.query(`select m.user_id, p.display_name name from industry_community_members m join public_people p on p.id = m.user_id where m.community_id = $1 order by p.display_name limit 500`, [c.id])).rows;
      const me = (await t.query(`select exists (select 1 from industry_community_members where community_id = $1 and user_id = $2) joined,
        (select count(*)::int from industry_community_members where community_id = $1) members, app.community_mod($1) moderator`, [c.id, a.userId])).rows[0];
      const feed = await q(`select p.id, left(p.body, 400) body, p.published_at, b.display_name business, b.slug from posts p left join businesses b on b.id = p.business_id
        where p.industry_id = any($1) and p.status = 'published' and p.deleted_at is null order by p.published_at desc nulls last limit 20`);
      const dir = await q(`select b.id, b.display_name, b.slug, b.city, b.referral_preferences, b.availability_status from businesses b
        where app.biz_listed(b.id) and (b.primary_industry_id = any($1) or exists (select 1 from business_industries bi where bi.business_id = b.id and bi.industry_id = any($1)))
        order by b.display_name limit 200`);
      const events = await q(`select e.id, e.title, e.starts_at, e.venue_name, b.display_name organizer from events e left join businesses b on b.id = e.organizer_business_id
        where e.industry_id = any($1) and e.status = 'published' and e.starts_at >= now() order by e.starts_at limit 20`);
      const asks = await q(`select x.id, x.kind, x.title, x.seeking, x.offering, x.created_at, b.display_name business, b.slug from exchange_posts x join businesses b on b.id = x.business_id
        where x.industry_id = any($1) and x.status = 'open' order by x.created_at desc limit 20`);
      const jobs = await q(`select j.id, j.title, j.kind, j.location, j.created_at, b.display_name business, b.slug from jobs j join businesses b on b.id = j.business_id
        where j.status = 'open' and (b.primary_industry_id = any($1) or exists (select 1 from business_industries bi where bi.business_id = b.id and bi.industry_id = any($1)))
        order by j.created_at desc limit 20`);
      const topics = (await t.query(`select d.id, d.title, d.locked, d.created_at, coalesce(d.last_reply_at, d.created_at) active_at, p.display_name author,
          (select count(*)::int from discussion_replies r where r.discussion_id = d.id and r.removed_at is null) replies
        from discussions d join public_people p on p.id = d.author_user_id where d.community_id = $1 and d.removed_at is null order by coalesce(d.last_reply_at, d.created_at) desc limit 100`, [c.id])).rows;
      const res = (await t.query(`select r.id, r.title, r.kind, r.url, r.description, r.source_name, r.review_on from resources r where r.community_id = $1 order by r.title`, [c.id])).rows;
      const sponsors = (await t.query(`select b.id, b.display_name, b.slug, (select cs.tier from app.current_sponsor_rows() cs where cs.business_id = b.id order by cs.rank limit 1) tier
        from industry_community_sponsors s join businesses b on b.id = s.business_id where s.community_id = $1 and exists (select 1 from app.current_sponsor_rows() cs where cs.business_id = b.id)
        order by b.display_name`, [c.id])).rows;
      const gov = (await t.query(`select o.*, p.display_name checked_by_name from community_opportunities o left join public_people p on p.id = o.source_checked_by
        where o.community_id = $1 and (o.status = 'open' or $2) order by (o.status = 'open') desc, o.due_at nulls last, o.created_at desc limit 100`, [c.id, me.moderator])).rows;
      const govView = (o: any) => ({ id: o.id, title: o.title, issuer: o.issuer, level: o.level, number: o.number, sourceUrl: o.source_url, dueAt: o.due_at,
        estValueCents: o.est_value_cents == null ? null : Number(o.est_value_cents), summary: o.summary, status: o.status, sourceCheckedAt: o.source_checked_at, sourceCheckedBy: o.checked_by_name });
      return {
        community: { id: c.id, slug: c.slug, name: c.name, description: c.description, status: c.status, industries: ind, members: me.members, joined: me.joined,
          canModerate: me.moderator, canManage: admin, room: c.room_id && (me.joined || admin) ? `/portal/rooms?id=${c.room_id}` : null },
        moderators: mods.map(m => ({ userId: m.user_id, name: m.name })),
        people: people.map(m => ({ userId: m.user_id, name: m.name, moderator: mods.some(x => x.user_id === m.user_id) })),
        feed: feed.map(p => ({ id: p.id, body: p.body, publishedAt: p.published_at, business: p.business, link: `/social/p/${p.id}` })),
        directory: dir.map(b => ({ businessId: b.id, name: b.display_name, slug: b.slug, city: b.city, referralsWanted: b.referral_preferences, availability: b.availability_status,
          actions: { view: `/m/${b.slug}`, requestIntroduction: `/portal/introductions?to=${b.id}`, sendReferral: `/portal/referrals?tab=new&to=${b.id}` } })),
        events: events.map(e => ({ id: e.id, title: e.title, startsAt: e.starts_at, venue: e.venue_name, organizer: e.organizer, link: `/events/${e.id}` })),
        opportunities: [
          ...asks.map(x => ({ kind: x.kind === 'barter' ? 'Barter' : 'Wanted', title: x.title, detail: x.seeking ?? x.offering ?? null, business: x.business, createdAt: x.created_at, link: `/portal/network?tab=${x.kind === 'barter' ? 'barter' : 'wanted'}&id=${x.id}` })),
          ...jobs.map(j => ({ kind: 'Job opening', title: j.title, detail: [j.kind, j.location].filter(Boolean).join(', ') || null, business: j.business, createdAt: j.created_at, link: `/portal/network?tab=jobs` })),
        ].sort((x, y) => +new Date(y.createdAt) - +new Date(x.createdAt)),
        sponsors: sponsors.map(s => ({ businessId: s.id, name: s.display_name, label: `Sponsor, ${s.tier}`, link: `/sponsors/${s.slug}` })),
        forum: topics.map(d => ({ id: d.id, title: d.title, author: d.author, replies: d.replies, locked: d.locked, createdAt: d.created_at, activeAt: d.active_at })),
        resources: res.map(r => ({ id: r.id, title: r.title, kind: r.kind, url: r.url, description: r.description, source: r.source_name,
          reviewOn: r.review_on ? (r.review_on instanceof Date ? r.review_on.toISOString().slice(0, 10) : String(r.review_on)) : null })),
        bids: gov.filter(o => o.kind === 'bid').map(govView),
        grants: gov.filter(o => o.kind === 'grant').map(govView),
      };
    });
  });
};
