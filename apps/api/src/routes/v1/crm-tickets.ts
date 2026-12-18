import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import type { Tx } from '../../db.js';

// RR-116 (C21-0296; matching member app R-121): customer support tickets on a CRM contact. Subject (what the customer needs), details,
// priority Urgent, High, Normal or Low, and the channel it came in on. Status moves only along the allowed steps: Open to Waiting on
// customer or Resolved; Waiting to Open or Resolved; Resolved to Closed or Open; Closed to Open. Resolving sets the resolved date and
// reopening clears it. Notes are dated and kept as written. Every change goes on the contact's timeline.
const uuid = z.string().uuid();
const PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const;
const CHANNELS = ['email', 'phone', 'in_person', 'website', 'message', 'other'] as const;
const STATUSES = ['open', 'waiting', 'resolved', 'closed'] as const;
const MOVES: Record<string, string[]> = { open: ['waiting', 'resolved'], waiting: ['open', 'resolved'], resolved: ['closed', 'open'], closed: ['open'] };
const PRIORITY_LABEL: Record<string, string> = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };
const CHANNEL_LABEL: Record<string, string> = { email: 'Email', phone: 'Phone', in_person: 'In person', website: 'Website', message: 'THE NET message', other: 'Other' };
const STATUS_LABEL: Record<string, string> = { open: 'Open', waiting: 'Waiting on customer', resolved: 'Resolved', closed: 'Closed' };
const VIEWS = { active: `t.status in ('open','waiting')`, resolved: `t.status = 'resolved'`, closed: `t.status = 'closed'`, all: 'true' } as const;
const ORDER = `case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.created_at asc`;

async function role(t: Tx, businessId: string) {
  const r = (await t.query('select app.biz_role($1) as r, app.admin_granted($1) as g', [businessId])).rows[0];
  if (!r.r && !r.g) throw forbidden();
  return r.r as string | null;
}
const iso = (d: any) => (d ? new Date(d).toISOString() : null);
const view = (x: any) => ({ id: x.id, contactId: x.contact_id, contactName: x.contact_name ?? null, subject: x.subject, description: x.description, priority: x.priority,
  channel: x.channel, status: x.status, resolvedAt: iso(x.resolved_at), createdAt: iso(x.created_at), updatedAt: iso(x.updated_at) });
const SEL = `select t.*, nullif(trim(concat_ws(' ', c.first_name, c.last_name)), '') as contact_name from crm_tickets t join crm_contacts c on c.id = t.contact_id`;
const WORKERS = ['owner', 'manager', 'sales_rep'];

