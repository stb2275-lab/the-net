import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { forbidden } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { APPROVAL_KINDS } from '../../lib/approvals.js';

// RR-119 (PROMPT 18 S25-0611): the office sets how many different administrators must approve each kind of item, and sees items that
// have one approval and are waiting for a second. Any administrator can read it; changing a setting needs association.manage.
const KIND_INFO: Record<string, { label: string; permission: string }> = {
  membership_application: { label: 'Membership applications', permission: 'members.approve' },
  course: { label: 'Classroom courses', permission: 'courses.approve' },
  event: { label: 'Events', permission: 'events.approve' },
};
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

export const approvalWorkflowRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { schema: { tags: ['admin'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!a.mfa) throw forbidden('mfa_required', 'Verify with your authenticator app to use administrative tools.');
      if (!(await t.query('select app.is_admin() ok')).rows[0].ok) throw forbidden();
      const pol = (await t.query(`select p.kind, p.approvals_required, p.updated_at, coalesce(pp.display_name, 'Administrator') by from approval_policies p
        left join public_people pp on p.updated_by = pp.id where p.association_id = app.cur_assoc()`)).rows;
      const votes = (await t.query(`select v.kind, v.target_id, v.created_at, coalesce(pp.display_name, 'Administrator') name,
          case v.kind when 'membership_application' then (select b.display_name from membership_applications x join businesses b on b.id = x.business_id where x.id = v.target_id)
            when 'course' then (select c.title from courses c where c.id = v.target_id) else (select e.title from events e where e.id = v.target_id) end as title
        from approval_votes v left join public_people pp on pp.id = v.approver_user_id order by v.created_at`)).rows;
      const canChange = (await t.query(`select app.has_perm('association.manage') ok`)).rows[0].ok as boolean;
      const waiting = new Map<string, any>();
      for (const v of votes) {
        const k = `${v.kind}:${v.target_id}`;
        const w = waiting.get(k) ?? { kind: v.kind, targetId: v.target_id, title: v.title ?? 'Removed item', approvedBy: [] as string[], since: iso(v.created_at) };
        w.approvedBy.push(v.name); waiting.set(k, w);
      }
      return {
        canChange,
        policies: APPROVAL_KINDS.map(k => { const p = pol.find(x => x.kind === k); return { kind: k, ...KIND_INFO[k], approvalsRequired: p ? p.approvals_required : 1, updatedAt: iso(p?.updated_at), updatedBy: p ? p.by : null }; }),
        waiting: [...waiting.values()].map(w => ({ ...w, needed: pol.find(x => x.kind === w.kind)?.approvals_required ?? 1 })),
      };
    });
  });

  app.put('/:kind', { schema: { tags: ['admin'], params: z.object({ kind: z.enum(APPROVAL_KINDS) }), body: z.object({ approvalsRequired: z.number().int().min(1).max(2) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'association.manage');
      const before = (await t.query('select approvals_required n from approval_policies where association_id = app.cur_assoc() and kind = $1', [req.params.kind])).rows[0]?.n ?? 1;
      await t.query(`insert into approval_policies(kind, approvals_required, updated_by) values ($1,$2,$3)
        on conflict (association_id, kind) do update set approvals_required = excluded.approvals_required, updated_by = excluded.updated_by, updated_at = now()`, [req.params.kind, req.body.approvalsRequired, a.userId]);
      await audit(t, { actor: a.userId, action: 'admin.approval_workflow_changed', targetType: 'approval_policy', targetId: req.params.kind, detail: { from: before, to: req.body.approvalsRequired } });
      return { kind: req.params.kind, approvalsRequired: req.body.approvalsRequired };
    });
  });
};
