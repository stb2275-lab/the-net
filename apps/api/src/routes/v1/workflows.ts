import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { ACTIONS, TRIGGERS } from '../../lib/workflows/catalog.js';
import { checkUnsubscribeToken, definitionSchema, emit, validateDefinition } from '../../lib/workflows/engine.js';
import { hashToken, newToken } from '../../security/tokens.js';
import type { Tx } from '../../db.js';

// CRM workflows (automation builder), CRM settings, custom values, lead forms, inbound and outbound webhooks.
// Owners and managers build and publish; every team member can read runs and logs for their business.

const uuid = z.string().uuid();
const P = z.object({ businessId: uuid });

async function manager(t: Tx, businessId: string) {
  const r = (await t.query('select app.biz_role($1) as r', [businessId])).rows[0]?.r;
  if (!['owner', 'manager'].includes(r ?? '')) throw forbidden('crm_owner_manager', 'Owners and managers manage workflows.');
}
async function member(t: Tx, businessId: string) {
  const r = (await t.query('select app.biz_role($1) as r, app.admin_granted($1) as g', [businessId])).rows[0];
  if (!r?.r && !r?.g) throw forbidden();
}
const wfView = (w: any) => ({ id: w.id, name: w.name, status: w.status, definition: w.definition, allowReentry: w.allow_reentry, stopOnReply: w.stop_on_reply,
  publishedVersion: w.published_version, createdAt: w.created_at, updatedAt: w.updated_at });

const fieldSchema = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), label: z.string().min(1).max(120), type: z.enum(['text', 'email', 'phone', 'textarea', 'select', 'checkbox', 'date']),
  required: z.boolean().default(false), options: z.array(z.string().max(80)).max(30).optional(), mapTo: z.enum(['first_name', 'last_name', 'email', 'phone', 'title', 'birth_date']).optional() });

