import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { requirePerm } from '../../lib/guard.js';
import { bad, notFound } from '../../lib/errors.js';
import type { Tx } from '../../db.js';

// RR-106 (PROMPT 18 S25-0607): the security incident register. Administrators with security.manage (and a verified sign-in) record an
// incident and add dated notes as it moves from open to contained, resolved and closed. A status change is written as a note with the old
// and new status, and the matching time (contained, resolved, closed) is set the first time the incident reaches it. Notes cannot be
// edited or deleted. Every change goes to the audit log. Emergency controls (suspend accounts, disable integrations, pause payments) stay
// on the Controls and audit tab.
export const CATEGORIES = ['account_compromise', 'unauthorized_access', 'data_exposure', 'phishing', 'malware', 'integration_compromise', 'payment_fraud', 'service_outage', 'other'] as const;
export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
const STATUSES = ['open', 'contained', 'resolved', 'closed'] as const;
const uuid = z.string().uuid();
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d ? String(d) : null);

const out = (r: any) => ({ id: r.id, title: r.title, category: r.category, severity: r.severity, status: r.status, summary: r.summary, detectedAt: iso(r.detected_at),
  affectedUsers: r.affected_users, affectedRecords: r.affected_records, ownerUserId: r.owner_user_id, owner: r.owner_name ?? null, reportedBy: r.reporter_name ?? null,
  containedAt: iso(r.contained_at), resolvedAt: iso(r.resolved_at), closedAt: iso(r.closed_at), createdAt: iso(r.created_at), updatedAt: iso(r.updated_at), notes: r.notes });
const SELECT = `select i.*, o.display_name owner_name, rp.display_name reporter_name, (select count(*)::int from security_incident_notes n where n.incident_id = i.id) notes
  from security_incidents i left join users o on o.id = i.owner_user_id join users rp on rp.id = i.reported_by`;

async function staff(t: Tx, id: string | undefined) {
  if (!id) return null;
  const ok = (await t.query(`select exists (select 1 from app.security_staff() s where s.user_id = $1) ok`, [id])).rows[0]?.ok;
  if (!ok) throw bad('owner_not_staff', 'Choose an owner from the administrators who handle security.');
  return id;
}

