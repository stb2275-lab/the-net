import type { Tx } from '../db.js';
import { notifyChange } from './realtime.js';

// Default delivery modes per event live in notification_event_defaults; members override them in notification_preferences.
export interface NotifyInput { userId: string; event: string; title: string; body?: string; link?: string; data?: Record<string, unknown>; dedupeKey: string }

/**
 * Records an in-app notification (once per dedupe key) and queues push and email delivery when the member's preference for this
 * event is immediate. Daily and weekly preferences are collected by the digest job. SMS is sent only for events where the member
 * opted in and consent is on record. Delivery timing, quiet hours and retries are handled by the outbox worker.
 */
export async function notify(t: Tx, n: NotifyInput) {
  const r = await t.query('select app.notify($1,$2,$3,$4,$5,$6,$7) as id', [n.userId, n.event, n.title, n.body ?? null, n.link ?? null, JSON.stringify(n.data ?? {}), n.dedupeKey]);
  const id = r.rows[0]?.id as string | null;
  if (!id) return false;
  await notifyChange(t, 'notification', id, { userIds: [n.userId] });
  return true;
}