export const workflowRoutes: FastifyPluginAsyncZod = async (app) => {
  // V30 0050: how many of this business's waiting messages would be ready if a sending service were connected, and why the rest are held.
  // Counts only. Nothing is sent; checks older than ten minutes read as not checked.
  app.get('/:businessId/marketing/delivery-readiness', { schema: { tags: ['crm-workflows'], params: P } }, async req => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const rows = (await t.query('select * from app.crm_outbound_readiness($1)', [req.params.businessId])).rows;
      return { externalDeliveryEnabled: false, counts: rows.map(r => ({ disposition: r.disposition, reason: r.reason, total: Number(r.total) })) };
    });
  });
  // What can be built, with GoHighLevel names and honest availability.
  app.get('/workflow-catalog', { schema: { tags: ['crm-workflows'] } }, async () => ({ triggers: TRIGGERS, actions: ACTIONS,
    source: ['https://help.gohighlevel.com/support/solutions/articles/155000002292-a-list-of-workflow-triggers', 'https://help.gohighlevel.com/support/solutions/articles/155000002294'] }));

  app.get('/:businessId/workflows', { schema: { tags: ['crm-workflows'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await member(t, req.params.businessId);
      const r = await t.query(`select w.*, (select count(*)::int from crm_workflow_enrollments e where e.workflow_id = w.id and e.status in ('active','waiting')) live,
        (select count(*)::int from crm_workflow_enrollments e where e.workflow_id = w.id and e.status = 'completed') done
        from crm_workflows w where w.business_id = $1 and w.status <> 'archived' order by w.updated_at desc`, [req.params.businessId]);
      return { workflows: r.rows.map(w => ({ ...wfView(w), activeEnrollments: w.live, completedEnrollments: w.done })) };
    });
  });

  app.post('/:businessId/workflows', { schema: { tags: ['crm-workflows'], params: P, body: z.object({ name: z.string().trim().min(1).max(120), definition: definitionSchema.optional(),
    allowReentry: z.boolean().default(false), stopOnReply: z.boolean().default(false) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const r = await t.query(`insert into crm_workflows(business_id, name, definition, allow_reentry, stop_on_reply, created_by) values ($1,$2,$3,$4,$5,$6) returning *`,
        [req.params.businessId, req.body.name, JSON.stringify(req.body.definition ?? { triggers: [], steps: [], start: null }), req.body.allowReentry, req.body.stopOnReply, a.userId]);
      return { workflow: wfView(r.rows[0]), problems: validateDefinition(definitionSchema.parse(r.rows[0].definition)) };
    });
    return reply.code(201).send(out);
  });

  app.get('/:businessId/workflows/:id', { schema: { tags: ['crm-workflows'], params: P.extend({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await member(t, req.params.businessId);
      const w = (await t.query('select * from crm_workflows where id = $1 and business_id = $2', [req.params.id, req.params.businessId])).rows[0];
      if (!w) throw notFound('workflow');
      const versions = (await t.query('select version, published_by, published_at from crm_workflow_versions where workflow_id = $1 order by version desc', [w.id])).rows;
      return { workflow: wfView(w), problems: validateDefinition(definitionSchema.parse(w.definition)), versions };
    });
  });

  // Edits change the draft only. Running enrollments keep following the version they started on.
  app.patch('/:businessId/workflows/:id', { schema: { tags: ['crm-workflows'], params: P.extend({ id: uuid }), body: z.object({ name: z.string().trim().min(1).max(120).optional(),
    definition: definitionSchema.optional(), allowReentry: z.boolean().optional(), stopOnReply: z.boolean().optional() }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const r = await t.query(`update crm_workflows set name = coalesce($3, name), definition = coalesce($4, definition), allow_reentry = coalesce($5, allow_reentry), stop_on_reply = coalesce($6, stop_on_reply)
        where id = $1 and business_id = $2 and status <> 'archived' returning *`, [req.params.id, req.params.businessId, b.name ?? null, b.definition ? JSON.stringify(b.definition) : null, b.allowReentry ?? null, b.stopOnReply ?? null]);
      if (!r.rowCount) throw notFound('workflow');
      return { workflow: wfView(r.rows[0]), problems: validateDefinition(definitionSchema.parse(r.rows[0].definition)) };
    });
  });

  app.post('/:businessId/workflows/:id/publish', { schema: { tags: ['crm-workflows'], params: P.extend({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const w = (await t.query('select * from crm_workflows where id = $1 and business_id = $2 and status <> $3 for update', [req.params.id, req.params.businessId, 'archived'])).rows[0];
      if (!w) throw notFound('workflow');
      const def = definitionSchema.parse(w.definition);
      const problems = validateDefinition(def);
      // Webhook steps must name a destination of this business.
      for (const s of def.steps.filter(x => x.type === 'webhook')) {
        const d = (await t.query('select 1 from crm_webhook_destinations where id = $1 and business_id = $2', [s.config.destinationId, req.params.businessId])).rowCount;
        if (!d) problems.push(`Webhook step ${s.id} names a destination this business does not have.`);
      }
      if (problems.length) throw bad('workflow_invalid', problems.join(' '));
      const v = (w.published_version ?? 0) + 1;
      await t.query('insert into crm_workflow_versions(workflow_id, version, definition, published_by) values ($1,$2,$3,$4)', [w.id, v, JSON.stringify(def), a.userId]);
      const r = await t.query(`update crm_workflows set status = 'published', published_version = $2 where id = $1 returning *`, [w.id, v]);
      // Enrollments held while the workflow was paused pick up where they stopped.
      await t.query(`update crm_workflow_enrollments set status = 'active' where workflow_id = $1 and status = 'waiting' and wake_at is null and wait_for is null`, [w.id]);
      await audit(t, { actor: a.userId, action: 'crm.workflow_publish', targetType: 'crm_workflow', targetId: w.id, businessId: req.params.businessId, detail: { version: v } });
      return { workflow: wfView(r.rows[0]) };
    });
  });

  app.post('/:businessId/workflows/:id/pause', { schema: { tags: ['crm-workflows'], params: P.extend({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const r = await t.query(`update crm_workflows set status = 'paused' where id = $1 and business_id = $2 and status = 'published' returning *`, [req.params.id, req.params.businessId]);
      if (!r.rowCount) throw bad('workflow_not_published');
      await audit(t, { actor: a.userId, action: 'crm.workflow_pause', targetType: 'crm_workflow', targetId: req.params.id, businessId: req.params.businessId });
      return { workflow: wfView(r.rows[0]) };
    });
  });

  app.post('/:businessId/workflows/:id/archive', { schema: { tags: ['crm-workflows'], params: P.extend({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const r = await t.query(`update crm_workflows set status = 'archived' where id = $1 and business_id = $2 returning id`, [req.params.id, req.params.businessId]);
      if (!r.rowCount) throw notFound('workflow');
      await t.query(`update crm_workflow_enrollments set status = 'removed', finished_reason = 'workflow_archived', finished_at = now(), wake_at = null where workflow_id = $1 and status in ('active','waiting')`, [req.params.id]);
      await audit(t, { actor: a.userId, action: 'crm.workflow_archive', targetType: 'crm_workflow', targetId: req.params.id, businessId: req.params.businessId });
      return { ok: true };
    });
  });

  // Manual enrollment (GoHighLevel "Add to workflow" from the contact list).
  app.post('/:businessId/workflows/:id/enroll', { schema: { tags: ['crm-workflows'], params: P.extend({ id: uuid }), body: z.object({ contactIds: z.array(uuid).min(1).max(500) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const w = (await t.query(`select * from crm_workflows where id = $1 and business_id = $2 and status = 'published'`, [req.params.id, req.params.businessId])).rows[0];
      if (!w) throw bad('workflow_not_published', 'Publish the workflow before adding contacts.');
      const def = (await t.query('select definition from crm_workflow_versions where workflow_id = $1 and version = $2', [w.id, w.published_version])).rows[0].definition;
      let added = 0;
      for (const c of req.body.contactIds) {
        const ok = (await t.query('select 1 from crm_contacts where id = $1 and business_id = $2 and archived_at is null and merged_into is null', [c, req.params.businessId])).rowCount;
        if (!ok) continue;
        const r = await t.query(`insert into crm_workflow_enrollments(workflow_id, business_id, version, contact_id, current_step, context) values ($1,$2,$3,$4,$5,$6)
          on conflict (workflow_id, contact_id) where status in ('active','waiting') do nothing returning id`, [w.id, req.params.businessId, w.published_version, c, def.start, JSON.stringify({ trigger: { type: 'manual' } })]);
        if (r.rows[0]) { added++; await t.query(`insert into crm_workflow_logs(enrollment_id, business_id, action, outcome, detail) values ($1,$2,'enroll','enrolled','{"trigger":"manual"}')`, [r.rows[0].id, req.params.businessId]); }
      }
      return { added };
    });
  });

  app.get('/:businessId/workflows/:id/enrollments', { schema: { tags: ['crm-workflows'], params: P.extend({ id: uuid }), querystring: z.object({ status: z.enum(['active', 'waiting', 'completed', 'removed', 'failed']).optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await member(t, req.params.businessId);
      const r = await t.query(`select e.*, c.first_name, c.last_name from crm_workflow_enrollments e left join crm_contacts c on c.id = e.contact_id
        where e.workflow_id = $1 and e.business_id = $2 and ($3::text is null or e.status = $3) order by e.created_at desc limit 500`, [req.params.id, req.params.businessId, req.query.status ?? null]);
      return { enrollments: r.rows.map(e => ({ id: e.id, contactId: e.contact_id, contactName: [e.first_name, e.last_name].filter(Boolean).join(' ') || null, status: e.status, version: e.version,
        currentStep: e.current_step, wakeAt: e.wake_at, waitingFor: e.wait_for?.types ?? null, stepsRun: e.steps_run, finishedReason: e.finished_reason, createdAt: e.created_at, finishedAt: e.finished_at })) };
    });
  });

  app.get('/:businessId/enrollments/:eid/logs', { schema: { tags: ['crm-workflows'], params: P.extend({ eid: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await member(t, req.params.businessId);
      const r = await t.query('select step_id, action, outcome, detail, at from crm_workflow_logs where enrollment_id = $1 and business_id = $2 order by id', [req.params.eid, req.params.businessId]);
      return { logs: r.rows.map(x => ({ stepId: x.step_id, action: x.action, outcome: x.outcome, detail: x.detail, at: x.at })) };
    });
  });

  app.post('/:businessId/enrollments/:eid/remove', { schema: { tags: ['crm-workflows'], params: P.extend({ eid: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const r = await t.query(`update crm_workflow_enrollments set status = 'removed', finished_reason = 'removed_by_user', finished_at = now(), wake_at = null where id = $1 and business_id = $2 and status in ('active','waiting') returning id`, [req.params.eid, req.params.businessId]);
      if (!r.rowCount) throw notFound('enrollment');
      await t.query(`insert into crm_workflow_logs(enrollment_id, business_id, action, outcome, detail) values ($1,$2,'finish','finished',$3)`, [req.params.eid, req.params.businessId, JSON.stringify({ status: 'removed', by: a.userId })]);
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- settings and custom values
  app.get('/:businessId/settings', { schema: { tags: ['crm-workflows'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await member(t, req.params.businessId);
      const s = (await t.query('select * from crm_settings where business_id = $1', [req.params.businessId])).rows[0];
      return { senderName: s?.sender_name ?? null, mailingAddress: s?.mailing_address ?? null, timeZone: s?.time_zone ?? 'America/Chicago', smsStartHour: s?.sms_start_hour ?? 8, smsEndHour: s?.sms_end_hour ?? 21 };
    });
  });
  app.put('/:businessId/settings', { schema: { tags: ['crm-workflows'], params: P, body: z.object({ senderName: z.string().trim().min(1).max(120), mailingAddress: z.string().trim().min(10).max(300),
    timeZone: z.string().max(60).default('America/Chicago'), smsStartHour: z.number().int().min(8).max(20).default(8), smsEndHour: z.number().int().min(9).max(21).default(21) }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    try { new Intl.DateTimeFormat('en-US', { timeZone: b.timeZone }); } catch { throw bad('bad_time_zone'); }
    if (b.smsEndHour <= b.smsStartHour) throw bad('bad_hours', 'The texting window must end after it starts.');
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      await t.query(`insert into crm_settings(business_id, sender_name, mailing_address, time_zone, sms_start_hour, sms_end_hour) values ($1,$2,$3,$4,$5,$6)
        on conflict (business_id) do update set sender_name = excluded.sender_name, mailing_address = excluded.mailing_address, time_zone = excluded.time_zone,
        sms_start_hour = excluded.sms_start_hour, sms_end_hour = excluded.sms_end_hour, updated_at = now()`, [req.params.businessId, b.senderName, b.mailingAddress, b.timeZone, b.smsStartHour, b.smsEndHour]);
      return { ok: true };
    });
  });
  app.get('/:businessId/custom-values', { schema: { tags: ['crm-workflows'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await member(t, req.params.businessId);
      return { values: (await t.query('select key, value, updated_at from crm_custom_values where business_id = $1 order by key', [req.params.businessId])).rows };
    });
  });
  app.put('/:businessId/custom-values/:key', { schema: { tags: ['crm-workflows'], params: P.extend({ key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/) }), body: z.object({ value: z.string().max(2000) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      await t.query(`insert into crm_custom_values(business_id, key, value, updated_by) values ($1,$2,$3,$4) on conflict (business_id, key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
        [req.params.businessId, req.params.key, req.body.value, a.userId]);
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- followers
  app.post('/:businessId/contacts/:id/followers', { schema: { tags: ['crm-workflows'], params: P.extend({ id: uuid }), body: z.object({ userId: uuid, follow: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await member(t, req.params.businessId);
      const team = (await t.query(`select 1 from business_members where business_id = $1 and user_id = $2 and status = 'active'`, [req.params.businessId, req.body.userId])).rowCount;
      if (!team) throw bad('not_on_team');
      if (req.body.follow) await t.query('insert into crm_contact_followers(business_id, contact_id, user_id) select $1, $2, $3 where exists (select 1 from crm_contacts where id = $2 and business_id = $1) on conflict do nothing', [req.params.businessId, req.params.id, req.body.userId]);
      else await t.query('delete from crm_contact_followers where contact_id = $1 and user_id = $2 and business_id = $3', [req.params.id, req.body.userId, req.params.businessId]);
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- forms
  app.post('/:businessId/forms', { schema: { tags: ['crm-workflows'], params: P, body: z.object({ name: z.string().trim().min(1).max(120), kind: z.enum(['form', 'survey']).default('form'),
    fields: z.array(fieldSchema).min(1).max(40), consentText: z.string().max(1000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.fields.some(f => f.mapTo === 'email' || f.mapTo === 'phone')) throw bad('form_needs_contact_field', 'Map one field to email or phone so submissions can become contacts.');
    const out = await app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const token = newToken(18);
      const r = await t.query('insert into crm_forms(business_id, name, kind, fields, consent_text, public_token, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id, public_token',
        [req.params.businessId, b.name, b.kind, JSON.stringify(b.fields), b.consentText ?? null, token, a.userId]);
      return { id: r.rows[0].id, publicToken: r.rows[0].public_token, url: `/v1/crm-public/forms/${r.rows[0].public_token}` };
    });
    return reply.code(201).send(out);
  });
  app.get('/:businessId/forms', { schema: { tags: ['crm-workflows'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await member(t, req.params.businessId);
      const r = await t.query(`select f.*, (select count(*)::int from crm_form_submissions s where s.form_id = f.id) n from crm_forms f where f.business_id = $1 order by f.created_at desc`, [req.params.businessId]);
      return { forms: r.rows.map(f => ({ id: f.id, name: f.name, kind: f.kind, status: f.status, fields: f.fields, publicToken: f.public_token, submissions: f.n })) };
    });
  });

  // ---------------------------------------------------------------- inbound webhooks
  app.post('/:businessId/workflows/:id/inbound-hook', { schema: { tags: ['crm-workflows'], params: P.extend({ id: uuid }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const w = (await t.query('select 1 from crm_workflows where id = $1 and business_id = $2', [req.params.id, req.params.businessId])).rowCount;
      if (!w) throw notFound('workflow');
      await t.query('update crm_inbound_hooks set revoked_at = now() where workflow_id = $1 and revoked_at is null', [req.params.id]);
      const token = newToken(24);
      await t.query('insert into crm_inbound_hooks(business_id, workflow_id, token_hash, created_by) values ($1,$2,$3,$4)', [req.params.businessId, req.params.id, hashToken(token), a.userId]);
      await audit(t, { actor: a.userId, action: 'crm.inbound_hook_create', targetType: 'crm_workflow', targetId: req.params.id, businessId: req.params.businessId });
      // The secret is shown once. Creating a new one turns off the old URL.
      return { url: `${app.cfg.API_PUBLIC_URL}/v1/crm-public/hooks/${token}` };
    });
    return reply.code(201).send(out);
  });

  // ---------------------------------------------------------------- outbound webhook destinations
  app.post('/:businessId/webhook-destinations', { schema: { tags: ['crm-workflows'], params: P, body: z.object({ name: z.string().trim().min(1).max(120), url: z.string().url().regex(/^https:\/\//).max(500) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const host = new URL(req.body.url).hostname;
    if (/^(localhost|.*\.local|.*\.internal|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|0\.)/i.test(host)) throw bad('private_destination', 'Webhook destinations must be public internet addresses.');
    const out = await app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const secret = newToken(32);
      const id = (await t.query('select gen_random_uuid() id')).rows[0].id;
      await t.query(`insert into crm_webhook_destinations(id, business_id, name, url, signing_secret_enc, requested_by) values ($1,$2,$3,$4,$5,$6)`,
        [id, req.params.businessId, req.body.name, req.body.url, app.crypto.encrypt(secret, `whd:${id}`), a.userId]);
      await audit(t, { actor: a.userId, action: 'crm.webhook_destination_request', targetType: 'crm_webhook_destination', targetId: id, businessId: req.params.businessId, detail: { host } });
      // The signing secret is shown once so the receiver can verify x-thenet-signature.
      return { id, status: 'pending', signingSecret: secret };
    });
    return reply.code(201).send(out);
  });
  app.get('/:businessId/webhook-destinations', { schema: { tags: ['crm-workflows'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await manager(t, req.params.businessId);
      const r = await t.query('select id, name, url, status, decided_at, decision_note, created_at from crm_webhook_destinations where business_id = $1 order by created_at desc', [req.params.businessId]);
      const d = await t.query(`select status, hold_reason, count(*)::int n from crm_webhook_deliveries where business_id = $1 group by 1, 2`, [req.params.businessId]);
      return { destinations: r.rows, deliveries: d.rows };
    });
  });
};

// Platform review of outbound destinations. Requires a platform-level role and multifactor sign-in.
export const platformWebhookRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/webhook-destinations', { schema: { tags: ['platform'], querystring: z.object({ status: z.enum(['pending', 'approved', 'rejected', 'disabled']).default('pending') }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query(`select app.has_perm('platform.integrations.approve') ok`)).rows[0].ok) throw forbidden();
      const r = await t.query(`select d.id, d.name, d.url, d.status, d.created_at, b.display_name business from crm_webhook_destinations d join businesses b on b.id = d.business_id where d.status = $1 order by d.created_at`, [req.query.status]);
      return { destinations: r.rows };
    });
  });
  app.post('/webhook-destinations/:id/decision', { schema: { tags: ['platform'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['approved', 'rejected', 'disabled']), note: z.string().min(3).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    if (!a.mfa) throw forbidden('mfa_required');
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query(`select app.has_perm('platform.integrations.approve') ok`)).rows[0].ok) throw forbidden();
      const r = await t.query(`update crm_webhook_destinations set status = $2, decided_by = $3, decided_at = now(), decision_note = $4 where id = $1 returning business_id`, [req.params.id, req.body.decision, a.userId, req.body.note]);
      if (!r.rowCount) throw notFound('destination');
      if (req.body.decision !== 'approved') await t.query(`update crm_webhook_deliveries set status = 'held', hold_reason = 'destination_not_approved' where destination_id = $1 and status = 'queued'`, [req.params.id]);
      await audit(t, { actor: a.userId, action: 'platform.webhook_destination_decision', targetType: 'crm_webhook_destination', targetId: req.params.id, businessId: r.rows[0].business_id, detail: { decision: req.body.decision } });
      return { ok: true };
    });
  });
};

// Public endpoints: lead forms, inbound webhooks and the unsubscribe link. No sign-in; each is reached only through its secret token.
export const crmPublicRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/forms/:token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['crm-public'], params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16,40}$/) }) } }, async (req) => {
    const f = await app.db.system(t => t.query(`select f.name, f.kind, f.fields, f.consent_text, b.display_name from crm_forms f join businesses b on b.id = f.business_id where f.public_token = $1 and f.status = 'active' and b.status = 'active'`, [req.params.token]).then(r => r.rows[0]));
    if (!f) throw notFound('form');
    return { name: f.name, kind: f.kind, business: f.display_name, fields: f.fields, consentText: f.consent_text };
  });

  app.post('/forms/:token', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { tags: ['crm-public'], params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16,40}$/) }),
    body: z.object({ answers: z.record(z.string(), z.union([z.string().max(2000), z.boolean()])), consent: z.boolean().default(false), website: z.string().max(0).optional() }) } }, async (req, reply) => {
    // "website" is a hidden field people never fill; bots that fill it get the same reply and nothing is stored.
    if (req.body.website) return reply.code(201).send({ ok: true });
    const out = await app.db.system(async t => {
      const f = (await t.query(`select f.* from crm_forms f join businesses b on b.id = f.business_id where f.public_token = $1 and f.status = 'active' and b.status = 'active'`, [req.params.token])).rows[0];
      if (!f) throw notFound('form');
      const fields = f.fields as z.infer<typeof fieldSchema>[];
      const ans: Record<string, string | boolean> = {};
      for (const fd of fields) {
        const v = req.body.answers[fd.key];
        if (fd.required && (v == null || v === '' || v === false)) throw bad('field_required', `${fd.label} is required.`);
        if (v == null) continue;
        if (fd.type === 'email' && typeof v === 'string' && v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw bad('bad_email');
        if (fd.type === 'select' && fd.options && typeof v === 'string' && v && !fd.options.includes(v)) throw bad('bad_option');
        ans[fd.key] = v;
      }
      const map = (k: string) => { const fd = fields.find(x => x.mapTo === k); const v = fd ? ans[fd.key] : undefined; return typeof v === 'string' && v.trim() ? v.trim() : null; };
      const email = map('email')?.toLowerCase() ?? null; const phone = map('phone');
      if (!email && !phone) throw bad('contact_field_required', 'Enter an email or phone number.');
      const consent = !!f.consent_text && req.body.consent;
      let c = (await t.query(`select * from crm_contacts where business_id = $1 and merged_into is null and archived_at is null and (($2::text is not null and email = $2::citext) or ($3::text is not null and phone = $3)) order by created_at limit 1`, [f.business_id, email, phone])).rows[0];
      let created = false;
      if (!c) {
        c = (await t.query(`insert into crm_contacts(business_id, first_name, last_name, email, phone, title, birth_date, source, source_detail, email_ok, sms_ok, created_by)
          values ($1,$2,$3,$4,$5,$6,$7,'website',$8,$9,$10,$11) returning *`, [f.business_id, map('first_name'), map('last_name'), email, phone, map('title'),
            map('birth_date') && /^\d{4}-\d{2}-\d{2}$/.test(map('birth_date')!) ? map('birth_date') : null, `Form: ${f.name}`.slice(0, 200), consent && !!email, consent && !!phone, f.created_by])).rows[0];
        created = true;
      }
      const sub = await t.query('insert into crm_form_submissions(form_id, business_id, contact_id, answers, consent_given) values ($1,$2,$3,$4,$5) returning id', [f.id, f.business_id, c.id, JSON.stringify(ans), consent]);
      await t.query(`insert into crm_activities(business_id, contact_id, kind, body, owner_user_id) values ($1,$2,'form',$3,$4)`, [f.business_id, c.id, `Submitted ${f.kind} ${f.name}`, c.owner_user_id]);
      if (consent) await t.query(`insert into crm_activities(business_id, contact_id, kind, body, owner_user_id) values ($1,$2,'form',$3,$4)`, [f.business_id, c.id, `Consent given on ${f.name}: ${f.consent_text}`.slice(0, 10000), c.owner_user_id]);
      if (created) await emit(t, f.business_id, 'contact.created', { contactId: c.id, payload: { source: 'website' } });
      const payload = { formId: f.id, submissionId: sub.rows[0].id, consent_given: consent, ...Object.fromEntries(Object.entries(ans).map(([k, v]) => [`answer_${k}`, v])) };
      await emit(t, f.business_id, f.kind === 'survey' ? 'survey.submitted' : 'form.submitted', { contactId: c.id, payload });
      return { ok: true };
    });
    return reply.code(201).send(out);
  });

  app.post('/hooks/:token', { bodyLimit: 32 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['crm-public'], params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,60}$/) }), body: z.record(z.string(), z.any()) } }, async (req, reply) => {
    const r = await app.db.system(async t => {
      const h = (await t.query(`select h.* from crm_inbound_hooks h join crm_workflows w on w.id = h.workflow_id where h.token_hash = $1 and h.revoked_at is null and w.status = 'published'`, [hashToken(req.params.token)])).rows[0];
      if (!h) return null;
      const body = req.body as Record<string, unknown>;
      const flat: Record<string, string | number | boolean | null> = {};
      for (const [k, v] of Object.entries(body).slice(0, 100)) if (/^[a-zA-Z0-9_]{1,60}$/.test(k)) flat[k] = v == null || typeof v === 'object' ? (v == null ? null : JSON.stringify(v).slice(0, 2000)) : typeof v === 'string' ? v.slice(0, 2000) : v as number | boolean;
      const email = typeof flat.email === 'string' ? flat.email.toLowerCase() : null; const phone = typeof flat.phone === 'string' ? flat.phone : null;
      const c = email || phone ? (await t.query(`select id from crm_contacts where business_id = $1 and merged_into is null and archived_at is null and (($2::text is not null and email = $2::citext) or ($3::text is not null and phone = $3)) limit 1`, [h.business_id, email, phone])).rows[0] : null;
      await emit(t, h.business_id, 'inbound_webhook', { contactId: c?.id ?? null, payload: { ...flat, workflowId: h.workflow_id } });
      return true;
    });
    if (!r) return reply.code(404).send({ error: 'not_found', message: 'Unknown or inactive webhook.' });
    return reply.code(202).send({ ok: true });
  });

  // One-click unsubscribe from a business's workflow emails (15 U.S.C. 7704(a)(3) and (a)(4)). Takes effect immediately.
  app.get('/unsubscribe/:token', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, schema: { tags: ['crm-public'], params: z.object({ token: z.string().max(100) }) } }, async (req, reply) => {
    const id = checkUnsubscribeToken(app.cfg, req.params.token);
    if (!id) return reply.code(404).send({ error: 'not_found', message: 'This unsubscribe link is not valid.' });
    await app.db.system(async t => {
      const c = (await t.query('update crm_contacts set email_ok = false where id = $1 returning business_id, owner_user_id, email_ok', [id])).rows[0];
      if (!c) return;
      await t.query(`insert into crm_activities(business_id, contact_id, kind, body, owner_user_id) values ($1,$2,'email','Unsubscribed from workflow emails by link',$3)`, [c.business_id, id, c.owner_user_id]);
      await emit(t, c.business_id, 'contact.dnd', { contactId: id, payload: { channel: 'email', dnd: true, via: 'unsubscribe_link' } });
    });
    return reply.type('text/plain; charset=utf-8').send('You are unsubscribed. You will not receive more of these emails.');
  });
};
