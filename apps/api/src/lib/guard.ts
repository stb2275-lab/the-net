import type { FastifyRequest } from 'fastify';
import type { Tx } from '../db.js';
import { forbidden } from './errors.js';

/** Administrative permission check. Requires a multifactor-verified session; the database enforces the same rule in app.has_perm. */
export async function requirePerm(req: FastifyRequest, t: Tx, perm: string) {
  const a = req.requireUser();
  if (!a.mfa) throw forbidden('mfa_required', 'Verify with your authenticator app to use administrative tools.');
  const ok = (await t.query('select app.has_perm($1) as ok', [perm])).rows[0]?.ok;
  if (!ok) throw forbidden();
}

export async function requireBizRole(t: Tx, businessId: string, roles: string[]) {
  const r = (await t.query('select app.biz_role($1) as role', [businessId])).rows[0]?.role as string | null;
  if (!r || !roles.includes(r)) throw forbidden();
  return r;
}

export async function requireActiveMember(t: Tx) {
  const ok = (await t.query('select app.active_member() as ok')).rows[0]?.ok;
  if (!ok) throw forbidden('membership_required', 'This is available to active members of THE NET.');
}
