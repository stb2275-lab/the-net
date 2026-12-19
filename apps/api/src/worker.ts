// Background worker. Runs separately from the API so slow work (video transcoding, scheduled publishing,
// reminders) never blocks a request. Start with `pnpm --filter @thenet/api worker`.
import { startQueue } from './jobs/boss.js';
import { processMedia } from './jobs/media.js';
import { loadConfig } from './config.js';
import { Db } from './db.js';
import { Storage } from './lib/storage.js';
import { publishDuePosts } from './routes/v1/social.js';
import { sendEventReminders } from './routes/v1/events.js';
import { tick as workflowTick } from './lib/workflows/engine.js';
import { endExpiredComplimentary, applyDuesGrace } from './routes/v1/membership-program.js';
import { bringThreeFollowups } from './routes/v1/referrals.js';
import { generateMonthly, previousPeriod } from './lib/monthly-reports.js';
import { spotlightSync } from './routes/v1/spotlight.js';
import { endExpiredSponsorships, sponsorRenewalNotices } from './routes/v1/sponsor-agreements.js';
import { bidDeadlineNotices } from './lib/bid-deadlines.js';
import { networkingWeeklyNotices } from './lib/networking-weekly.js';
import { grantDeadlineNotices } from './lib/grant-deadlines.js';
import { queueNotificationDigests, evaluateOutboundReadiness } from './lib/operations/communications.js';

const cfg = loadConfig();
const db = Db.connect(cfg.DATABASE_URL, cfg.DATABASE_URL_OWNER);
const storage = new Storage(cfg);
const q = await startQueue(cfg.DATABASE_URL_OWNER);
const { boss } = q;

await boss.work<{ assetId: string; renditionOnly?: boolean }>('media.process', { batchSize: 1 }, async jobs => {
  for (const j of jobs) await processMedia(db, cfg, storage, j.data.assetId, { renditionOnly: j.data.renditionOnly });
});
await boss.work('posts.publish_due', async () => { await publishDuePosts(db); });
await boss.work('events.reminders', async () => { await sendEventReminders(db); });
await boss.work('crm.workflows', async () => { await workflowTick(db, cfg); });
await boss.work('bring_three.followups', async () => { await db.system(t => bringThreeFollowups(t)); });
await boss.work('reports.monthly', async () => {
  const assocs = (await db.system(t => t.query(`select id from associations`))).rows;
  for (const a of assocs) await db.system(t => generateMonthly(t, a.id, previousPeriod()));
});
await boss.work('spotlight.sync', async () => { await db.system(t => spotlightSync(t)); });
await boss.work('sponsors.expire', async () => { await db.system(t => endExpiredSponsorships(t)); });
await boss.work('sponsors.renewal_notices', async () => { await db.system(t => sponsorRenewalNotices(t)); });
await boss.work('bids.deadline_notices', async () => { await db.system(t => bidDeadlineNotices(t)); });
await boss.work('grants.deadline_notices', async () => { await db.system(t => grantDeadlineNotices(t)); });
await boss.work('networking.weekly', async () => { await db.system(t => networkingWeeklyNotices(t)); });
// RR-63: account data copies are kept only for their 72 hour window.
await boss.work('privacy.expire_copies', async () => { await db.system(t => t.query('update privacy_requests set export_enc = null, export_expires_at = null where export_expires_at <= now() and export_enc is not null')); });
await boss.work('membership.comp_end', async () => { await db.system(t => endExpiredComplimentary(t)); });
await boss.work('membership.dues_grace', async () => { await db.system(t => applyDuesGrace(t)); });
// V30 0050: daily and weekly digests go to the outbox (nothing leaves while communications are outbox only).
await boss.work('notifications.digest', async () => { await queueNotificationDigests(db, cfg); });
// Classification only. There is no sending service handler.
await boss.work('outbox.readiness', async () => { await evaluateOutboundReadiness(db); });
// RR-231: data retention. Only categories the office gave a keep period are trimmed; blank keeps everything (the default).
await boss.work('retention.apply', async () => { await db.system(async t => {
  for (const r of (await t.query('select category from retention_policies where keep_days is not null')).rows) await t.query('select app.retention_apply($1)', [r.category]);
}); });

// Schedules are idempotent: pg-boss keeps one schedule per queue name.
await boss.schedule('posts.publish_due', '* * * * *');
await boss.schedule('events.reminders', '*/5 * * * *');
// CRM workflows: time scans, new events and due waits once a minute.
await boss.schedule('crm.workflows', '* * * * *');
// Bring Three follow-up tasks (R-06): due tasks made once each, stopped ones cancelled.
await boss.schedule('bring_three.followups', '*/10 * * * *');
// Monthly reports (EI-21): last month's reports for every association, 06:00 UTC on the 1st.
await boss.schedule('reports.monthly', '0 6 1 * *');
// Spotlight of the Month (P-01): publish approved spotlights at their time, archive the ones they replace, expire ended ones.
await boss.schedule('spotlight.sync', '*/5 * * * *');
// Sponsorship agreements end after their last day (Central time).
await boss.schedule('sponsors.expire', '17 * * * *');
await boss.schedule('sponsors.renewal_notices', '19 * * * *');
await boss.schedule('bids.deadline_notices', '29 * * * *');
await boss.schedule('grants.deadline_notices', '33 * * * *');
// RR-151: weekly networking recommendations notice, Mondays from 8 AM Central.
await boss.schedule('networking.weekly', '41 * * * *');
await boss.schedule('privacy.expire_copies', '23 * * * *');
// Complimentary memberships end after their last day.
await boss.schedule('membership.comp_end', '7 * * * *');
// RR-126: dues grace period and lapse after it.
await boss.schedule('membership.dues_grace', '11 * * * *');
await boss.schedule('retention.apply', '47 8 * * *');
await boss.schedule('notifications.digest', '*/10 * * * *');
await boss.schedule('outbox.readiness', '*/2 * * * *');

for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, async () => { await boss.stop({ graceful: true }); await db.close(); process.exit(0); });