export const incidentRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { schema: { querystring: z.object({ status: z.enum([...STATUSES, 'active', 'all']).default('active') }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      const s = req.query.status;
      const where = s === 'all' ? '' : s === 'active' ? `where i.status in ('open', 'contained')` : `where i.status = $1`;
      const rows = (await t.query(`${SELECT} ${where} order by case i.severity when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end, i.detected_at desc limit 500`,
        s === 'all' || s === 'active' ? [] : [s])).rows;
      const counts = (await t.query(`select status, count(*)::int n from security_incidents group by status`)).rows;
      const owners = (await t.query('select user_id, display_name from app.security_staff()')).rows.map(o => ({ userId: o.user_id, name: o.display_name }));
      return { status: s, owners, counts: Object.fromEntries(STATUSES.map(k => [k, counts.find(c => c.status === k)?.n ?? 0])), incidents: rows.map(out) };
    });
  });

  app.post('/', { schema: { body: z.object({ title: z.string().trim().min(3).max(160), category: z.enum(CATEGORIES), severity: z.enum(SEVERITIES), summary: z.string().trim().min(5).max(4000),
    detectedAt: z.string().datetime({ offset: true }), affectedUsers: z.number().int().min(0).optional(), affectedRecords: z.number().int().min(0).optional(), ownerUserId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const r = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      if (new Date(b.detectedAt).getTime() > Date.now() + 5 * 60000) throw bad('detected_in_future', 'The detection time cannot be in the future.');
      const owner = await staff(t, b.ownerUserId);
      const row = (await t.query(`insert into security_incidents(title, category, severity, summary, detected_at, affected_users, affected_records, owner_user_id, reported_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`, [b.title, b.category, b.severity, b.summary, b.detectedAt, b.affectedUsers ?? null, b.affectedRecords ?? null, owner, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'incident.open', targetType: 'security_incident', targetId: row.id, detail: { title: b.title, category: b.category, severity: b.severity } });
      return row;
    });
    return reply.code(201).send({ id: r.id });
  });

  app.get('/:id', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      const r = (await t.query(`${SELECT} where i.id = $1`, [req.params.id])).rows[0];
      if (!r) throw notFound('incident');
      const notes = (await t.query(`select n.*, u.display_name author from security_incident_notes n join users u on u.id = n.author_user_id where n.incident_id = $1 order by n.created_at, n.id`, [r.id])).rows;
      return { incident: out(r), notes: notes.map(n => ({ id: n.id, body: n.body, author: n.author, statusFrom: n.status_from, statusTo: n.status_to, at: iso(n.created_at) })) };
    });
  });

  // Details that change as the work goes on: severity, owner, counts and summary. The status changes only through a note.
  app.patch('/:id', { schema: { params: z.object({ id: uuid }), body: z.object({ severity: z.enum(SEVERITIES).optional(), ownerUserId: uuid.nullable().optional(),
    affectedUsers: z.number().int().min(0).nullable().optional(), affectedRecords: z.number().int().min(0).nullable().optional(), summary: z.string().trim().min(5).max(4000).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      const cur = (await t.query('select * from security_incidents where id = $1', [req.params.id])).rows[0];
      if (!cur) throw notFound('incident');
      const owner = b.ownerUserId === undefined ? cur.owner_user_id : b.ownerUserId === null ? null : await staff(t, b.ownerUserId);
      await t.query(`update security_incidents set severity = $2, owner_user_id = $3, affected_users = $4, affected_records = $5, summary = $6, updated_at = now() where id = $1`,
        [cur.id, b.severity ?? cur.severity, owner, b.affectedUsers === undefined ? cur.affected_users : b.affectedUsers, b.affectedRecords === undefined ? cur.affected_records : b.affectedRecords, b.summary ?? cur.summary]);
      await audit(t, { actor: a.userId, action: 'incident.update', targetType: 'security_incident', targetId: cur.id, detail: b });
      return { ok: true };
    });
  });

  app.post('/:id/notes', { schema: { params: z.object({ id: uuid }), body: z.object({ body: z.string().trim().min(2).max(4000), status: z.enum(STATUSES).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const r = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      const cur = (await t.query('select * from security_incidents where id = $1 for update', [req.params.id])).rows[0];
      if (!cur) throw notFound('incident');
      if (cur.status === 'closed' && b.status !== 'open') throw bad('incident_closed', 'This incident is closed. Reopen it to add notes.');
      const to = b.status && b.status !== cur.status ? b.status : null;
      const n = (await t.query(`insert into security_incident_notes(incident_id, author_user_id, body, status_from, status_to) values ($1,$2,$3,$4,$5) returning id, created_at`,
        [cur.id, a.userId, b.body, to ? cur.status : null, to])).rows[0];
      if (to) await t.query(`update security_incidents set status = $2, updated_at = now(),
          contained_at = case when $2 in ('contained', 'resolved', 'closed') then coalesce(contained_at, now()) else contained_at end,
          resolved_at = case when $2 in ('resolved', 'closed') then coalesce(resolved_at, now()) else resolved_at end,
          closed_at = case when $2 = 'closed' then now() when $2 = 'open' then null else closed_at end where id = $1`, [cur.id, to]);
      else await t.query('update security_incidents set updated_at = now() where id = $1', [cur.id]);
      await audit(t, { actor: a.userId, action: to ? 'incident.status' : 'incident.note', targetType: 'security_incident', targetId: cur.id, detail: to ? { from: cur.status, to } : { noteId: n.id } });
      return { id: n.id, status: to ?? cur.status };
    });
    return reply.code(201).send(r);
  });
};
