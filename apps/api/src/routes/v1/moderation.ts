import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, notFound } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import { notifyChange } from '../../lib/realtime.js';
import type { Tx } from '../../db.js';

const uuid = z.string().uuid();
const TARGETS = ['post', 'comment', 'user', 'business', 'listing', 'event', 'message', 'page', 'sponsor_ad', 'testimonial'] as const;
const REASONS = ['spam', 'harassment', 'hate', 'violence', 'impersonation', 'fraud', 'phishing', 'unlawful_product', 'deceptive_financial', 'intellectual_property', 'privacy',
  'sexual_content', 'misinformation', 'other'] as const;

/** Applies removal or restoration to the actual content record. Content is hidden, never destroyed, so an appeal can restore it. */
async function applyToTarget(t: Tx, type: string, id: string, remove: boolean, reason: string) {
  const q: Record<string, [string, string]> = {
    post: [`update posts set status = 'removed', removed_reason = $2 where id = $1 and status = 'published' returning author_user_id as owner`, `update posts set status = 'published', removed_reason = null, published_at = coalesce(published_at, now()) where id = $1 and status = 'removed' returning author_user_id as owner`],
    comment: [`update comments set status = 'removed' where id = $1 and status = 'published' returning author_user_id as owner`, `update comments set status = 'published' where id = $1 and status = 'removed' returning author_user_id as owner`],
    listing: [`update listings set status = 'suspended', moderation_note = $2 where id = $1 returning (select user_id from business_members where business_id = listings.business_id and role = 'owner' limit 1) as owner`,
      `update listings set status = 'published', moderation_note = null where id = $1 and status = 'suspended' returning (select user_id from business_members where business_id = listings.business_id and role = 'owner' limit 1) as owner`],
    page: [`update business_pages set status = 'removed' where business_id = $1 returning (select user_id from business_members where business_id = business_pages.business_id and role = 'owner' limit 1) as owner`,
      `update business_pages set status = 'published' where business_id = $1 and status = 'removed' returning (select user_id from business_members where business_id = business_pages.business_id and role = 'owner' limit 1) as owner`],
    event: [`update events set status = 'suspended' where id = $1 returning created_by as owner`, `update events set status = 'published' where id = $1 and status = 'suspended' returning created_by as owner`],
    testimonial: [`update testimonials set status = 'withdrawn' where id = $1 returning null::uuid as owner`, `update testimonials set status = 'approved' where id = $1 and status = 'withdrawn' returning null::uuid as owner`],
  };
  const pair = q[type];
  if (!pair) return null;
  const sql = remove ? pair[0] : pair[1];
  const r = await t.query(sql, sql.includes('$2') ? [id, reason] : [id]);
  if (type === 'event') await t.query('select app.sync_event_post($1)', [id]);
  await notifyChange(t, type, id, { public: true });
  return (r.rows[0]?.owner as string | null) ?? null;
}

