import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { requirePerm } from '../../lib/guard.js';
import { QUEUES } from '../../jobs/boss.js';

// RR-107 (PROMPT 18 S25-0608): the system health view. One read for administrators with security.manage: the database answers and how
// fast, the migrations applied, each background job queue (waiting, running, failed and completed in 24 hours, oldest job past its start
// time, last completed), the outgoing email and text queue, whether the audit chain is intact, which emergency controls are on, and how
// the outside services are set (payments, email and texts, malware scanning, voice, AI). Figures only; no message content or job data.
// A queue is "behind" when a job has waited more than 15 minutes past its start time, which is what a stopped worker looks like.
const BEHIND_MS = 15 * 60000;
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

export const systemHealthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/', async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      const t0 = Date.now();
      const h = (await t.query('select app.system_health() h')).rows[0].h as any;
      const dbMs = Date.now() - t0;
      const audit = (await app.db.system(s => s.query('select * from app.audit_verify()'))).rows[0];
      const controls = (await t.query('select key, description, changed_at, reason from platform_controls where enabled order by key')).rows;
      const now = Date.now();
      const seen = new Map<string, any>((h.jobs ?? []).map((j: any) => [j.name, j]));
      const jobs = [...new Set<string>([...QUEUES, ...seen.keys()])].sort().map(name => {
        const j = seen.get(name);
        const oldestDue = iso(j?.oldest_due);
        return { name, waiting: j?.waiting ?? 0, running: j?.running ?? 0, failed24h: j?.failed_24h ?? 0, completed24h: j?.completed_24h ?? 0,
          oldestDue, lastCompleted: iso(j?.last_completed), behind: !!oldestDue && now - new Date(oldestDue).getTime() > BEHIND_MS };
      });
      const m = h.messages;
      const c = app.cfg;
      const services = [
        { key: 'payments', label: 'Card payments', mode: c.PAYMENTS_LIVE, note: c.PAYMENTS_LIVE === 'live' ? 'Live' : c.PAYMENTS_LIVE === 'test' ? 'Test mode, no real charges' : 'Off' },
        { key: 'communications', label: 'Email and texts', mode: c.COMMUNICATIONS_MODE, note: c.COMMUNICATIONS_MODE === 'production' ? 'Sending to real people' : c.COMMUNICATIONS_MODE === 'sandbox' ? 'Sandbox, nothing reaches real people' : 'Kept in the outgoing queue, nothing is sent' },
        { key: 'malware', label: 'Malware scanning of uploads', mode: c.MALWARE_SCAN, note: c.MALWARE_SCAN === 'required' ? 'Required; uploads wait for a scan' : 'Skipped in development' },
        { key: 'voice', label: 'Voice agent', mode: c.VOICE_MODE, note: c.VOICE_MODE === 'test' ? 'Test mode' : 'Off' },
        { key: 'ai', label: 'AI assistant', mode: c.ANTHROPIC_API_KEY ? 'configured' : 'not_configured', note: c.ANTHROPIC_API_KEY ? 'A key is set' : 'No key set; AI features answer that they are not available' },
        { key: 'indexing', label: 'Search engine indexing', mode: c.PUBLIC_INDEXING, note: c.PUBLIC_INDEXING === 'on' ? 'Public pages may be indexed' : 'Search engines asked not to index' },
      ];
      const attention: string[] = [];
      for (const j of jobs) if (j.behind) attention.push(`Jobs in ${j.name} have waited more than 15 minutes; check that the worker is running.`);
      for (const j of jobs) if (j.failed24h) attention.push(`${j.failed24h} ${j.failed24h === 1 ? 'job' : 'jobs'} failed in ${j.name} in the last 24 hours.`);
      if (!audit.ok) attention.push('The audit log chain does not verify.');
      if (m.failed) attention.push(`${m.failed} outgoing ${m.failed === 1 ? 'message has' : 'messages have'} failed or bounced.`);
      for (const x of controls) attention.push(`Emergency control on: ${x.key}.`);
      return {
        checkedAt: new Date().toISOString(), status: attention.length ? 'attention' : 'ok', attention,
        database: { ok: true, responseMs: dbMs, version: h.database.version, sizeBytes: Number(h.database.sizeBytes) },
        migrations: { applied: Number(h.migrations.applied), latest: h.migrations.latest, latestAt: iso(h.migrations.latestAt) },
        jobs, messages: { queued: Number(m.queued), held: Number(m.held), failed: Number(m.failed), sent24h: Number(m.sent24h), oldestQueued: iso(m.oldestQueued) },
        audit: { intact: !!audit.ok, firstBadId: audit.first_bad_id === null ? null : Number(audit.first_bad_id) },
        controlsOn: controls.map(x => ({ key: x.key, description: x.description, since: iso(x.changed_at), reason: x.reason })), services,
      };
    });
  });
};
