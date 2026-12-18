import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { verifyPassword } from '../../security/password.js';
import { audit } from '../../lib/audit.js';
import { notify } from '../../lib/notify.js';
import { bad, conflict, forbidden, notFound, unauthorized } from '../../lib/errors.js';
import { requireBizRole, requirePerm } from '../../lib/guard.js';

// RR-63 (V8 0038 and 0041, simple form). Members file privacy requests and confirm them with their password; member support fulfils them.
// A copy of account data is encrypted and downloadable by the member for 72 hours. Deletion keeps its own flow (Settings, Account, Delete your account).
const EXPORT_HOURS = 72;
const KINDS = ['export', 'correct', 'opt_out_sale_share'] as const;
const view = (p: any) => ({ id: p.id, kind: p.kind, status: p.status, detail: p.detail, dueAt: p.due_at, createdAt: p.created_at, completedAt: p.completed_at,
  resolution: p.resolution_note, verifiedAt: p.subject_verified_at, fulfilledAt: p.fulfilled_at, exportExpiresAt: p.export_expires_at,
  exportAvailable: !!p.export_enc && new Date(p.export_expires_at) > new Date(), correction: p.correction });

export const privacyRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/requests', { schema: { tags: ['privacy'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => ({ requests: (await t.query('select * from privacy_requests where user_id = $1 order by created_at desc', [a.userId])).rows.map(view) }));
  });

  app.post('/requests', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } }, schema: { tags: ['privacy'], body: z.object({ kind: z.enum([...KINDS, 'delete']),
    detail: z.string().trim().max(2000).optional(), correctionName: z.string().trim().min(1).max(120).optional(), correctionHeadline: z.string().trim().max(200).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.kind === 'delete') throw bad('use_account_deletion', 'To delete your account, use Delete your account in Settings, Account.');
    const correction = b.kind === 'correct' ? { ...(b.correctionName ? { displayName: b.correctionName } : {}), ...(b.correctionHeadline !== undefined ? { headline: b.correctionHeadline } : {}) } : null;
    if (b.kind === 'correct' && !Object.keys(correction!).length) throw bad('correction_required', 'Give the name or headline as it should read.');
    const out = await app.db.tx(req.ctx(), async t => {
      if ((await t.query(`select 1 from privacy_requests where user_id = $1 and kind = $2 and status in ('received','verifying','in_progress')`, [a.userId, b.kind])).rowCount) throw conflict('request_open', 'You already have an open request of this kind.');
      const p = (await t.query('insert into privacy_requests(user_id, kind, detail, correction) values ($1,$2,$3,$4) returning *', [a.userId, b.kind, b.detail || null, correction])).rows[0];
      await audit(t, { actor: a.userId, action: 'privacy.requested', targetType: 'privacy_request', targetId: p.id, detail: { kind: p.kind } });
      return view(p);
    });
    return reply.code(201).send(out);
  });

  app.post('/requests/:id/verify', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } }, schema: { tags: ['privacy'], params: z.object({ id: z.string().uuid() }), body: z.object({ password: z.string().min(1).max(256) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const u = (await t.query('select u.password_hash, u.email_verified_at, (m.enabled_at is not null) mfa from users u left join user_mfa m on m.user_id = u.id where u.id = $1', [a.userId])).rows[0];
      if (u?.mfa && !a.mfa) throw forbidden('mfa_required', 'Finish two-step sign-in first.');
      if (!u?.password_hash || !(await verifyPassword(u.password_hash, req.body.password))) throw unauthorized('password_invalid');
      if (!(await t.query('select app.privacy_subject_verified($1) ok', [req.params.id])).rows[0]?.ok) throw notFound('open privacy request');
      await audit(t, { actor: a.userId, action: 'privacy.subject_verified', targetType: 'privacy_request', targetId: req.params.id });
      return { ok: true };
    });
  });

  app.get('/requests/:id/export', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } }, schema: { tags: ['privacy'], params: z.object({ id: z.string().uuid() }) } }, async (req, reply) => {
    const a = req.requireUser();
    const data = await app.db.tx(req.ctx(), async t => {
      const p = (await t.query(`select id, export_enc from privacy_requests where id = $1 and user_id = $2 and kind = 'export' and fulfilled_at is not null and export_expires_at > now()`, [req.params.id, a.userId])).rows[0];
      if (!p?.export_enc) throw notFound('available copy');
      await audit(t, { actor: a.userId, action: 'privacy.export_downloaded', targetType: 'privacy_request', targetId: p.id });
      return JSON.parse(app.crypto.decrypt(p.export_enc, `privacy:${p.id}:${a.userId}`));
    });
    return reply.header('cache-control', 'private, no-store').header('content-disposition', `attachment; filename="thenet-account-data-${req.params.id.slice(0, 8)}.json"`).send(data);
  });

  // RR-131 (S25-0581; matching member app R-133): export rights after a membership ends. The owner or manager of a business whose
  // membership is suspended, canceled or expired, or whose application was not approved, downloads its records at once, with no staff
  // step. Reading only: nothing is changed or deleted. Everyone else gets an empty list and 403 on the download.
  const STATE: Record<string, string> = { suspended: 'Membership suspended', canceled: 'Membership canceled', expired: 'Membership expired', not_approved: 'Application not approved' };
  app.get('/ended-export', { schema: { tags: ['privacy'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => ({ businesses: (await t.query('select * from app.ended_export_businesses()')).rows
      .map(x => ({ businessId: x.business_id, name: x.name, role: x.role, state: x.state, stateLabel: STATE[x.state] ?? x.state })) }));
  });
  app.get('/ended-export/:businessId', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } }, schema: { tags: ['privacy'], params: z.object({ businessId: z.string().uuid() }) } }, async (req, reply) => {
    const a = req.requireUser();
    const data = await app.db.tx(req.ctx(), async t => {
      const ok = (await t.query('select 1 from app.ended_export_businesses() where business_id = $1', [req.params.businessId])).rowCount;
      if (!ok) throw forbidden('export_not_available', 'This download is for the owner or a manager of a business whose membership has ended.');
      const d = (await t.query('select app.ended_membership_export($1) d', [req.params.businessId])).rows[0].d;
      await audit(t, { actor: a.userId, action: 'privacy.ended_export_downloaded', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId });
      return d;
    });
    return reply.header('cache-control', 'private, no-store').header('content-disposition', `attachment; filename="thenet-business-data-${req.params.businessId.slice(0, 8)}.json"`).send(data);
  });

  // Matchmaking discovery: an owner or manager can keep the business out of "Find me someone like this" suggestions.
  app.get('/match-discovery', { schema: { tags: ['privacy'], querystring: z.object({ businessId: z.string().uuid() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      return { businessId: req.query.businessId, enabled: (await t.query('select match_discovery_enabled e from businesses where id = $1', [req.query.businessId])).rows[0].e };
    });
  });
  app.put('/match-discovery', { schema: { tags: ['privacy'], body: z.object({ businessId: z.string().uuid(), enabled: z.boolean() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b.businessId, ['owner', 'manager']);
      await t.query('update businesses set match_discovery_enabled = $2 where id = $1', [b.businessId, b.enabled]);
      await audit(t, { actor: a.userId, action: 'privacy.match_discovery', targetType: 'business', targetId: b.businessId, businessId: b.businessId, detail: { enabled: b.enabled } });
      return { ok: true, enabled: b.enabled };
    });
  });

  // Member support review.
  app.get('/review', { schema: { tags: ['privacy'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'support.manage');
    const r = (await t.query(`select p.*, u.display_name, u.email from privacy_requests p join users u on u.id = p.user_id order by (p.status in ('completed','denied')), p.due_at limit 200`)).rows;
    return { requests: r.map(p => ({ ...view(p), member: { id: p.user_id, name: p.display_name, email: p.email } })) };
  }));
  app.patch('/review/:id', { schema: { tags: ['privacy'], params: z.object({ id: z.string().uuid() }), body: z.object({ status: z.enum(['in_progress', 'completed', 'denied']), resolution: z.string().trim().min(10).max(2000) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'support.manage');
      const p = (await t.query('select * from privacy_requests where id = $1 for update', [req.params.id])).rows[0];
      if (!p) throw notFound('privacy request');
      if (['completed', 'denied'].includes(p.status)) throw conflict('request_closed');
      if (p.user_id === a.userId) throw forbidden('independent_review_required', 'Another staff member must handle your own request.');
      const fresh = p.subject_verified_at && Date.now() - new Date(p.subject_verified_at).getTime() <= 7 * 864e5;
      if (b.status !== 'denied' && !fresh) throw bad('subject_verification_required', 'The member must confirm this request with their password first.');
      if (b.status === 'completed') {
        if (p.status !== 'in_progress') throw bad('review_required', 'Move the confirmed request to in progress before completing it.');
        if (p.kind === 'export') {
          const snap = (await t.query('select app.privacy_account_snapshot($1) s', [p.id])).rows[0].s;
          const enc = app.crypto.encrypt(JSON.stringify(snap), `privacy:${p.id}:${p.user_id}`);
          await t.query('update privacy_requests set export_enc = $2, export_expires_at = now() + make_interval(hours => $3), fulfilled_at = now() where id = $1', [p.id, enc, EXPORT_HOURS]);
        } else if (p.kind === 'correct') {
          if (!(await t.query('select app.privacy_apply_correction($1) ok', [p.id])).rows[0]?.ok) throw bad('correction_not_applied');
          await t.query('update privacy_requests set fulfilled_at = now() where id = $1', [p.id]);
        } else await t.query('update privacy_requests set fulfilled_at = now() where id = $1', [p.id]);
      }
      await t.query(`update privacy_requests set status = $2, resolution_note = $3, handled_by = $4, completed_at = case when $2 in ('completed','denied') then now() else null end where id = $1`, [p.id, b.status, b.resolution, a.userId]);
      if (b.status !== 'in_progress') await notify(t, { userId: p.user_id, event: 'privacy.request', title: b.status === 'completed' ? (p.kind === 'export' ? `Your account data copy is ready for ${EXPORT_HOURS} hours` : 'Your privacy request is complete') : 'Your privacy request was declined',
        body: b.resolution.slice(0, 200), link: '/portal/settings?tab=account#privacy', dedupeKey: `privacy:${p.id}:${b.status}` });
      await audit(t, { actor: a.userId, action: 'privacy.reviewed', targetType: 'privacy_request', targetId: p.id, detail: { status: b.status } });
      return { ok: true };
    });
  });

  // Copies are kept only for their window; this removes expired ones (run by the worker hourly).
  app.post('/review/expire-copies', { schema: { tags: ['privacy'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'support.manage');
    return { removed: (await t.query('update privacy_requests set export_enc = null, export_expires_at = null where export_expires_at <= now() and export_enc is not null')).rowCount };
  }));
};