export const moderationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post('/reports', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } }, schema: { tags: ['moderation'], body: z.object({ targetType: z.enum(TARGETS), targetId: uuid, reason: z.enum(REASONS), detail: z.string().max(3000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      const r = await t.query(`insert into moderation_reports(reporter_id, target_type, target_id, reason, detail) values ($1,$2,$3,$4,$5) on conflict (reporter_id, target_type, target_id) do update set detail = coalesce(excluded.detail, moderation_reports.detail) returning id`,
        [a.userId, req.body.targetType, req.body.targetId, req.body.reason, req.body.detail ?? null]);
      return { id: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  app.get('/queue', { schema: { tags: ['moderation'], querystring: z.object({ status: z.enum(['open', 'investigating', 'actioned', 'dismissed']).default('open') }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'reports.manage');
      const r = await t.query(`select target_type, target_id, count(*)::int as reports, array_agg(distinct reason) as reasons, min(created_at) as first_at, array_agg(id) as report_ids,
        max(assigned_to::text) as assigned_to from moderation_reports where status = $1 group by target_type, target_id order by count(*) desc, min(created_at) limit 200`, [req.query.status]);
      return { items: r.rows.map(x => ({ targetType: x.target_type, targetId: x.target_id, reports: x.reports, reasons: x.reasons, firstReportedAt: x.first_at, reportIds: x.report_ids, assignedTo: x.assigned_to })) };
    });
  });

  app.post('/actions', { schema: { tags: ['moderation'], body: z.object({ targetType: z.enum(TARGETS), targetId: uuid, action: z.enum(['remove', 'restore', 'warn', 'suspend_user', 'suspend_business', 'dismiss']),
    reason: z.string().min(5).max(2000), reportIds: z.array(uuid).max(500).default([]) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      let affected: string | null = null;
      if (b.action === 'remove' || b.action === 'restore') affected = await applyToTarget(t, b.targetType, b.targetId, b.action === 'remove', b.reason);
      if (b.action === 'suspend_user' || (b.action === 'warn' && b.targetType === 'user')) affected = b.targetType === 'user' ? b.targetId : null;
      if (b.action === 'suspend_user') {
        if (b.targetType !== 'user') throw bad('target_must_be_user');
        await requirePerm(req, t, 'accounts.suspend');
        await t.query(`update users set status = 'suspended' where id = $1`, [b.targetId]);
        await t.query('update sessions set revoked_at = now() where user_id = $1 and revoked_at is null', [b.targetId]);
      }
      if (b.action === 'suspend_business') {
        if (b.targetType !== 'business') throw bad('target_must_be_business');
        await requirePerm(req, t, 'members.suspend');
        await t.query(`update memberships set status = 'suspended', suspended_reason = $2 where business_id = $1`, [b.targetId, b.reason]);
        affected = (await t.query(`select user_id from business_members where business_id = $1 and role = 'owner' limit 1`, [b.targetId])).rows[0]?.user_id ?? null;
      }
      if (b.action === 'warn' && !affected) {
        affected = (await t.query(`select coalesce((select author_user_id from posts where id = $1), (select author_user_id from comments where id = $1)) as u`, [b.targetId])).rows[0]?.u ?? null;
      }
      const act = await t.query(`insert into moderation_actions(report_id, actor_id, target_type, target_id, affected_user_id, action, reason) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [b.reportIds[0] ?? null, a.userId, b.targetType, b.targetId, affected, b.action, b.reason]);
      const status = b.action === 'dismiss' ? 'dismissed' : 'actioned';
      await t.query(`update moderation_reports set status = $3, resolution = $4, resolved_at = now() where target_type = $1 and target_id = $2 and status in ('open','investigating')`, [b.targetType, b.targetId, status, b.action + ': ' + b.reason]);
      if (affected && b.action !== 'dismiss' && b.action !== 'restore') await notify(t, { userId: affected, event: 'moderation.decision', title: 'A moderator took action on your content',
        body: `${b.reason}\n\nYou can appeal this decision from your account.`, link: `/account/moderation/${act.rows[0].id}`, dedupeKey: `modaction:${act.rows[0].id}` });
      await audit(t, { actor: a.userId, action: 'moderation.' + b.action, targetType: b.targetType, targetId: b.targetId, detail: { reason: b.reason, reports: b.reportIds.length } });
      return { ok: true, actionId: act.rows[0].id };
    });
  });

  app.post('/appeals', { schema: { tags: ['moderation'], body: z.object({ actionId: uuid, statement: z.string().min(10).max(3000) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      const r = await t.query('insert into moderation_appeals(action_id, user_id, statement) values ($1,$2,$3) returning id', [req.body.actionId, a.userId, req.body.statement]);
      return { id: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  app.post('/appeals/:id/decide', { schema: { tags: ['moderation'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['upheld', 'reversed']), note: z.string().min(5).max(2000) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'reports.manage');
      const ap = (await t.query(`select ap.*, ma.target_type, ma.target_id, ma.action, ma.actor_id from moderation_appeals ap join moderation_actions ma on ma.id = ap.action_id where ap.id = $1 and ap.status = 'open' for update of ap`, [req.params.id])).rows[0];
      if (!ap) throw notFound('open appeal');
      if (ap.actor_id === a.userId) throw bad('independent_reviewer_required', 'A different moderator must decide this appeal.');
      if (req.body.decision === 'reversed') {
        if (ap.action === 'remove') await applyToTarget(t, ap.target_type, ap.target_id, false, req.body.note);
        if (ap.action === 'suspend_user') await t.query(`update users set status = 'active' where id = $1 and status = 'suspended'`, [ap.target_id]);
        if (ap.action === 'suspend_business') await t.query(`update memberships set status = 'active', suspended_reason = null where business_id = $1 and status = 'suspended' and current_period_end > now()`, [ap.target_id]);
        await t.query(`insert into moderation_actions(actor_id, target_type, target_id, affected_user_id, action, reason) values ($1,$2,$3,$4,'restore',$5)`, [a.userId, ap.target_type, ap.target_id, ap.user_id, 'Appeal reversed: ' + req.body.note]);
      }
      await t.query('update moderation_appeals set status = $2, decided_by = $3, decided_at = now(), decision_note = $4 where id = $1', [ap.id, req.body.decision, a.userId, req.body.note]);
      await notify(t, { userId: ap.user_id, event: 'moderation.decision', title: req.body.decision === 'reversed' ? 'Your appeal was granted' : 'Your appeal was reviewed and the decision stands', body: req.body.note, dedupeKey: `appeal:${ap.id}` });
      await audit(t, { actor: a.userId, action: 'moderation.appeal_' + req.body.decision, targetType: ap.target_type, targetId: ap.target_id, detail: { appealId: ap.id } });
      return { ok: true };
    });
  });

  // Copyright notices can be filed by anyone, including people without an account.
  app.post('/dmca', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } }, schema: { tags: ['moderation'], body: z.object({ kind: z.enum(['notice', 'counter_notice']), relatedNoticeId: uuid.optional(),
    claimantName: z.string().min(2).max(160), claimantEmail: z.string().email(), claimantAddress: z.string().min(5).max(500), claimantPhone: z.string().max(40).optional(),
    workDescription: z.string().min(10).max(3000), targetType: z.enum(TARGETS), targetId: uuid, statementGoodFaith: z.literal(true), statementAccuracy: z.literal(true), signature: z.string().min(2).max(160) }) } }, async (req, reply) => {
    const b = req.body;
    const out = await app.db.system(async t => {
      const r = await t.query(`insert into dmca_notices(kind, related_notice_id, claimant_name, claimant_email, claimant_address, claimant_phone, work_description, target_type, target_id, statement_good_faith, statement_accuracy, signature)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,true,$10) returning id`, [b.kind, b.relatedNoticeId ?? null, b.claimantName, b.claimantEmail, b.claimantAddress, b.claimantPhone ?? null, b.workDescription, b.targetType, b.targetId, b.signature]);
      await audit(t, { actor: null, kind: 'system', action: 'dmca.' + b.kind + '_received', targetType: b.targetType, targetId: b.targetId, detail: { noticeId: r.rows[0].id } });
      return { id: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  app.post('/dmca/:id/handle', { schema: { tags: ['moderation'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['actioned', 'incomplete', 'rejected', 'restored']), note: z.string().min(3).max(1000) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'reports.manage');
      const n = (await t.query('select * from dmca_notices where id = $1 for update', [req.params.id])).rows[0];
      if (!n) throw notFound('notice');
      if (req.body.decision === 'actioned' && n.kind === 'notice') await applyToTarget(t, n.target_type, n.target_id, true, 'Copyright notice ' + n.id);
      if (req.body.decision === 'restored') await applyToTarget(t, n.target_type, n.target_id, false, 'Counter notice ' + n.id);
      await t.query('update dmca_notices set status = $2, handled_by = $3, handled_at = now() where id = $1', [n.id, req.body.decision, a.userId]);
      await t.query(`insert into moderation_actions(actor_id, target_type, target_id, action, reason) values ($1,$2,$3,$4,$5)`,
        [a.userId, n.target_type, n.target_id, req.body.decision === 'restored' ? 'dmca_restore' : req.body.decision === 'actioned' ? 'dmca_takedown' : 'dismiss', req.body.note]);
      await audit(t, { actor: a.userId, action: 'dmca.' + req.body.decision, targetType: n.target_type, targetId: n.target_id, detail: { noticeId: n.id, note: req.body.note } });
      return { ok: true };
    });
  });
};
