import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { requirePerm } from '../../lib/guard.js';
import { QUEUES } from '../../jobs/boss.js';
import type { FastifyInstance } from 'fastify';
import type { Tx } from '../../db.js';

// RR-230 (V30I-0679, V30I-0729, S25-0873): the outside service inventory, ported from V30 GET /v1/admin/integrations. It reads the host
// settings and the emergency controls only: it never calls, probes, sends to or buys from a provider, so providerVerified is always false.
// configured says whether the credentials the service needs are set on the host (never the values); paused says an emergency control is on.
export async function integrationInventory(app: FastifyInstance, t: Tx) {
  const c = app.cfg;
  const pauses = new Map((await t.query('select key, enabled from platform_controls')).rows.map((x: any) => [x.key as string, !!x.enabled]));
  const aiApproved = !!(await t.query('select enabled from agent_provider where association_id = app.cur_assoc()')).rows[0]?.enabled;
  const row = (key: string, label: string, mode: string, configured: boolean, paused: boolean, note: string, detail: string) => ({ key, label, mode, configured, paused, providerVerified: false, note, detail });
  return [
    row('payments', 'Card payments', c.PAYMENTS_LIVE, !!c.STRIPE_SECRET_KEY && !!c.STRIPE_WEBHOOK_SECRET, !!pauses.get('payments.paused'),
      c.PAYMENTS_LIVE === 'live' ? 'Live' : c.PAYMENTS_LIVE === 'test' ? 'Test mode, no real charges' : 'Off',
      'Hosted test checkout, monthly renewals and signed webhook handling exist. Live billing is off; the provider connection has not been checked from here.'),
    row('communications', 'Email and texts', c.COMMUNICATIONS_MODE, false, !!pauses.get('communications.paused'),
      c.COMMUNICATIONS_MODE === 'production' ? 'Sending to real people' : c.COMMUNICATIONS_MODE === 'sandbox' ? 'Sandbox, nothing reaches real people' : 'Kept in the outgoing queue, nothing is sent',
      'The outgoing queue and consent checks exist. No email or text delivery service is connected.'),
    row('storage', 'File storage', c.S3_BUCKET ? 'configured' : 'off', app.storage.configured, false,
      app.storage.configured ? 'Private file storage credentials are set' : 'Off; uploads answer that storage is not set up yet',
      'Private object storage needs credentials on the host and the owner\'s go-ahead for paid storage.'),
    row('malware', 'Malware scanning of uploads', c.MALWARE_SCAN, !!c.CLAMAV_HOST, false,
      c.MALWARE_SCAN === 'required' ? 'Required; uploads wait for a scan' : 'Skipped in development',
      'The scanner connection and quarantine still need an operator check.'),
    row('voice', 'Voice agent', c.VOICE_MODE, c.VOICE_MODE === 'test' && !!c.TWILIO_AUTH_TOKEN, false,
      c.VOICE_MODE === 'test' ? 'Test mode' : 'Off', 'Test only; no live phone service.'),
    row('ai', 'AI assistant', c.ANTHROPIC_API_KEY ? 'configured' : 'not_configured', !!c.ANTHROPIC_API_KEY && c.NODE_ENV !== 'test', !!pauses.get('ai.paused'),
      c.ANTHROPIC_API_KEY ? 'A key is set' : 'No key set; AI features answer that they are not available',
      aiApproved ? 'The network approved AI use; the provider connection has not been checked from here.' : 'The network has not approved AI use yet.'),
    row('indexing', 'Search engine indexing', c.PUBLIC_INDEXING, c.PUBLIC_INDEXING === 'on', !!pauses.get('publishing.public_paused'),
      c.PUBLIC_INDEXING === 'on' ? 'Public pages may be indexed' : 'Search engines asked not to index',
      'An indexing preference only; public hosting and DNS are not checked from here.'),
  ];
}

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
      const services = await integrationInventory(app, t);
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
