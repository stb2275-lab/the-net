import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';

// RR-118 (PROMPT 18 S25-0598): central management of CRM permissions in the administrative console. One place shows what each CRM role
// can do, every member business's team with each person's CRM role, and the time-limited break-glass access grants that let an
// administrator into a member's private CRM. The office can change a person's role or remove their access, with a written reason that is
// kept in the audit log; the owner of a business cannot be changed or removed here. A security administrator can end an access grant early.
const uuid = z.string().uuid();
export const CRM_ROLES = [
  { role: 'owner', label: 'Owner', read: 'Every record', write: 'Every record', other: 'Manages the team.' },
  { role: 'manager', label: 'Manager', read: 'Every record', write: 'Every record', other: 'Pipelines, deletes and reassignment.' },
  { role: 'sales_rep', label: 'Sales representative', read: 'Records assigned to them or to no one', write: 'Records assigned to them or to no one', other: 'Cannot delete.' },
  { role: 'assistant', label: 'Assistant', read: 'Every record', write: 'Notes only', other: 'Cannot add or change contacts or deals.' },
  { role: 'finance', label: 'Finance', read: 'Every record', write: 'None', other: 'Cannot add or change contacts or deals.' },
];
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

export const crmPermissionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { schema: { tags: ['admin'], querystring: z.object({ q: z.string().trim().max(120).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!a.mfa) throw forbidden('mfa_required', 'Verify with your authenticator app to use administrative tools.');
      const perm = (await t.query(`select app.has_perm('members.read') m, app.has_perm('security.manage') s, app.has_perm('members.approve') c`)).rows[0];
      if (!perm.m && !perm.s) throw forbidden();
      const q = req.query.q ? `%${req.query.q}%` : null;
      const rows = (await t.query(`select b.id business_id, b.display_name business, b.slug, (b.status = 'active' and app.biz_listed(b.id)) listed, bm.user_id, bm.role, bm.added_at, p.display_name person
        from business_members bm join businesses b on b.id = bm.business_id left join public_people p on p.id = bm.user_id
        where $2 and bm.status = 'active' and b.association_id = app.cur_assoc() and ($1::text is null or b.display_name ilike $1 or p.display_name ilike $1)
        order by b.display_name, case bm.role when 'owner' then 0 when 'manager' then 1 when 'sales_rep' then 2 when 'assistant' then 3 else 4 end, p.display_name limit 600`, [q, perm.m])).rows;
      const teams = new Map<string, any>();
      for (const r of rows) {
        const x = teams.get(r.business_id) ?? { businessId: r.business_id, name: r.business, slug: r.slug, listed: !!r.listed, people: [] as any[] };
        x.people.push({ userId: r.user_id, name: r.person ?? 'Member', role: r.role, since: iso(r.added_at) });
        teams.set(r.business_id, x);
      }
      const byRole = (await t.query(`select bm.role, count(*)::int n from business_members bm join businesses b on b.id = bm.business_id
        where $1 and bm.status = 'active' and b.association_id = app.cur_assoc() group by bm.role`, [perm.m])).rows;
      const grants = (await t.query(`select g.id, g.business_id, b.display_name business, g.admin_user_id, p.display_name admin, g.reason, g.created_at, g.expires_at, g.revoked_at
        from admin_access_grants g join businesses b on b.id = g.business_id left join public_people p on p.id = g.admin_user_id
        where b.association_id = app.cur_assoc() order by g.created_at desc limit 100`)).rows;
      const now = Date.now();
      return {
        roles: CRM_ROLES, counts: Object.fromEntries(CRM_ROLES.map(r => [r.role, byRole.find(x => x.role === r.role)?.n ?? 0])),
        canSeeTeams: !!perm.m, teams: [...teams.values()], canChange: !!perm.c, canRevokeGrants: !!perm.s,
        grants: grants.map(g => ({ id: g.id, businessId: g.business_id, business: g.business, admin: g.admin ?? 'Administrator', reason: g.reason, createdAt: iso(g.created_at),
          expiresAt: iso(g.expires_at), revokedAt: iso(g.revoked_at), active: !g.revoked_at && new Date(g.expires_at).getTime() > now })),
      };
    });
  });

  // Change one person's CRM role, or remove their access, with a reason. The owner is never changed here.
  app.post('/members', { schema: { tags: ['admin'], body: z.object({ businessId: uuid, userId: uuid, role: z.enum(['manager', 'sales_rep', 'assistant', 'finance', 'remove']),
    reason: z.string().trim().min(10).max(500) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'members.approve');
      const cur = (await t.query(`select bm.role from business_members bm join businesses x on x.id = bm.business_id
        where bm.business_id = $1 and bm.user_id = $2 and bm.status = 'active' and x.association_id = app.cur_assoc()`, [b.businessId, b.userId])).rows[0];
      if (!cur) throw notFound('team member');
      if (cur.role === 'owner') throw bad('owner_not_changed', 'The owner of a business is not changed here.');
      if (b.role === cur.role) throw bad('nothing_to_change', 'That person already has this role.');
      if (b.role === 'remove') await t.query(`update business_members set status = 'removed' where business_id = $1 and user_id = $2`, [b.businessId, b.userId]);
      else await t.query(`update business_members set role = $3 where business_id = $1 and user_id = $2`, [b.businessId, b.userId, b.role]);
      await audit(t, { actor: a.userId, action: b.role === 'remove' ? 'admin.crm_access_removed' : 'admin.crm_role_changed', targetType: 'user', targetId: b.userId, businessId: b.businessId,
        detail: { from: cur.role, to: b.role, reason: b.reason } });
      return { ok: true, from: cur.role, to: b.role };
    });
  });

  // End a break-glass access grant before it runs out.
  app.post('/grants/:id/revoke', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(10).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      const g = (await t.query(`update admin_access_grants set revoked_at = now() where id = $1 and revoked_at is null and expires_at > now() returning id, business_id`, [req.params.id])).rows[0];
      if (!g) {
        if ((await t.query('select 1 from admin_access_grants where id = $1', [req.params.id])).rowCount) throw bad('grant_not_active', 'This access has already ended.');
        throw notFound('access grant');
      }
      await audit(t, { actor: a.userId, action: 'admin.private_access_revoked', targetType: 'business', targetId: g.business_id, businessId: g.business_id, detail: { grantId: g.id, reason: req.body.reason } });
      return { ok: true };
    });
  });
};
