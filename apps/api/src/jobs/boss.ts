import { PgBoss } from 'pg-boss';
import type { JobQueue } from './queue.js';

export const QUEUES = ['media.process', 'posts.publish_due', 'events.reminders', 'events.series', 'outbox.deliver', 'spotlight.tick', 'sponsors.tick',
  'notifications.digest', 'memberships.tick', 'analytics.rollup', 'agents.run', 'privacy.process',
  // RR-64: every queue the worker works or schedules, and every queue the API sends to, must exist first; pg-boss refuses the rest and the worker stopped at start.
  'crm.workflows', 'bring_three.followups', 'reports.monthly', 'spotlight.sync', 'sponsors.expire', 'sponsors.renewal_notices', 'bids.deadline_notices', 'networking.weekly', 'grants.deadline_notices', 'membership.comp_end', 'membership.dues_grace', 'privacy.expire_copies',
  'payments.refund_registration', 'outbox.readiness', 'retention.apply'] as const;

export async function startQueue(url: string): Promise<JobQueue & { boss: PgBoss }> {
  const boss = new PgBoss({ connectionString: url, schema: 'pgboss' });
  await boss.start();
  for (const q of QUEUES) await boss.createQueue(q).catch(() => {});
  return {
    boss,
    async send(name, data, opts) { await boss.send(name, data, { startAfter: opts?.startAfter, singletonKey: opts?.singletonKey }); },
  };
}
