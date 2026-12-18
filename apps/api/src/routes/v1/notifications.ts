import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad } from '../../lib/errors.js';

export const notificationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { schema: { tags: ['notifications'], querystring: z.object({ unread: z.coerce.boolean().default(false), limit: z.coerce.number().int().min(1).max(100).default(50) }) } }, async (req) => {
    const a = req.requireUser();
    const r = await app.db.tx(req.ctx(), t => t.query(`select id, event_key, title, body, link, data, created_at, read_at from notifications where user_id = $1 and ($2 = false or read_at is null) order by created_at desc limit $3`, [a.userId, req.query.unread, req.query.limit]));
    return { notifications: r.rows.map(n => ({ id: n.id, event: n.event_key, title: n.title, body: n.body, link: n.link, data: n.data, createdAt: n.created_at, readAt: n.read_at })) };
  });
  app.post('/read', { schema: { tags: ['notifications'], body: z.object({ ids: z.array(z.string().uuid()).max(200).optional(), all: z.boolean().optional() }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), t => req.body.all ? t.query('update notifications set read_at = now() where user_id = $1 and read_at is null', [a.userId])
      : t.query('update notifications set read_at = now() where user_id = $1 and id = any($2) and read_at is null', [a.userId, req.body.ids ?? []]));
    return { ok: true };
  });
  app.get('/preferences', { schema: { tags: ['notifications'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const d = (await t.query('select * from notification_event_defaults order by event_key')).rows;
      const p = (await t.query('select event_key, channel, mode from notification_preferences where user_id = $1', [a.userId])).rows;
      const s = (await t.query('select quiet_start, quiet_end, digest_hour, weekly_digest_dow from notification_settings where user_id = $1', [a.userId])).rows[0] ?? null;
      return { events: d.map(e => ({ event: e.event_key, channels: Object.fromEntries((['in_app', 'push', 'email', 'sms'] as const).map(c => [c, p.find(x => x.event_key === e.event_key && x.channel === c)?.mode ?? e[c]])) })), settings: s };
    });
  });
  app.put('/preferences', { schema: { tags: ['notifications'], body: z.object({ changes: z.array(z.object({ event: z.string().max(60), channel: z.enum(['in_app', 'push', 'email', 'sms']), mode: z.enum(['immediate', 'daily', 'weekly', 'off']) })).max(200).default([]),
    quietStart: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(), quietEnd: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(), digestHour: z.number().int().min(0).max(23).optional(), weeklyDigestDow: z.number().int().min(0).max(6).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    if ((b.quietStart == null) !== (b.quietEnd == null) && (b.quietStart !== undefined || b.quietEnd !== undefined)) throw bad('quiet_hours_need_both');
    await app.db.tx(req.ctx(), async t => {
      for (const c of b.changes) {
        if (c.channel === 'in_app' && c.mode !== 'immediate' && c.mode !== 'off') throw bad('in_app_is_immediate_or_off');
        await t.query(`insert into notification_preferences(user_id, event_key, channel, mode) select $1,$2,$3,$4 where exists (select 1 from notification_event_defaults where event_key = $2)
          on conflict (user_id, event_key, channel) do update set mode = excluded.mode`, [a.userId, c.event, c.channel, c.mode]);
      }
      if (b.quietStart !== undefined || b.digestHour !== undefined || b.weeklyDigestDow !== undefined) {
        await t.query(`insert into notification_settings(user_id, quiet_start, quiet_end, digest_hour, weekly_digest_dow) values ($1,$2,$3,coalesce($4,8),coalesce($5,1))
          on conflict (user_id) do update set quiet_start = case when $6 then excluded.quiet_start else notification_settings.quiet_start end, quiet_end = case when $6 then excluded.quiet_end else notification_settings.quiet_end end,
          digest_hour = coalesce($4, notification_settings.digest_hour), weekly_digest_dow = coalesce($5, notification_settings.weekly_digest_dow), updated_at = now()`,
          [a.userId, b.quietStart ?? null, b.quietEnd ?? null, b.digestHour ?? null, b.weeklyDigestDow ?? null, b.quietStart !== undefined]);
      }
    });
    return { ok: true };
  });
  // RR-133 (S25-0634): the member's own bid deadline rule. On by default, 3 days before the due date.
  app.get('/bid-deadlines', { schema: { tags: ['notifications'] } }, async (req) => {
    const a = req.requireUser();
    const r = (await app.db.tx(req.ctx(), t => t.query('select enabled, days_before from bid_deadline_alerts where user_id = $1', [a.userId]))).rows[0];
    return { enabled: r?.enabled ?? true, daysBefore: r?.days_before ?? 3 };
  });
  app.put('/bid-deadlines', { schema: { tags: ['notifications'], body: z.object({ enabled: z.boolean(), daysBefore: z.number().int().min(0).max(60) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    await app.db.tx(req.ctx(), t => t.query(`insert into bid_deadline_alerts(user_id, enabled, days_before) values ($1,$2,$3)
      on conflict (user_id) do update set enabled = excluded.enabled, days_before = excluded.days_before, updated_at = now()`, [a.userId, b.enabled, b.daysBefore]));
    return { enabled: b.enabled, daysBefore: b.daysBefore };
  });
  // RR-152 (S25-0635): the member's own grant deadline rule. On by default, 7 days before the close date.
  app.get('/grant-deadlines', { schema: { tags: ['notifications'] } }, async (req) => {
    const a = req.requireUser();
    const r = (await app.db.tx(req.ctx(), t => t.query('select enabled, days_before from grant_deadline_alerts where user_id = $1', [a.userId]))).rows[0];
    return { enabled: r?.enabled ?? true, daysBefore: r?.days_before ?? 7 };
  });
  app.put('/grant-deadlines', { schema: { tags: ['notifications'], body: z.object({ enabled: z.boolean(), daysBefore: z.number().int().min(0).max(60) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    await app.db.tx(req.ctx(), t => t.query(`insert into grant_deadline_alerts(user_id, enabled, days_before) values ($1,$2,$3)
      on conflict (user_id) do update set enabled = excluded.enabled, days_before = excluded.days_before, updated_at = now()`, [a.userId, b.enabled, b.daysBefore]));
    return { enabled: b.enabled, daysBefore: b.daysBefore };
  });
  app.post('/devices', { schema: { tags: ['notifications'], body: z.object({ expoPushToken: z.string().regex(/^Expo(nent)?PushToken\[[\w-]+\]$/), platform: z.enum(['ios', 'android']) }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.system(t => t.query(`insert into push_devices(user_id, expo_push_token, platform) values ($1,$2,$3) on conflict (expo_push_token) do update set user_id = excluded.user_id, platform = excluded.platform, revoked_at = null`,
      [a.userId, req.body.expoPushToken, req.body.platform]));
    return { ok: true };
  });
  app.delete('/devices', { schema: { tags: ['notifications'], body: z.object({ expoPushToken: z.string() }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), t => t.query('update push_devices set revoked_at = now() where user_id = $1 and expo_push_token = $2', [a.userId, req.body.expoPushToken]));
    return { ok: true };
  });
};
