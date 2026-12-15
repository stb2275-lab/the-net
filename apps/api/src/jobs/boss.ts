import { PgBoss } from 'pg-boss';
import type { JobQueue } from './queue.js';

export const QUEUES = ['media.process', 'posts.publish_due', 'events.reminders', 'events.series', 'outbox.deliver', 'spotlight.tick', 'sponsors.tick',
  'notifications.digest', 'memberships.tick', 'analytics.rollup', 'agents.run', 'privacy.process'] as const;

export async function startQueue(url: string): Promise<JobQueue & { boss: PgBoss }> {
  const boss = new PgBoss({ connectionString: url, schema: 'pgboss' });
  await boss.start();
  for (const q of QUEUES) await boss.createQueue(q).catch(() => {});
  return {
    boss,
    async send(name, data, opts) { await boss.send(name, data, { startAfter: opts?.startAfter, singletonKey: opts?.singletonKey }); },
  };
}
