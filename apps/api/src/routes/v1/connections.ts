// V30 0044 member connections (collaboration invitations), ported from V30 routes/v1/benefits.ts. A member business invites another
// to work together on something, names the role it wants the other business to play and a deadline. The other business accepts,
// declines or suggests changes; either side can revoke. Card exchanges are the existing /v1/cards routes.
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, forbidden } from '../../lib/errors.js';
import { requireBizRole } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import { audit } from '../../lib/audit.js';
import type { Tx } from '../../db.js';

const uuid = z.string().uuid(), instant = z.string().datetime({ offset: true });
const biz = z.object({ businessId: uuid });
const manage = ['owner', 'manager'];
const MSG: Record<string, string> = {
  connection_not_eligible: 'Both businesses need an active membership, and you need to manage the sending business.',
  invalid_proposal: 'Say what the work is, the role you want them to play, and a deadline in the future.',
  connection_already_open: 'You already have an open invitation or collaboration with this business.',
  connection_unavailable: 'That invitation is not available.',
  proposal_changed: 'This invitation changed. Refresh the page and try again.',
  proposal_expired: 'The deadline on this invitation has passed. Suggest a new deadline instead.',
  invalid_action: 'That step is not available for this invitation now.',
};
const ACTION_WORD: Record<string, string> = { accept: 'accepted your invitation to collaborate', decline: 'declined your invitation to collaborate', counter: 'suggested changes to a collaboration', revoke: 'ended a collaboration with you', complete: 'marked your collaboration done' };
async function memberBiz(t: Tx, id: string) {
  await requireBizRole(t, id, manage);
  if (!(await t.query('select app.biz_in_assoc($1) and app.biz_listed($1) ok', [id])).rows[0].ok) throw forbidden('membership_required');
}
async function connectionNotice(t: Tx, b: string, id: string, title: string, revision: string) {
  for (const row of (await t.query('select * from app.biz_leads($1) as uid', [b])).rows)
    await notify(t, { userId: row.uid, event: 'member.connection', title, link: '/portal/connections', dedupeKey: 'connection:' + id + ':' + revision + ':' + row.uid });
}
const fail = (code: string) => bad(code, MSG[code] ?? 'That did not go through.');

export const connectionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/:businessId', { schema: { tags: ['connections'], params: biz } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const id = req.params.businessId; await requireBizRole(t, id, manage);
      const rows = (await t.query('select app.member_connection_view(id,$1) connection from member_connections where sender_id=$1 or recipient_id=$1 order by changed_at desc limit 200', [id])).rows;
      const connections = rows.map(x => x.connection).filter(Boolean);
      const completed = (await t.query(`select count(*)::int n from member_connections where status = 'completed' and (sender_id = $1 or recipient_id = $1)`, [id])).rows[0].n as number;
      return { connections, completed };
    });
  });
  app.post('/:businessId', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } }, schema: { tags: ['connections'], params: biz, body: z.object({
    recipientId: uuid, purpose: z.string().trim().min(3).max(2000), role: z.string().trim().min(1).max(160), deadline: instant }) } }, async (req, reply) => {
    const u = req.requireUser(), id = req.params.businessId, b = req.body;
    const result = await app.db.tx(req.ctx(), async t => {
      await memberBiz(t, id);
      const x = (await t.query('select app.create_member_connection($1,$2,$3,$4,$5) result', [id, b.recipientId, b.purpose, b.role, b.deadline])).rows[0].result;
      if (x.error) throw fail(x.error);
      await audit(t, { actor: u.userId, action: 'connection.create', targetType: 'member_connection', targetId: x.id, businessId: id });
      const from = (await t.query('select display_name from businesses where id=$1', [id])).rows[0]?.display_name ?? 'A member business';
      await connectionNotice(t, b.recipientId, x.id, `${from} invited you to collaborate`, '1');
      return x;
    });
    return reply.code(201).send(result);
  });
  app.post('/:businessId/:id', { schema: { tags: ['connections'], params: biz.extend({ id: uuid }), body: z.object({ revision: z.number().int().positive(),
    action: z.enum(['accept', 'decline', 'counter', 'revoke', 'complete']), outcome: z.string().trim().max(500).optional(), purpose: z.string().trim().min(3).max(2000).optional(), role: z.string().trim().min(1).max(160).optional(), deadline: instant.optional() }) } }, async (req) => {
    const u = req.requireUser(), id = req.params.businessId, b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, id, manage);
      const x = (await t.query('select app.change_member_connection($1,$2,$3,$4,$5,$6,$7) result', [req.params.id, id, b.revision, b.action, b.action === 'complete' ? (b.outcome ?? null) : (b.purpose ?? null), b.role ?? null, b.deadline ?? null])).rows[0].result;
      if (x.error) throw fail(x.error);
      await audit(t, { actor: u.userId, action: 'connection.' + b.action, targetType: 'member_connection', targetId: x.id, businessId: id });
      const from = (await t.query('select display_name from businesses where id=$1', [id])).rows[0]?.display_name ?? 'A member business';
      await connectionNotice(t, x.partnerId, x.id, `${from} ${ACTION_WORD[b.action]}`, String(b.revision + 1));
      return { ok: true };
    });
  });
};
