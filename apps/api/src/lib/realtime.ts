import type { Tx } from '../db.js';
/** Publishes a change notice that the realtime stream relays to connected web and mobile clients once the transaction commits.
 * Notices carry ids only; clients refetch through the API, so row level security still decides what each person sees. */
export async function notifyChange(t: Tx, topic: string, id: string, audience: { userIds?: string[]; public?: boolean } = {}) {
  await t.query(`select pg_notify('thenet_changes', $1)`, [JSON.stringify({ topic, id, users: audience.userIds ?? [], pub: !!audience.public, at: Date.now() })]);
}
