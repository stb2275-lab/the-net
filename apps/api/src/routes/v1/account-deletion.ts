import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, conflict, notFound } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';

// Account deletion requests (Prompt 16; app store rule for in-app deletion). Registered under /v1.
const uuid = z.string().uuid();
const view = (r: any) => r ? ({ id: r.id, status: r.status, reason: r.reason, client: r.client, requestedAt: r.requested_at, cancelledAt: r.cancelled_at, completedAt: r.completed_at }) : null;
const WHAT = 'Completing a request removes your sign-in, name, email address, photo, followers and devices from your account and ends every session. Records that belong to a business, such as its listing, posts and reports, stay with the business. THE NET\'s office completes requests; until then you can cancel.';

export const accountDeletionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/auth/me/deletion-request', { schema: { tags: ['auth'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select * from account_deletion_requests where user_id = $1 order by requested_at desc limit 1', [a.userId])).rows[0];
      const sole = (await t.query('select * from app.sole_owned_businesses($1)', [a.userId])).rows;
      return { request: view(r), soleOwnerOf: sole.map(s => ({ id: s.id, name: s.name })), whatHappens: WHAT };
    });
  });

  app.post('/auth/me/deletion-request', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } }, schema: { tags: ['auth'], body: z.object({ confirm: z.literal(true), reason: z.string().trim().max(1000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      if ((await t.query(`select 1 from account_deletion_requests where user_id = $1 and status = 'requested'`, [a.userId])).rowCount) throw conflict('request_open', 'You already asked for your account to be deleted.');
      const r = (await t.query(`insert into account_deletion_requests(user_id, reason, client) values ($1,$2,$3) returning *`, [a.userId, req.body.reason || null, a.client])).rows[0];
      const ended = (await t.query('update sessions set revoked_at = now() where user_id = $1 and id <> $2 and revoked_at is null', [a.userId, a.sessionId])).rowCount;
      await audit(t, { actor: a.userId, action: 'account.deletion_request', targetType: 'account_deletion_request', targetId: r.id, detail: { client: a.client, sessionsEnded: ended } });
      return { request: view(r), otherSessionsEnded: ended, whatHappens: WHAT };
    });
    return reply.code(201).send(out);
  });

  app.post('/auth/me/deletion-request/cancel', { schema: { tags: ['auth'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`update account_deletion_requests set status = 'cancelled', cancelled_at = now() where user_id = $1 and status = 'requested' returning *`, [a.userId])).rows[0];
      if (!r) throw notFound('request');
      await audit(t, { actor: a.userId, action: 'account.deletion_cancel', targetType: 'account_deletion_request', targetId: r.id, detail: {} });
      return { request: view(r) };
    });
  });

  app.get('/admin/deletion-requests', { schema: { tags: ['admin'], querystring: z.object({ status: z.enum(['requested', 'completed', 'cancelled']).default('requested') }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'members.suspend');
      const rows = (await t.query(`select r.*, u.display_name, u.email from account_deletion_requests r left join users u on u.id = r.user_id
        where r.status = $1 order by r.requested_at limit 500`, [req.query.status])).rows;
      const out = [];
      for (const r of rows) out.push({ ...view(r), officeNote: r.office_note, user: { id: r.user_id, name: r.display_name, email: r.email },
        soleOwnerOf: r.status === 'requested' ? (await t.query('select * from app.sole_owned_businesses($1)', [r.user_id])).rows.map((s: any) => ({ id: s.id, name: s.name })) : [] });
      return { requests: out };
    });
  });

  app.post('/admin/deletion-requests/:id/complete', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: z.object({ confirm: z.literal(true), note: z.string().trim().max(1000).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'members.suspend');
      let uid: string | null;
      try { uid = (await t.query('select app.complete_account_deletion($1,$2) u', [req.params.id, req.body.note || null])).rows[0].u; }
      catch (e: any) { if (e.message === 'not_open') throw bad('not_open', 'This request is no longer open.'); throw e; }
      if (!uid) throw notFound('request');
      await audit(t, { actor: a.userId, action: 'account.deletion_complete', targetType: 'account_deletion_request', targetId: req.params.id, detail: { user: uid } });
      return { ok: true };
    });
  });
};