export const crmTicketRoutes: FastifyPluginAsyncZod = async (app) => {
  const P = z.object({ businessId: uuid });
  const log = (t: Tx, x: any, body: string, actor: string) => t.query(`insert into crm_activities(business_id, contact_id, kind, body, actor_user_id, owner_user_id) values ($1,$2,'note',$3,$4,$5)`,
    [x.business_id, x.contact_id, body, actor, x.owner_user_id]);

  app.get('/:businessId/tickets', { schema: { tags: ['crm'], params: P, querystring: z.object({ view: z.enum(['active', 'resolved', 'closed', 'all']).default('active'), contactId: uuid.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const args = [req.params.businessId, req.query.contactId ?? null];
      const scope = `t.business_id = $1 and ($2::uuid is null or t.contact_id = $2)`;
      const counts = (await t.query(`select count(*) filter (where t.status in ('open','waiting'))::int active, count(*) filter (where t.status = 'resolved')::int resolved,
        count(*) filter (where t.status = 'closed')::int closed, count(*)::int "all" from crm_tickets t where ${scope}`, args)).rows[0];
      const rows = (await t.query(`${SEL} where ${scope} and ${VIEWS[req.query.view]} order by ${ORDER} limit 300`, args)).rows;
      return { view: req.query.view, counts, tickets: rows.map(view) };
    });
  });

  app.post('/:businessId/tickets', { schema: { tags: ['crm'], params: P, body: z.object({ contactId: uuid, subject: z.string().trim().min(1).max(160),
    description: z.string().trim().max(4000).optional(), priority: z.enum(PRIORITIES).default('normal'), channel: z.enum(CHANNELS) }) } }, async (req, reply) => {
    const u = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!WORKERS.includes(r ?? '')) throw forbidden();
      const c = (await t.query('select id, owner_user_id from crm_contacts where id = $1 and business_id = $2 and merged_into is null', [b.contactId, req.params.businessId])).rows[0];
      if (!c) throw notFound('contact');
      const x = (await t.query(`insert into crm_tickets(business_id, contact_id, subject, description, priority, channel, owner_user_id, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
        [req.params.businessId, b.contactId, b.subject, b.description || null, b.priority, b.channel, c.owner_user_id ?? (r === 'sales_rep' ? u.userId : null), u.userId])).rows[0];
      await log(t, x, `Support ticket opened: ${x.subject} (${PRIORITY_LABEL[x.priority]} priority, by ${CHANNEL_LABEL[x.channel]})`, u.userId);
      return view(x);
    });
    return reply.code(201).send(out);
  });

  app.get('/:businessId/tickets/:id', { schema: { tags: ['crm'], params: P.extend({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const x = (await t.query(`${SEL} where t.id = $1 and t.business_id = $2`, [req.params.id, req.params.businessId])).rows[0];
      if (!x) throw notFound('ticket');
      const notes = (await t.query(`select n.id, n.body, n.created_at from crm_ticket_notes n where n.ticket_id = $1 order by n.created_at`, [x.id])).rows;
      return { ...view(x), allowedMoves: MOVES[x.status], notes: notes.map(n => ({ id: n.id, body: n.body, createdAt: iso(n.created_at) })) };
    });
  });

  app.patch('/:businessId/tickets/:id', { schema: { tags: ['crm'], params: P.extend({ id: uuid }), body: z.object({ subject: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(4000).optional(), priority: z.enum(PRIORITIES).optional(), channel: z.enum(CHANNELS).optional(), status: z.enum(STATUSES).optional() }) } }, async (req) => {
    const u = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!WORKERS.includes(r ?? '')) throw forbidden();
      const cur = (await t.query('select * from crm_tickets where id = $1 and business_id = $2 for update', [req.params.id, req.params.businessId])).rows[0];
      if (!cur) throw notFound('ticket');
      const move = b.status && b.status !== cur.status ? b.status : null;
      if (move && !(MOVES[cur.status] ?? []).includes(move)) throw bad('ticket_move_not_allowed', `A ticket that is ${STATUS_LABEL[cur.status]} cannot move to ${STATUS_LABEL[move]}.`);
      const edits = (['subject', 'description', 'priority', 'channel'] as const).filter(k => b[k] !== undefined && (b[k] || null) !== cur[k]);
      if (!edits.length && !move) throw bad('nothing_to_change', 'Nothing to change.');
      const x = (await t.query(`update crm_tickets set subject = coalesce($3, subject), description = case when $4::text is null then description else nullif($4, '') end,
          priority = coalesce($5, priority), channel = coalesce($6, channel), status = coalesce($7, status) where id = $1 and business_id = $2 returning *`,
        [cur.id, cur.business_id, b.subject ?? null, b.description ?? null, b.priority ?? null, b.channel ?? null, move])).rows[0];
      if (!x) throw forbidden();
      if (edits.length) await log(t, x, `Support ticket changed: ${x.subject} (${PRIORITY_LABEL[x.priority]} priority, by ${CHANNEL_LABEL[x.channel]})`, u.userId);
      if (move) await log(t, x, `Support ticket ${move === 'open' ? 'reopened' : `marked ${STATUS_LABEL[move]}`}: ${x.subject}`, u.userId);
      return view(x);
    });
  });

  app.post('/:businessId/tickets/:id/notes', { schema: { tags: ['crm'], params: P.extend({ id: uuid }), body: z.object({ body: z.string().trim().min(1).max(4000) }) } }, async (req, reply) => {
    const u = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!WORKERS.includes(r ?? '')) throw forbidden();
      const x = (await t.query('select * from crm_tickets where id = $1 and business_id = $2', [req.params.id, req.params.businessId])).rows[0];
      if (!x) throw notFound('ticket');
      const n = (await t.query('insert into crm_ticket_notes(ticket_id, body, author_user_id) values ($1,$2,$3) returning *', [x.id, req.body.body, u.userId])).rows[0];
      await log(t, x, `Support ticket note on ${x.subject}: ${req.body.body}`, u.userId);
      return { id: n.id, body: n.body, createdAt: iso(n.created_at) };
    });
    return reply.code(201).send(out);
  });
};
