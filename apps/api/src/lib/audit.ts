import type { Tx } from '../db.js';
export interface AuditEntry {
  actor: string | null; kind?: 'user' | 'system' | 'agent' | 'webhook'; action: string;
  targetType?: string; targetId?: string; businessId?: string | null; detail?: Record<string, unknown>; ip?: string | null;
  /** Needed only in system context, where no request association is set. */
  associationId?: string | null;
}
/** Writes to the hash-chained, append-only audit log inside the caller's transaction, so the record and its audit entry commit together. */
export async function audit(t: Tx, e: AuditEntry) {
  await t.query(
    `insert into audit_log(actor_user_id, actor_kind, action, target_type, target_id, business_id, detail, ip, association_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [e.actor, e.kind ?? 'user', e.action, e.targetType ?? null, e.targetId ?? null, e.businessId ?? null, JSON.stringify(e.detail ?? {}), e.ip ?? null, e.associationId ?? null]);
}
