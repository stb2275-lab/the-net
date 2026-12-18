import type { Tx } from '../db.js';

// RR-119 (S25-0611): configurable approval workflows. Each kind of approval needs one or two different administrators, as the office sets.
export const APPROVAL_KINDS = ['membership_application', 'course', 'event'] as const;
export type ApprovalKind = typeof APPROVAL_KINDS[number];

export async function approvalsRequired(t: Tx, kind: ApprovalKind) {
  return Number((await t.query('select approvals_required n from approval_policies where association_id = app.cur_assoc() and kind = $1', [kind])).rows[0]?.n ?? 1);
}

/** Records this administrator's approval. Returns done once enough different administrators have approved; then the votes are cleared. */
export async function approvalStep(t: Tx, kind: ApprovalKind, targetId: string, userId: string) {
  const need = await approvalsRequired(t, kind);
  if (need <= 1) { await clearApprovals(t, kind, targetId); return { done: true, have: 1, need }; }
  await t.query('insert into approval_votes(kind, target_id, approver_user_id) values ($1,$2,$3) on conflict do nothing', [kind, targetId, userId]);
  const have = Number((await t.query('select count(distinct approver_user_id)::int n from approval_votes where kind = $1 and target_id = $2', [kind, targetId])).rows[0].n);
  if (have < need) return { done: false, have, need };
  await clearApprovals(t, kind, targetId);
  return { done: true, have, need };
}

export async function clearApprovals(t: Tx, kind: ApprovalKind, targetId: string) {
  await t.query('delete from approval_votes where kind = $1 and target_id = $2', [kind, targetId]);
}
