import { createHash, createHmac } from 'node:crypto';
import { z } from 'zod';
import type { Config } from '../../config.js';
import type { Db, Tx } from '../../db.js';
import { FieldCrypto } from '../../security/fieldcrypto.js';
import { renderTemplate } from '../templates.js';
import { notify } from '../notify.js';


import { createTestimonialRequest } from '../testimonial-requests.js';
import { RUNNABLE_ACTIONS, RUNNABLE_TRIGGERS, catalogEntry } from './catalog.js';

/** The CRM contact page for this contact (RR-73), or the CRM itself when the step has no contact. */
export function crmLink(c: { id?: string | null } | null) {
  return c?.id ? `/portal/crm?contact=${c.id}` : '/portal/crm';
}

// CRM workflow engine. Deterministic: the same events and clock give the same path. Runs in the worker under the owner role, so every
// query below names the business explicitly. Nothing leaves the platform from here: email and text go to the outbox, which delivers
// only when communications are approved, and outbound webhooks are held until a platform administrator approves the destination.

// ---------------------------------------------------------------- definition schema
const OPS = ['eq', 'neq', 'contains', 'not_contains', 'starts_with', 'ends_with', 'is_empty', 'is_not_empty', 'gt', 'gte', 'lt', 'lte',
  'has_tag', 'not_has_tag', 'in', 'not_in', 'before', 'after'] as const;
const scalar = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);
export const condSchema = z.object({ field: z.string().regex(/^(contact|opportunity|event|context|custom_value|business)(\.[a-zA-Z0-9_]+){1,2}$/), op: z.enum(OPS), value: z.union([scalar, z.array(scalar).max(50)]).optional() });
export const groupSchema = z.object({ all: z.array(condSchema).max(30).optional(), any: z.array(condSchema).max(30).optional() });
const stepId = z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/);
export const stepSchema = z.object({
  id: stepId, type: z.string().max(40), name: z.string().max(120).optional(),
  config: z.record(z.string(), z.any()).default({}),
  next: stepId.nullable().optional(),
  branches: z.array(z.object({ name: z.string().max(80), when: groupSchema, next: stepId.nullable() })).max(10).optional(),
  else: stepId.nullable().optional(),
});
export const triggerSchema = z.object({ type: z.string().max(60), filters: groupSchema.optional(), config: z.record(z.string(), z.any()).default({}) });
export const definitionSchema = z.object({ triggers: z.array(triggerSchema).max(10).default([]), steps: z.array(stepSchema).max(200).default([]), start: stepId.nullable().default(null), maxSendsPerContact: z.number().int().min(1).max(200).default(20) });
export type Definition = z.infer<typeof definitionSchema>;
export type Step = z.infer<typeof stepSchema>;
type Group = z.infer<typeof groupSchema>;

const MAX_STEPS_PER_RUN = 100;
const MAX_STEPS_TOTAL = 500;
const MAX_EMIT_DEPTH = 5;

/** Returns every problem with a definition; an empty list means it can be published. */
export function validateDefinition(d: Definition): string[] {
  const p: string[] = [];
  const ids = new Set<string>();
  for (const s of d.steps) { if (ids.has(s.id)) p.push(`Step ${s.id} is listed twice.`); ids.add(s.id); }
  if (d.triggers.length === 0) p.push('Add at least one trigger.');
  for (const t of d.triggers) {
    if (!RUNNABLE_TRIGGERS.has(t.type)) {
      const e = catalogEntry('trigger', t.type);
      p.push(e ? `Trigger "${e.ghl}" is not available yet: ${e.note}.` : `Unknown trigger ${t.type}.`);
    }
  }
  if (d.steps.length && !d.start) p.push('Choose the first step.');
  if (d.start && !ids.has(d.start)) p.push(`The first step ${d.start} does not exist.`);
  const ref = (from: string, to: string | null | undefined) => { if (to && !ids.has(to)) p.push(`Step ${from} points to ${to}, which does not exist.`); };
  for (const s of d.steps) {
    if (!RUNNABLE_ACTIONS.has(s.type)) {
      const e = catalogEntry('action', s.type);
      p.push(e ? `Action "${e.ghl}" in step ${s.id} is not available yet: ${e.note}.` : `Unknown action ${s.type} in step ${s.id}.`);
    }
    ref(s.id, s.next); ref(s.id, s.else);
    for (const b of s.branches ?? []) ref(s.id, b.next);
    if (s.type === 'goto') { if (!s.config.target) p.push(`Go To step ${s.id} needs a target.`); else ref(s.id, s.config.target); }
    if (s.type === 'split') {
      const paths = (s.config.paths ?? []) as { percent: number; next: string | null }[];
      const total = paths.reduce((a, x) => a + Number(x.percent || 0), 0);
      if (paths.length < 2 || total !== 100) p.push(`Split step ${s.id} needs two or more paths that add up to 100 percent.`);
      for (const x of paths) ref(s.id, x.next);
    }
    if (s.type === 'wait') {
      const c = s.config;
      if (!c.minutes && !c.hours && !c.days && !c.until && !c.window && !c.event) p.push(`Wait step ${s.id} needs a delay, a date, a time window or an event.`);
      if (c.event) ref(s.id, c.event.timeoutNext);
    }
    if (s.type === 'if_else' && !(s.branches?.length)) p.push(`If/else step ${s.id} needs at least one branch.`);
    if (s.type === 'send_email' && (!s.config.subject || !s.config.body)) p.push(`Email step ${s.id} needs a subject and a message.`);
    if (s.type === 'send_sms' && !s.config.body) p.push(`Text step ${s.id} needs a message.`);
    if (s.type === 'webhook' && !s.config.destinationId) p.push(`Webhook step ${s.id} needs a destination.`);
    if (s.type === 'drip' && (!(s.config.batchSize > 0) || !(s.config.intervalMinutes > 0))) p.push(`Drip step ${s.id} needs a batch size and an interval.`);
  }
  return p;
}

// ---------------------------------------------------------------- events
export interface EmitInput { contactId?: string | null; opportunityId?: string | null; payload?: Record<string, unknown>; dedupeKey?: string | null }
/** Records an event that may start or resume workflows. Safe inside a request transaction: the database checks the caller belongs to the business. */
export async function emit(t: Tx, businessId: string, type: string, e: EmitInput = {}) {
  await t.query('select app.wf_emit($1,$2,$3,$4,$5,$6)', [businessId, type, e.contactId ?? null, e.opportunityId ?? null, JSON.stringify(e.payload ?? {}), e.dedupeKey ?? null]);
}

// ---------------------------------------------------------------- conditions and merge fields
interface Env {
  t: Tx; cfg: Config; crypto: FieldCrypto; now: Date;
  enr: any; wf: any; def: Definition; business: any; settings: any;
  contact: any | null; opportunity: any | null; event: Record<string, unknown>; context: Record<string, any>; customValues: Record<string, string>;
}

function resolve(env: Pick<Env, 'contact' | 'opportunity' | 'event' | 'context' | 'customValues' | 'business'>, path: string): unknown {
  const [root, a, b] = path.split('.');
  const pick = (o: any, k?: string) => (o == null || k == null ? undefined : o[k]);
  switch (root) {
    case 'contact': return a === 'custom' ? pick(env.contact?.custom, b) : pick(env.contact, a);
    case 'opportunity': return pick(env.opportunity, a);
    case 'event': return b ? pick(pick(env.event, a), b) : pick(env.event, a);
    case 'context': return b ? pick(pick(env.context, a), b) : pick(env.context, a);
    case 'custom_value': return env.customValues[a!];
    case 'business': return a === 'name' ? env.business?.display_name : pick(env.business, a);
    default: return undefined;
  }
}

const str = (v: unknown) => (v == null ? '' : Array.isArray(v) ? v.join(', ') : String(v));
const num = (v: unknown) => (v === '' || v == null ? NaN : Number(v));
function test(actual: unknown, op: (typeof OPS)[number], expected: unknown): boolean {
  const A = str(actual).toLowerCase(); const E = str(expected).toLowerCase();
  switch (op) {
    case 'eq': return typeof actual === 'boolean' || typeof expected === 'boolean' ? String(actual) === String(expected) : A === E;
    case 'neq': return A !== E;
    case 'contains': return A.includes(E);
    case 'not_contains': return !A.includes(E);
    case 'starts_with': return A.startsWith(E);
    case 'ends_with': return A.endsWith(E);
    case 'is_empty': return A === '' || (Array.isArray(actual) && actual.length === 0);
    case 'is_not_empty': return !(A === '' || (Array.isArray(actual) && actual.length === 0));
    case 'gt': return num(actual) > num(expected);
    case 'gte': return num(actual) >= num(expected);
    case 'lt': return num(actual) < num(expected);
    case 'lte': return num(actual) <= num(expected);
    case 'has_tag': return Array.isArray(actual) && actual.map(x => String(x).toLowerCase()).includes(E);
    case 'not_has_tag': return !(Array.isArray(actual) && actual.map(x => String(x).toLowerCase()).includes(E));
    case 'in': return Array.isArray(expected) && expected.map(x => str(x).toLowerCase()).includes(A);
    case 'not_in': return !(Array.isArray(expected) && expected.map(x => str(x).toLowerCase()).includes(A));
    case 'before': return new Date(str(actual)).getTime() < new Date(str(expected)).getTime();
    case 'after': return new Date(str(actual)).getTime() > new Date(str(expected)).getTime();
  }
}
export function matches(env: Pick<Env, 'contact' | 'opportunity' | 'event' | 'context' | 'customValues' | 'business'>, g?: Group | null): boolean {
  if (!g) return true;
  const one = (c: z.infer<typeof condSchema>) => test(resolve(env, c.field), c.op, c.value);
  if (g.all?.length && !g.all.every(one)) return false;
  if (g.any?.length && !g.any.some(one)) return false;
  return true;
}

/** Fills {{contact.first_name}} style fields. Output is plain text; unknown fields become empty. */
export function merge(env: Pick<Env, 'contact' | 'opportunity' | 'event' | 'context' | 'customValues' | 'business'>, s: unknown, max = 5000) {
  return str(s).replace(/\{\{\s*([a-z_]+(?:\.[a-zA-Z0-9_]+){1,2})\s*\}\}/g, (_, p: string) => str(resolve(env, p))).slice(0, max);
}

// ---------------------------------------------------------------- time helpers
function localParts(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(d)) o[p.type] = p.value;
  const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(o.weekday!) + 1;
  return { y: Number(o.year), m: Number(o.month), d: Number(o.day), h: Number(o.hour) % 24, min: Number(o.minute), wd, date: `${o.year}-${o.month}-${o.day}` };
}
/** First moment at or after `from`, in 5-minute steps, where `ok` holds for the local time. Gives up after 8 days. */
export function nextWindow(from: Date, tz: string, ok: (p: ReturnType<typeof localParts>) => boolean) {
  const start = new Date(Math.ceil(from.getTime() / 300000) * 300000);
  if (ok(localParts(from, tz))) return from;
  for (let i = 0; i < 8 * 288; i++) { const c = new Date(start.getTime() + i * 300000); if (ok(localParts(c, tz))) return c; }
  return null;
}
export const localDateIn = (d: Date, tz: string) => localParts(d, tz).date;
const stableBucket = (s: string) => parseInt(createHash('sha256').update(s).digest('hex').slice(0, 8), 16) % 100;

// ---------------------------------------------------------------- step handlers
interface Result { next?: string | null; wait?: { until?: Date; event?: { types: string[]; match?: Record<string, unknown>; timeoutAt?: Date | null; timeoutNext?: string | null; onEvent?: string | null } };
  stop?: 'completed' | 'removed'; outcome?: 'ok' | 'skipped' | 'blocked' | 'branch' | 'waiting'; detail?: Record<string, unknown> }
type Handler = (s: Step, env: Env) => Promise<Result>;

const CONTACT_FIELDS = new Set(['first_name', 'last_name', 'email', 'phone', 'title', 'source_detail', 'birth_date', 'time_zone']);
const depth = (env: Env) => Number((env.event as any)?.via_depth ?? 0) + 1;

async function reloadContact(env: Env) {
  if (!env.enr.contact_id) { env.contact = null; return; }
  env.contact = (await env.t.query('select * from crm_contacts where id = $1 and business_id = $2', [env.enr.contact_id, env.business.id])).rows[0] ?? null;
}
async function activity(env: Env, kind: string, body: string, opportunityId?: string | null) {
  await env.t.query(`insert into crm_activities(business_id, contact_id, opportunity_id, kind, body, actor_user_id, owner_user_id) values ($1,$2,$3,$4,$5,null,$6)`,
    [env.business.id, env.contact?.id ?? null, opportunityId ?? null, kind, body.slice(0, 10000), env.contact?.owner_user_id ?? null]);
}
/** Writes a CRM message to the outbox. The database checks again that the contact still gives permission for the channel. */
// V30I-0418 (V30 V4): a workflow sends at most maxSendsPerContact emails and texts to one contact, counted from the messages written to the
// outbox across every enrollment and version of the workflow, so leaving and re-entering does not start the count again.
async function crmOutbox(env: Env, ch: 'email' | 'sms', to: string, tpl: 'crm_workflow_email' | 'crm_workflow_sms', locale: 'en' | 'es', vars: Record<string, string>, dk: string): Promise<{ queued: boolean; reason: string }> {
  const r = renderTemplate(tpl, locale, vars);
  await env.t.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [env.wf.id + ':' + env.contact.id]);
  const existing = await env.t.query('select status from outbound_messages where dedupe_key = $1 and business_id = $2 and crm_contact_id = $3', [dk, env.business.id, env.contact.id]);
  if (existing.rowCount) return { queued: existing.rows[0].status !== 'suppressed', reason: 'duplicate' };
  const count = Number((await env.t.query(`select count(*)::int n from outbound_messages m join crm_workflow_enrollments e on split_part(m.dedupe_key, ':', 2) = e.id::text
    where e.workflow_id = $1 and e.business_id = $2 and e.contact_id = $3 and m.business_id = $2 and m.crm_contact_id = $3
      and split_part(m.dedupe_key, ':', 1) = 'wf' and m.template_key in ('crm_workflow_sms', 'crm_workflow_email')`, [env.wf.id, env.business.id, env.contact.id])).rows[0].n);
  if (count >= env.def.maxSendsPerContact) return { queued: false, reason: 'maximum_sends_reached' };
  await env.t.query('select app.outbox_put_crm($1,$2,$3,$4,$5,$6,$7,$8,$9)', [env.business.id, env.contact.id, ch, to, tpl, locale, r.subject || null, r.text, dk]);
  const out = (await env.t.query('select status from outbound_messages where dedupe_key = $1 and business_id = $2 and crm_contact_id = $3', [dk, env.business.id, env.contact.id])).rows[0];
  if (!out || out.status === 'suppressed') return { queued: false, reason: 'delivery_suppressed' };
  return { queued: true, reason: 'queued' };
}
const needContact = (env: Env): Result | null => (env.contact ? null : { outcome: 'skipped', detail: { reason: 'no_contact' } });
async function teamUsers(env: Env, ids: string[]) {
  if (!ids.length) return [] as string[];
  return (await env.t.query(`select user_id from business_members where business_id = $1 and status = 'active' and user_id = any($2::uuid[])`, [env.business.id, ids])).rows.map(r => r.user_id as string);
}
async function emitFrom(env: Env, type: string, payload: Record<string, unknown>, opportunityId?: string | null) {
  if (depth(env) > MAX_EMIT_DEPTH) return;
  await emit(env.t, env.business.id, type, { contactId: env.contact?.id ?? null, opportunityId: opportunityId ?? null,
    payload: { ...payload, via_workflow: env.wf.id, via_depth: depth(env) }, dedupeKey: `wf:${env.enr.id}:${env.enr.steps_run}:${type}` });
}

const H: Record<string, Handler> = {
  // ---- contact
  async create_contact(s, env) {
    const f = s.config.fields ?? {};
    const v = (k: string) => (f[k] != null ? merge(env, f[k], 254) || null : null);
    const email = v('email')?.toLowerCase() ?? null; const phone = v('phone');
    if (!v('first_name') && !v('last_name') && !email && !phone) return { outcome: 'skipped', detail: { reason: 'no_identifying_field' } };
    const dup = email || phone ? (await env.t.query(`select id from crm_contacts where business_id = $1 and merged_into is null and archived_at is null and (($2::text is not null and email = $2::citext) or ($3::text is not null and phone = $3)) limit 1`, [env.business.id, email, phone])).rows[0] : null;
    let id = dup?.id as string | undefined;
    if (!id) {
      id = (await env.t.query(`insert into crm_contacts(business_id, first_name, last_name, email, phone, source, source_detail, created_by, owner_user_id) values ($1,$2,$3,$4,$5,'other',$6,$7,null) returning id`,
        [env.business.id, v('first_name'), v('last_name'), email, phone, `Workflow: ${env.wf.name}`.slice(0, 200), env.wf.created_by])).rows[0].id;
    }
    if (!env.enr.contact_id) { env.enr.contact_id = id; await env.t.query('update crm_workflow_enrollments set contact_id = $2 where id = $1', [env.enr.id, id]); await reloadContact(env); }
    env.context.created_contact_id = id;
    if (!dup) await emitFrom(env, 'contact.created', { source: 'other' });
    return { detail: { contactId: id, existing: !!dup } };
  },
  async find_contact(s, env) {
    const by = s.config.by === 'phone' ? 'phone' : 'email';
    const value = merge(env, s.config.value, 254).trim();
    if (!value) return { outcome: 'skipped', detail: { reason: 'empty_value' } };
    const r = (await env.t.query(`select id from crm_contacts where business_id = $1 and merged_into is null and archived_at is null and ${by === 'email' ? 'email = $2::citext' : 'phone = $2'} order by created_at limit 1`, [env.business.id, value])).rows[0];
    env.context.found_contact_id = r?.id ?? null;
    if (r && s.config.useAsContact && !env.enr.contact_id) { env.enr.contact_id = r.id; await env.t.query('update crm_workflow_enrollments set contact_id = $2 where id = $1', [env.enr.id, r.id]); await reloadContact(env); }
    return { detail: { found: !!r } };
  },
  async update_contact_field(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const field = String(s.config.field ?? '');
    const value = merge(env, s.config.value, 500);
    if (field.startsWith('custom.')) {
      const k = field.slice(7); if (!/^[a-zA-Z0-9_]{1,40}$/.test(k)) return { outcome: 'blocked', detail: { reason: 'bad_field' } };
      await env.t.query(`update crm_contacts set custom = custom || jsonb_build_object($3::text, $4::text) where id = $1 and business_id = $2`, [env.contact.id, env.business.id, k, value]);
    } else if (CONTACT_FIELDS.has(field)) {
      if (field === 'birth_date' && value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { outcome: 'blocked', detail: { reason: 'bad_date' } };
      await env.t.query(`update crm_contacts set ${field} = nullif($3, '') where id = $1 and business_id = $2`, [env.contact.id, env.business.id, value]);
    } else return { outcome: 'blocked', detail: { reason: 'field_not_editable', field } };
    await reloadContact(env);
    await emitFrom(env, 'contact.changed', { fields: [field] });
    return { detail: { field } };
  },
  async add_tag(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const tags = ([] as string[]).concat(s.config.tags ?? s.config.tag ?? []).map(x => merge(env, x, 40).trim()).filter(Boolean);
    const added = tags.filter(x => !env.contact.tags.map((y: string) => y.toLowerCase()).includes(x.toLowerCase()));
    if (!added.length) return { outcome: 'skipped', detail: { reason: 'already_tagged' } };
    await env.t.query('update crm_contacts set tags = tags || $3::text[] where id = $1 and business_id = $2', [env.contact.id, env.business.id, added]);
    await reloadContact(env);
    for (const tag of added) await emitFrom(env, 'contact.tag', { tag, action: 'added' });
    return { detail: { added } };
  },
  async remove_tag(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const tags = ([] as string[]).concat(s.config.tags ?? s.config.tag ?? []).map(x => merge(env, x, 40).trim().toLowerCase());
    const removed = env.contact.tags.filter((x: string) => tags.includes(x.toLowerCase()));
    if (!removed.length) return { outcome: 'skipped', detail: { reason: 'not_tagged' } };
    await env.t.query('update crm_contacts set tags = array(select x from unnest(tags) x where not (lower(x) = any($3::text[]))) where id = $1 and business_id = $2', [env.contact.id, env.business.id, tags]);
    await reloadContact(env);
    for (const tag of removed) await emitFrom(env, 'contact.tag', { tag, action: 'removed' });
    return { detail: { removed } };
  },
  async assign_user(s, env) {
    const nc = needContact(env); if (nc) return nc;
    if (s.config.onlyUnassigned && env.contact.owner_user_id) return { outcome: 'skipped', detail: { reason: 'already_assigned' } };
    const pool = await teamUsers(env, ([] as string[]).concat(s.config.userIds ?? []));
    if (!pool.length) return { outcome: 'blocked', detail: { reason: 'no_active_team_member' } };
    // Balanced assignment: the team member with the fewest open contacts, ties broken by the order given.
    const counts = (await env.t.query(`select owner_user_id, count(*)::int n from crm_contacts where business_id = $1 and archived_at is null and owner_user_id = any($2::uuid[]) group by 1`, [env.business.id, pool])).rows;
    const n = (u: string) => counts.find(c => c.owner_user_id === u)?.n ?? 0;
    const pick = pool.reduce((a, u) => (n(u) < n(a) ? u : a), pool[0]!);
    await env.t.query('update crm_contacts set owner_user_id = $3 where id = $1 and business_id = $2', [env.contact.id, env.business.id, pick]);
    await activity(env, 'assignment', `Assigned by workflow ${env.wf.name}`);
    await reloadContact(env);
    await emitFrom(env, 'contact.changed', { fields: ['owner_user_id'] });
    return { detail: { userId: pick } };
  },
  async remove_assigned_user(_s, env) {
    const nc = needContact(env); if (nc) return nc;
    await env.t.query('update crm_contacts set owner_user_id = null where id = $1 and business_id = $2', [env.contact.id, env.business.id]);
    await reloadContact(env);
    await emitFrom(env, 'contact.changed', { fields: ['owner_user_id'] });
    return {};
  },
  async set_dnd(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const ch = ['email', 'sms', 'all'].includes(s.config.channel) ? s.config.channel as 'email' | 'sms' | 'all' : 'all';
    const dnd = s.config.dnd !== false;
    if (!dnd) {
      // Turning permission back on needs fresh consent: only a form submission where the person checked the consent box counts.
      if (!(env.event.type === 'form.submitted' && env.event.consent_given === true)) return { outcome: 'blocked', detail: { reason: 'consent_required' } };
    }
    const sets = ch === 'all' ? (dnd ? 'email_ok = false, sms_ok = false, do_not_contact = true' : 'email_ok = true, sms_ok = true, do_not_contact = false')
      : ch === 'email' ? `email_ok = ${!dnd}` : `sms_ok = ${!dnd}`;
    await env.t.query(`update crm_contacts set ${sets} where id = $1 and business_id = $2`, [env.contact.id, env.business.id]);
    await reloadContact(env);
    await emitFrom(env, 'contact.dnd', { channel: ch, dnd });
    return { detail: { channel: ch, dnd } };
  },
  async add_note(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const body = merge(env, s.config.body, 10000);
    if (!body.trim()) return { outcome: 'skipped', detail: { reason: 'empty' } };
    await activity(env, 'note', body);
    await emitFrom(env, 'note.added', {});
    return {};
  },
  async add_task(s, env) {
    const title = merge(env, s.config.title, 300).trim();
    if (!title) return { outcome: 'skipped', detail: { reason: 'empty' } };
    const assignee = s.config.assignTo === 'contact_owner' ? env.contact?.owner_user_id ?? null : (await teamUsers(env, s.config.assignTo ? [s.config.assignTo] : []))[0] ?? env.contact?.owner_user_id ?? null;
    const due = s.config.dueInHours ? new Date(env.now.getTime() + Number(s.config.dueInHours) * 3600e3) : null;
    const r = await env.t.query(`insert into crm_tasks(business_id, contact_id, opportunity_id, title, due_at, assigned_to, origin, dedupe_key) values ($1,$2,$3,$4,$5,$6,'workflow',$7) on conflict (dedupe_key) do nothing returning id`,
      [env.business.id, env.contact?.id ?? null, env.opportunity?.id ?? null, title, due, assignee, `wf:${env.enr.id}:${s.id}:${env.enr.steps_run}`]);
    const id = r.rows[0]?.id;
    if (id && assignee) await notify(env.t, { userId: assignee, event: 'crm.task_assigned', title: 'New task', body: title, link: '/portal/crm', dedupeKey: `task:${id}` });
    if (id) await emitFrom(env, 'task.added', { taskId: id });
    return { detail: { taskId: id ?? null } };
  },
  async edit_conversation(s, env) {
    // RR-203: sets the status of the contact's linked conversations in the CRM inbox. It never reads or sends messages.
    const nc = needContact(env); if (nc) return nc;
    const status = String(s.config.status ?? '');
    if (!['open', 'pending', 'resolved', 'archived'].includes(status)) return { outcome: 'skipped', detail: { reason: 'no_status' } };
    const r = await env.t.query(`update crm_inbox_threads set status = $3 where business_id = $1 and contact_id = $2 and status <> $3 returning id`, [env.business.id, env.contact.id, status]);
    if (!r.rowCount) return { outcome: 'skipped', detail: { reason: 'no_linked_conversation' } };
    return { detail: { threads: r.rowCount, status } };
  },
  async update_appointment(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const status = String(s.config.status ?? '');
    if (!['held', 'no_show', 'canceled'].includes(status)) return { outcome: 'skipped', detail: { reason: 'no_status' } };
    // The appointment from the trigger when it belongs to this contact, otherwise the contact's next scheduled appointment.
    const fromEvent = typeof env.event?.appointmentId === 'string' ? env.event.appointmentId : null;
    const a = (await env.t.query(`select * from crm_appointments where business_id = $1 and contact_id = $2 and status = 'scheduled' and ($3::uuid is null or id = $3::uuid)
      order by starts_at limit 1`, [env.business.id, env.contact.id, fromEvent])).rows[0];
    if (!a) return { outcome: 'skipped', detail: { reason: 'no_scheduled_appointment' } };
    await env.t.query(`update crm_appointments set status = $2 where id = $1`, [a.id, status]);
    const label = status === 'held' ? 'Held' : status === 'no_show' ? 'No-show' : 'Canceled';
    await activity(env, 'meeting', `Appointment marked ${label} by a workflow: ${a.title}`);
    await emitFrom(env, 'appointment.status', { appointmentId: a.id, title: a.title, status });
    return { detail: { appointmentId: a.id, status } };
  },
  async copy_contact(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const target = String(s.config.targetBusinessId ?? '');
    const ok = (await env.t.query(`select 1 from businesses b join business_members m on m.business_id = b.id
      where b.id = $1 and b.association_id = $2 and m.user_id = $3 and m.status = 'active' and m.role in ('owner','manager')`, [target, env.business.association_id, env.wf.created_by])).rows[0];
    if (!ok || target === env.business.id) return { outcome: 'blocked', detail: { reason: 'target_not_allowed' } };
    const c = env.contact;
    // Contact permissions are given to one business; the copy starts with none.
    const r = await env.t.query(`insert into crm_contacts(business_id, first_name, last_name, email, phone, title, source, source_detail, tags, created_by)
      values ($1,$2,$3,$4,$5,$6,'other',$7,$8,$9) returning id`, [target, c.first_name, c.last_name, c.email, c.phone, c.title, `Copied from ${env.business.display_name}`.slice(0, 200), c.tags, env.wf.created_by]);
    await emit(env.t, target, 'contact.created', { contactId: r.rows[0].id, payload: { source: 'other', via_depth: depth(env) } });
    return { detail: { copiedTo: target, contactId: r.rows[0].id } };
  },
  async delete_contact(_s, env) {
    const nc = needContact(env); if (nc) return nc;
    await env.t.query('update crm_contacts set archived_at = now() where id = $1 and business_id = $2 and archived_at is null', [env.contact.id, env.business.id]);
    await activity(env, 'workflow', `Archived by workflow ${env.wf.name}`);
    return { stop: 'completed', detail: { archived: true } };
  },
  async modify_engagement_score(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const amt = Math.trunc(Number(s.config.amount ?? 0));
    const old = Number(env.contact.engagement_score);
    const nv = Math.max(-100000, Math.min(100000, s.config.op === 'set' ? amt : s.config.op === 'subtract' ? old - amt : old + amt));
    await env.t.query('update crm_contacts set engagement_score = $3 where id = $1 and business_id = $2', [env.contact.id, env.business.id, nv]);
    await reloadContact(env);
    if (nv !== old) await emitFrom(env, 'contact.engagement_score', { old, new: nv });
    return { detail: { old, new: nv } };
  },
  async followers(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const users = await teamUsers(env, ([] as string[]).concat(s.config.userIds ?? []));
    if (s.config.op === 'remove') await env.t.query('delete from crm_contact_followers where contact_id = $1 and user_id = any($2::uuid[])', [env.contact.id, users]);
    else for (const u of users) await env.t.query('insert into crm_contact_followers(business_id, contact_id, user_id) values ($1,$2,$3) on conflict do nothing', [env.business.id, env.contact.id, u]);
    return { detail: { op: s.config.op === 'remove' ? 'remove' : 'add', users } };
  },

  // ---- communication
  async send_email(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const c = env.contact;
    if (!c.email) return { outcome: 'blocked', detail: { reason: 'no_email' } };
    if (c.do_not_contact || !c.email_ok) return { outcome: 'blocked', detail: { reason: 'no_email_permission' } };
    if (!env.settings.mailing_address) return { outcome: 'blocked', detail: { reason: 'sender_postal_address_missing' } };
    const sender = env.settings.sender_name || env.business.display_name;
    const token = unsubscribeToken(env.cfg, c.id);
    const out = await crmOutbox(env, 'email', c.email, 'crm_workflow_email', s.config.locale === 'es' ? 'es' : 'en',
      { subject: merge(env, s.config.subject, 200), body: merge(env, linkify(env, String(s.config.body ?? '')), 20000), sender, address: env.settings.mailing_address, unsubscribe: `${env.cfg.API_PUBLIC_URL}/v1/crm-public/unsubscribe/${token}` },
      `wf:${env.enr.id}:${s.id}:${env.enr.steps_run}`);
    if (out.reason === 'duplicate') return { outcome: 'skipped', detail: { reason: 'duplicate' } };
    if (!out.queued) return { outcome: 'blocked', detail: { reason: out.reason } };
    await activity(env, 'email', `Workflow email queued: ${merge(env, s.config.subject, 200)}`);
    return { detail: { queued: true, mode: env.cfg.COMMUNICATIONS_MODE } };
  },
  async review_request(s, env) {
    // RR-204: a one-time testimonial request link, emailed through the outbox like Send Email (same permission and sender checks).
    const nc = needContact(env); if (nc) return nc;
    const c = env.contact;
    if (!c.email) return { outcome: 'blocked', detail: { reason: 'no_email' } };
    if (c.do_not_contact || !c.email_ok) return { outcome: 'blocked', detail: { reason: 'no_email_permission' } };
    if (!env.settings.mailing_address) return { outcome: 'blocked', detail: { reason: 'sender_postal_address_missing' } };
    const sender = env.settings.sender_name || env.business.display_name;
    const req = await createTestimonialRequest(env.t, env.cfg.PUBLIC_WEB_URL, env.business.id, c.id, null, 'workflow');
    const intro = merge(env, s.config.body || `Would you share a few words about working with ${sender}? It takes a minute.`, 5000);
    const token = unsubscribeToken(env.cfg, c.id);
    const out = await crmOutbox(env, 'email', c.email, 'crm_workflow_email', s.config.locale === 'es' ? 'es' : 'en',
      { subject: merge(env, s.config.subject || `A quick favor from ${sender}`, 200), body: `${intro}\n\n${req.link}\n\nThe link works for 30 days.`, sender, address: env.settings.mailing_address,
        unsubscribe: `${env.cfg.API_PUBLIC_URL}/v1/crm-public/unsubscribe/${token}` }, `wf:${env.enr.id}:${s.id}:${env.enr.steps_run}`);
    if (out.reason === 'duplicate') return { outcome: 'skipped', detail: { reason: 'duplicate' } };
    if (!out.queued) return { outcome: 'blocked', detail: { reason: out.reason } };
    return { detail: { requestId: req.id, queued: true, mode: env.cfg.COMMUNICATIONS_MODE } };
  },
  async send_sms(s, env) {
    const nc = needContact(env); if (nc) return nc;
    const c = env.contact;
    if (!c.phone) return { outcome: 'blocked', detail: { reason: 'no_phone' } };
    if (c.do_not_contact || !c.sms_ok) return { outcome: 'blocked', detail: { reason: 'no_text_permission' } };
    const tz = c.time_zone || env.settings.time_zone;
    const start = Number(env.settings.sms_start_hour), end = Number(env.settings.sms_end_hour);
    const inWindow = (p: { h: number }) => p.h >= start && p.h < end;
    if (!inWindow(localParts(env.now, tz))) {
      const at = nextWindow(env.now, tz, inWindow);
      return at ? { next: s.id, wait: { until: at }, outcome: 'waiting', detail: { reason: 'outside_texting_hours', resumeAt: at.toISOString() } } : { outcome: 'blocked', detail: { reason: 'no_texting_window' } };
    }
    const out = await crmOutbox(env, 'sms', c.phone, 'crm_workflow_sms', s.config.locale === 'es' ? 'es' : 'en',
      { sender: (env.settings.sender_name || env.business.display_name).slice(0, 40), body: merge(env, linkify(env, String(s.config.body ?? '')), 1000) }, `wf:${env.enr.id}:${s.id}:${env.enr.steps_run}`);
    if (out.reason === 'duplicate') return { outcome: 'skipped', detail: { reason: 'duplicate' } };
    if (!out.queued) return { outcome: 'blocked', detail: { reason: out.reason } };
    await activity(env, 'sms', 'Workflow text queued');
    return { detail: { queued: true, mode: env.cfg.COMMUNICATIONS_MODE } };
  },
  async internal_notification(s, env) {
    let users: string[] = [];
    if (s.config.to === 'contact_owner') users = env.contact?.owner_user_id ? [env.contact.owner_user_id] : [];
    else if (s.config.to === 'owners') users = (await env.t.query(`select user_id from business_members where business_id = $1 and status = 'active' and role in ('owner','manager')`, [env.business.id])).rows.map(r => r.user_id);
    else users = await teamUsers(env, ([] as string[]).concat(s.config.userIds ?? []));
    if (!users.length) return { outcome: 'skipped', detail: { reason: 'no_recipient' } };
    for (const u of users) await notify(env.t, { userId: u, event: 'crm.workflow_notice', title: merge(env, s.config.title || env.wf.name, 120), body: merge(env, s.config.body, 1000),
      link: crmLink(env.contact), dedupeKey: `wf:${env.enr.id}:${s.id}:${env.enr.steps_run}:${u}` });
    return { detail: { users } };
  },
  async manual_action(s, env) {
    const r = await H.add_task!({ ...s, config: { title: s.config.title || 'Manual action', assignTo: s.config.assignTo ?? 'contact_owner', dueInHours: s.config.dueInHours } }, env);
    const taskId = r.detail?.taskId as string | null;
    if (!taskId) return { outcome: 'skipped', detail: { reason: 'task_not_created' } };
    return { outcome: 'waiting', wait: { event: { types: ['task.completed'], match: { taskId }, onEvent: s.next ?? null, timeoutAt: null } }, detail: { taskId } };
  },

  // ---- send data
  async webhook(s, env) {
    const d = (await env.t.query('select * from crm_webhook_destinations where id = $1 and business_id = $2', [s.config.destinationId, env.business.id])).rows[0];
    if (!d) return { outcome: 'blocked', detail: { reason: 'destination_not_found' } };
    const c = env.contact;
    const payload = { workflowId: env.wf.id, enrollmentId: env.enr.id, stepId: s.id, at: env.now.toISOString(), trigger: env.event.type ?? null,
      contact: c ? { id: c.id, firstName: c.first_name, lastName: c.last_name, email: c.email, phone: c.phone, tags: c.tags } : null,
      data: Object.fromEntries(Object.entries((s.config.fields ?? {}) as Record<string, unknown>).slice(0, 50).map(([k, v]) => [k.slice(0, 60), merge(env, v, 2000)])) };
    const body = JSON.stringify(payload);
    const ts = Math.floor(env.now.getTime() / 1000);
    const sig = createHmac('sha256', env.crypto.decrypt(d.signing_secret_enc, `whd:${d.id}`)).update(`${ts}.${body}`).digest('hex');
    const live = d.status === 'approved' && env.cfg.COMMUNICATIONS_MODE === 'production' && !(await control(env.t, 'communications.paused'));
    const hold = d.status !== 'approved' ? 'destination_not_approved' : live ? null : 'communications_not_enabled';
    await env.t.query(`insert into crm_webhook_deliveries(business_id, destination_id, enrollment_id, payload, signature, status, hold_reason, dedupe_key) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (dedupe_key) do nothing`,
      [env.business.id, d.id, env.enr.id, body, `t=${ts},v1=${sig}`, live ? 'queued' : 'held', hold, `wf:${env.enr.id}:${s.id}:${env.enr.steps_run}`]);
    return { detail: { status: live ? 'queued' : 'held', holdReason: hold } };
  },

  // ---- internal tools
  async if_else(s, env) {
    for (const b of s.branches ?? []) if (matches(env, b.when)) return { next: b.next, outcome: 'branch', detail: { branch: b.name } };
    return { next: s.else ?? null, outcome: 'branch', detail: { branch: 'else' } };
  },
  async wait(s, env) {
    const c = s.config;
    if (c.event) {
      const types = ([] as string[]).concat(c.event.types ?? []).filter(x => RUNNABLE_TRIGGERS.has(x));
      const timeoutAt = c.event.timeoutHours ? new Date(env.now.getTime() + Number(c.event.timeoutHours) * 3600e3) : null;
      return { outcome: 'waiting', wait: { event: { types, match: c.event.match, timeoutAt, timeoutNext: c.event.timeoutNext ?? s.next ?? null, onEvent: s.next ?? null } } };
    }
    let until: Date | null = null;
    if (c.until) { until = new Date(merge(env, c.until, 40)); if (isNaN(until.getTime())) return { outcome: 'blocked', detail: { reason: 'bad_date' } }; }
    else if (c.minutes || c.hours || c.days) until = new Date(env.now.getTime() + (Number(c.minutes ?? 0) * 60 + Number(c.hours ?? 0) * 3600 + Number(c.days ?? 0) * 86400) * 1000);
    if (c.window) {
      const tz = c.window.timeZone || env.contact?.time_zone || env.settings.time_zone;
      const days: number[] = c.window.days ?? [1, 2, 3, 4, 5, 6, 7];
      const from = until && until > env.now ? until : env.now;
      const at = nextWindow(from, tz, p => days.includes(p.wd) && p.h >= Number(c.window.startHour ?? 0) && p.h < Number(c.window.endHour ?? 24));
      if (!at) return { outcome: 'blocked', detail: { reason: 'no_window' } };
      until = at;
    }
    if (!until || until <= env.now) return { detail: { waited: false } };
    return { outcome: 'waiting', wait: { until }, detail: { until: until.toISOString() } };
  },
  async goal(s, env) {
    // Reached in order: the goal has not happened yet. Continue, wait for it, or end, as configured.
    const mode = s.config.ifNotMet ?? 'continue';
    if (mode === 'end') return { stop: 'completed', detail: { goal: 'not_met' } };
    if (mode === 'wait') return { outcome: 'waiting', wait: { event: { types: [s.config.event], match: undefined, onEvent: s.next ?? null, timeoutAt: null } } };
    return { detail: { goal: 'not_met_continue' } };
  },
  async split(s, env) {
    const b = stableBucket(`${env.enr.id}:${s.id}`);
    let acc = 0;
    for (const p of (s.config.paths ?? []) as { name: string; percent: number; next: string | null }[]) { acc += Number(p.percent); if (b < acc) return { next: p.next, outcome: 'branch', detail: { path: p.name } }; }
    return { next: s.next ?? null, outcome: 'branch' };
  },
  async update_custom_value(s, env) {
    const key = String(s.config.key ?? '');
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) return { outcome: 'blocked', detail: { reason: 'bad_key' } };
    const value = merge(env, s.config.value, 2000);
    await env.t.query(`insert into crm_custom_values(business_id, key, value) values ($1,$2,$3) on conflict (business_id, key) do update set value = excluded.value, updated_at = now()`, [env.business.id, key, value]);
    env.customValues[key] = value;
    return { detail: { key } };
  },
  async goto(s) { return { next: s.config.target, outcome: 'branch' }; },
  async remove_from_workflow(s, env) {
    if (s.config.scope === 'workflows') {
      const ids = ([] as string[]).concat(s.config.workflowIds ?? []).filter(x => x !== env.wf.id);
      if (env.contact && ids.length) {
        const r = await env.t.query(`update crm_workflow_enrollments set status = 'removed', finished_at = now(), finished_reason = 'removed_by_workflow', wake_at = null
          where business_id = $1 and contact_id = $2 and workflow_id = any($3::uuid[]) and status in ('active','waiting') returning id`, [env.business.id, env.contact.id, ids]);
        for (const x of r.rows) await log(env.t, x.id, env.business.id, null, 'remove_from_workflow', 'finished', { by: env.wf.id });
        return { detail: { removed: r.rowCount } };
      }
      return { outcome: 'skipped' };
    }
    return { stop: 'removed' };
  },
  async arrays(s, env) {
    const out = String(s.config.output ?? 'array_result');
    const input = s.config.input && String(s.config.input).startsWith('context.') ? resolve(env, s.config.input) : merge(env, s.config.input, 5000);
    const arr = Array.isArray(input) ? input.map(str) : str(input).split(s.config.separator ?? ',').map(x => x.trim()).filter(Boolean);
    let v: unknown;
    switch (s.config.op) {
      case 'split': v = arr; break;
      case 'count': v = arr.length; break;
      case 'first': v = arr[0] ?? ''; break;
      case 'last': v = arr[arr.length - 1] ?? ''; break;
      case 'join': v = arr.join(s.config.joiner ?? ', '); break;
      case 'contains': v = arr.map(x => x.toLowerCase()).includes(str(merge(env, s.config.value, 500)).toLowerCase()); break;
      default: return { outcome: 'blocked', detail: { reason: 'unknown_op' } };
    }
    env.context[out] = v;
    return { detail: { output: out } };
  },
  async drip(s, env) {
    const size = Math.max(1, Math.trunc(Number(s.config.batchSize))); const mins = Math.max(1, Math.trunc(Number(s.config.intervalMinutes)));
    const ws = new Date(Math.floor(env.now.getTime() / (mins * 60000)) * mins * 60000);
    const r = await env.t.query(`insert into crm_workflow_drip(workflow_id, step_id, window_start, passed) values ($1,$2,$3,1)
      on conflict (workflow_id, step_id, window_start) do update set passed = crm_workflow_drip.passed + 1 where crm_workflow_drip.passed < $4 returning passed`, [env.wf.id, s.id, ws, size]);
    if (r.rowCount) return { detail: { window: ws.toISOString(), position: r.rows[0].passed } };
    const nextWs = new Date(ws.getTime() + mins * 60000);
    return { next: s.id, outcome: 'waiting', wait: { until: nextWs }, detail: { reason: 'batch_full', resumeAt: nextWs.toISOString() } };
  },
  async text_formatter(s, env) {
    const out = String(s.config.output ?? 'formatted');
    const x = merge(env, s.config.input, 5000);
    let v: unknown;
    switch (s.config.op) {
      case 'upper': v = x.toUpperCase(); break;
      case 'lower': v = x.toLowerCase(); break;
      case 'title': v = x.toLowerCase().replace(/\b\p{L}/gu, m => m.toUpperCase()); break;
      case 'trim': v = x.trim(); break;
      case 'replace': v = x.split(str(s.config.find)).join(str(s.config.replaceWith)); break;
      case 'split_first': v = x.split(s.config.separator ?? ' ')[Number(s.config.index ?? 0)] ?? ''; break;
      case 'length': v = x.length; break;
      case 'word_count': v = x.trim() ? x.trim().split(/\s+/).length : 0; break;
      case 'extract_email': v = x.match(/[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/)?.[0] ?? ''; break;
      case 'url_encode': v = encodeURIComponent(x); break;
      case 'default': v = x.trim() ? x : str(s.config.fallback); break;
      case 'date_format': {
        const d = new Date(x); if (isNaN(d.getTime())) { v = ''; break; }
        v = new Intl.DateTimeFormat(s.config.locale === 'es' ? 'es-US' : 'en-US', { timeZone: s.config.timeZone || env.settings.time_zone, dateStyle: s.config.style ?? 'long' }).format(d); break;
      }
      default: return { outcome: 'blocked', detail: { reason: 'unknown_op' } };
    }
    env.context[out] = v;
    return { detail: { output: out } };
  },

  // ---- opportunities
  async upsert_opportunity(s, env) {
    const kind = s.config.pipelineKind ?? 'sales';
    const pipe = s.config.pipelineId
      ? (await env.t.query('select * from crm_pipelines where id = $1 and business_id = $2', [s.config.pipelineId, env.business.id])).rows[0]
      : (await env.t.query('select * from crm_pipelines where business_id = $1 and kind = $2 and archived_at is null order by created_at limit 1', [env.business.id, kind])).rows[0];
    if (!pipe) return { outcome: 'blocked', detail: { reason: 'pipeline_not_found' } };
    const stages = pipe.stages as { key: string; terminal?: 'won' | 'lost' }[];
    const stage = stages.find(x => x.key === s.config.stage) ?? stages[0]!;
    const status = stage.terminal ?? 'open';
    const lossReason = status === 'lost' ? (merge(env, s.config.lossReason, 300) || 'Set by workflow') : null;
    const existing = env.opportunity?.pipeline_id === pipe.id ? env.opportunity : env.contact
      ? (await env.t.query(`select * from crm_opportunities where business_id = $1 and pipeline_id = $2 and contact_id = $3 and status = 'open' order by created_at desc limit 1`, [env.business.id, pipe.id, env.contact.id])).rows[0] : null;
    const value = s.config.valueCents != null ? Math.max(0, Math.trunc(Number(s.config.valueCents))) : null;
    let opp;
    if (existing) {
      opp = (await env.t.query(`update crm_opportunities set stage_key = $3, status = $4, loss_reason = coalesce($5, loss_reason), value_cents = coalesce($6, value_cents),
        stage_changed_at = case when stage_key <> $3 then now() else stage_changed_at end, won_at = case when $4 = 'won' then now() end, lost_at = case when $4 = 'lost' then now() end
        where id = $1 and business_id = $2 returning *`, [existing.id, env.business.id, stage.key, status, lossReason, value])).rows[0];
      if (existing.stage_key !== stage.key) await emitFrom(env, 'opportunity.stage', { pipelineId: pipe.id, stage: stage.key, from: existing.stage_key }, opp.id);
      if (existing.status !== status) await emitFrom(env, 'opportunity.status', { status, from: existing.status }, opp.id);
    } else {
      const name = merge(env, s.config.name, 200).trim() || [env.contact?.first_name, env.contact?.last_name].filter(Boolean).join(' ') || 'Opportunity';
      opp = (await env.t.query(`insert into crm_opportunities(business_id, pipeline_id, stage_key, name, contact_id, value_cents, status, loss_reason, owner_user_id, created_by, source)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'workflow') returning *`, [env.business.id, pipe.id, stage.key, name, env.contact?.id ?? null, value, status, lossReason, env.contact?.owner_user_id ?? null, env.wf.created_by])).rows[0];
      await emitFrom(env, 'opportunity.created', { pipelineId: pipe.id, stage: stage.key }, opp.id);
    }
    env.opportunity = opp;
    await env.t.query('update crm_workflow_enrollments set opportunity_id = $2 where id = $1', [env.enr.id, opp.id]);
    return { detail: { opportunityId: opp.id, stage: stage.key, created: !existing } };
  },
  async remove_opportunity(_s, env) {
    const o = env.opportunity;
    if (!o) return { outcome: 'skipped', detail: { reason: 'no_opportunity' } };
    if (env.contact) await activity(env, 'workflow', `Opportunity removed by workflow ${env.wf.name}: ${JSON.stringify({ name: o.name, stage: o.stage_key, status: o.status, valueCents: o.value_cents, createdAt: o.created_at })}`);
    await env.t.query('delete from crm_opportunities where id = $1 and business_id = $2', [o.id, env.business.id]);
    env.opportunity = null;
    return { detail: { removed: o.id } };
  },
};

// ---------------------------------------------------------------- runtime
async function control(t: Tx, key: string) { return !!(await t.query('select app.control($1) as c', [key])).rows[0]?.c; }
async function log(t: Tx, enrollmentId: string, businessId: string, stepId: string | null, action: string, outcome: string, detail: Record<string, unknown> = {}) {
  await t.query('insert into crm_workflow_logs(enrollment_id, business_id, step_id, action, outcome, detail) values ($1,$2,$3,$4,$5,$6)', [enrollmentId, businessId, stepId, action, outcome, JSON.stringify(detail)]);
}
export function unsubscribeToken(cfg: Config, contactId: string) {
  return `${contactId}.${createHmac('sha256', cfg.FIELD_ENCRYPTION_KEY).update(`crm-unsub|${contactId}`).digest('base64url').slice(0, 32)}`;
}
export function contactLinkToken(cfg: Config, contactId: string) {
  return `${contactId}.${createHmac('sha256', cfg.FIELD_ENCRYPTION_KEY).update(`crm-link|${contactId}`).digest('base64url').slice(0, 22)}`;
}
export function checkContactLinkToken(cfg: Config, token: string) {
  const [id, mac] = token.split('.');
  if (!id || !mac || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const ok = contactLinkToken(cfg, id).split('.')[1];
  return ok === mac ? id : null;
}
/** Replaces {{link.CODE}} with the tracked link for this contact, so a click can fire Trigger Link Clicked. */
function linkify(env: Env, text: string) {
  return text.replace(/\{\{\s*link\.([A-Za-z0-9_-]{6,24})\s*\}\}/g, (_, code: string) =>
    `${env.cfg.API_PUBLIC_URL}/v1/l/${code}${env.contact ? `?c=${encodeURIComponent(contactLinkToken(env.cfg, env.contact.id))}` : ''}`);
}
export function checkUnsubscribeToken(cfg: Config, token: string) {
  const [id, mac] = token.split('.');
  if (!id || !mac || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const ok = unsubscribeToken(cfg, id).split('.')[1];
  return ok && ok.length === mac.length && createHash('sha256').update(ok).digest('hex') === createHash('sha256').update(mac).digest('hex') ? id : null;
}

async function loadEnv(t: Tx, cfg: Config, enr: any, now: Date, event: Record<string, unknown>): Promise<Env | null> {
  const wf = (await t.query('select * from crm_workflows where id = $1', [enr.workflow_id])).rows[0];
  const v = (await t.query('select definition from crm_workflow_versions where workflow_id = $1 and version = $2', [enr.workflow_id, enr.version])).rows[0];
  if (!wf || !v) return null;
  const business = (await t.query('select id, display_name, association_id, status from businesses where id = $1', [enr.business_id])).rows[0];
  const settings = (await t.query('select * from crm_settings where business_id = $1', [enr.business_id])).rows[0] ?? { time_zone: 'America/Chicago', sms_start_hour: 8, sms_end_hour: 21, sender_name: null, mailing_address: null };
  const cv = Object.fromEntries((await t.query('select key, value from crm_custom_values where business_id = $1', [enr.business_id])).rows.map(r => [r.key, r.value]));
  const env: Env = { t, cfg, crypto: new FieldCrypto(cfg.FIELD_ENCRYPTION_KEY), now, enr, wf, def: definitionSchema.parse(v.definition), business, settings,
    contact: null, opportunity: null, event, context: enr.context ?? {}, customValues: cv };
  await reloadContact(env);
  if (enr.opportunity_id) env.opportunity = (await t.query('select * from crm_opportunities where id = $1 and business_id = $2', [enr.opportunity_id, enr.business_id])).rows[0] ?? null;
  return env;
}

async function finish(t: Tx, enr: any, status: 'completed' | 'removed' | 'failed', reason: string) {
  await t.query(`update crm_workflow_enrollments set status = $2, finished_at = now(), finished_reason = $3, wake_at = null, wait_for = null, current_step = null where id = $1`, [enr.id, status, reason]);
  await log(t, enr.id, enr.business_id, null, 'finish', 'finished', { status, reason });
}

/** Runs one enrollment from its current step until it waits, finishes or hits the per-run limit. */
export async function runEnrollment(t: Tx, cfg: Config, enrollmentId: string, now = new Date(), event: Record<string, unknown> = {}) {
  const enr = (await t.query(`select * from crm_workflow_enrollments where id = $1 and status = 'active' for update skip locked`, [enrollmentId])).rows[0];
  if (!enr) return;
  if (await control(t, 'workflows.paused')) return;
  const env = await loadEnv(t, cfg, enr, now, { ...(enr.context?.trigger ?? {}), ...event });
  if (!env) return finish(t, enr, 'failed', 'workflow_missing');
  if (env.wf.status !== 'published') { await t.query(`update crm_workflow_enrollments set status = 'waiting', wake_at = null where id = $1`, [enr.id]); return; }
  if (env.business.status !== 'active') return finish(t, enr, 'removed', 'business_inactive');
  const steps = new Map(env.def.steps.map(s => [s.id, s]));
  let cur: string | null = enr.current_step;
  for (let i = 0; i < MAX_STEPS_PER_RUN; i++) {
    if (!cur) return finish(t, enr, 'completed', 'end_of_workflow');
    const s = steps.get(cur);
    if (!s) return finish(t, enr, 'failed', `missing_step:${cur}`);
    if (enr.steps_run >= MAX_STEPS_TOTAL) return finish(t, enr, 'failed', 'step_limit');
    const h = H[s.type];
    if (!h) { await log(t, enr.id, enr.business_id, s.id, s.type, 'failed', { reason: 'action_not_available' }); return finish(t, enr, 'failed', 'action_not_available'); }
    let r: Result;
    await t.query('savepoint step');
    try { r = await h(s, env); await t.query('release savepoint step'); }
    catch (e) {
      await t.query('rollback to savepoint step');
      await log(t, enr.id, enr.business_id, s.id, s.type, 'failed', { error: (e as Error).message.slice(0, 300) });
      return finish(t, enr, 'failed', 'step_error');
    }
    enr.steps_run += 1;
    await log(t, enr.id, enr.business_id, s.id, s.type, r.outcome ?? 'ok', r.detail ?? {});
    if (r.stop) return finish(t, { ...enr }, r.stop, r.stop === 'removed' ? 'removed_by_step' : 'ended_by_step').then(() =>
      t.query('update crm_workflow_enrollments set steps_run = $2, context = $3 where id = $1', [enr.id, enr.steps_run, JSON.stringify(env.context)]));
    const next = r.next !== undefined ? r.next : s.next ?? null;
    if (r.wait) {
      const w = r.wait;
      if (w.event) {
        await t.query(`update crm_workflow_enrollments set status = 'waiting', current_step = $2, wake_at = $3, wait_for = $4, steps_run = $5, context = $6 where id = $1`,
          [enr.id, s.id, w.event.timeoutAt ?? null, JSON.stringify({ types: w.event.types, match: w.event.match ?? null, onEvent: w.event.onEvent ?? null, timeoutNext: w.event.timeoutNext ?? null }), enr.steps_run, JSON.stringify(env.context)]);
      } else {
        await t.query(`update crm_workflow_enrollments set status = 'waiting', current_step = $2, wake_at = $3, wait_for = $4, steps_run = $5, context = $6 where id = $1`,
          [enr.id, s.id, w.until, JSON.stringify({ resume: next }), enr.steps_run, JSON.stringify(env.context)]);
      }
      return;
    }
    cur = next;
    await t.query('update crm_workflow_enrollments set current_step = $2, steps_run = $3, context = $4 where id = $1', [enr.id, cur, enr.steps_run, JSON.stringify(env.context)]);
  }
  // Per-run limit reached: continue on the next tick.
}

function eventView(ev: any) { return { ...ev.payload, type: ev.type, contactId: ev.contact_id, opportunityId: ev.opportunity_id, occurredAt: ev.occurred_at }; }
const subset = (match: Record<string, unknown> | null | undefined, payload: Record<string, unknown>) => !match || Object.entries(match).every(([k, v]) => String(payload[k]) === String(v));

/** Checks the trigger's own settings against the event (beyond filters). */
function triggerFits(tr: z.infer<typeof triggerSchema>, ev: any, wfId: string) {
  const p = ev.payload ?? {};
  if (p.workflowId && p.workflowId !== wfId) return false;
  const c = tr.config ?? {};
  if (tr.type === 'contact.engagement_score' && c.threshold != null) {
    const th = Number(c.threshold);
    return c.direction === 'below' ? p.old >= th && p.new < th : p.old < th && p.new >= th;
  }
  if (tr.type === 'form.submitted' && c.formId && p.formId !== c.formId) return false;
  if (tr.type === 'survey.submitted' && c.formId && p.formId !== c.formId) return false;
  if (tr.type === 'inbound_webhook' && p.workflowId !== wfId) return false;
  return true;
}

/** Consumes pending events: resumes waiting enrollments, reaches goals, applies stop-on-reply and starts new enrollments. */
export async function processEvents(db: Db, cfg: Config, now = new Date(), limit = 200) {
  let handled = 0;
  const started: string[] = [];
  await db.system(async t => {
    if (await control(t, 'workflows.paused')) return;
    const evs = (await t.query(`select * from crm_workflow_events where processed_at is null order by id limit $1 for update skip locked`, [limit])).rows;
    for (const ev of evs) {
      handled++;
      const view = eventView(ev);
      const live = ev.contact_id ? (await t.query(`select e.*, v.definition, w.stop_on_reply from crm_workflow_enrollments e join crm_workflows w on w.id = e.workflow_id
        join crm_workflow_versions v on v.workflow_id = e.workflow_id and v.version = e.version
        where e.business_id = $1 and e.contact_id = $2 and e.status in ('active','waiting')`, [ev.business_id, ev.contact_id])).rows : [];
      for (const e of live) {
        if (ev.type === 'contact.replied' && e.stop_on_reply) { await finish(t, e, 'removed', 'contact_replied'); continue; }
        const def = definitionSchema.parse(e.definition);
        // Goals: jump to the goal step when its event happens.
        const goal = def.steps.find(s => s.type === 'goal' && s.config.event === ev.type && s.id !== e.current_step
          && matches({ contact: null, opportunity: null, event: view, context: e.context ?? {}, customValues: {}, business: null }, s.config.filters));
        if (goal) {
          await t.query(`update crm_workflow_enrollments set status = 'active', current_step = $2, wake_at = null, wait_for = null where id = $1`, [e.id, goal.next ?? null]);
          await log(t, e.id, e.business_id, goal.id, 'goal', 'branch', { reached: ev.type });
          started.push(e.id); continue;
        }
        const w = e.wait_for;
        if (e.status === 'waiting' && w?.types?.includes(ev.type) && subset(w.match, ev.payload ?? {})) {
          await t.query(`update crm_workflow_enrollments set status = 'active', current_step = $2, wake_at = null, wait_for = null where id = $1`, [e.id, w.onEvent ?? null]);
          await log(t, e.id, e.business_id, e.current_step, 'wait', 'ok', { resumedBy: ev.type });
          started.push(e.id);
        }
      }
      // New enrollments.
      const wfs = (await t.query(`select w.*, v.definition from crm_workflows w join crm_workflow_versions v on v.workflow_id = w.id and v.version = w.published_version
        where w.business_id = $1 and w.status = 'published'`, [ev.business_id])).rows;
      if (Number(ev.payload?.via_depth ?? 0) > MAX_EMIT_DEPTH) { await t.query('update crm_workflow_events set processed_at = now() where id = $1', [ev.id]); continue; }
      const contact = ev.contact_id ? (await t.query('select * from crm_contacts where id = $1 and business_id = $2', [ev.contact_id, ev.business_id])).rows[0] : null;
      if (ev.contact_id && (!contact || contact.archived_at || contact.merged_into)) { await t.query('update crm_workflow_events set processed_at = now() where id = $1', [ev.id]); continue; }
      const opportunity = ev.opportunity_id ? (await t.query('select * from crm_opportunities where id = $1', [ev.opportunity_id])).rows[0] ?? null : null;
      for (const wf of wfs) {
        if (ev.payload?.via_workflow === wf.id) continue;
        const def = definitionSchema.parse(wf.definition);
        const tr = def.triggers.find(x => (x.type === ev.type || (x.type === 'note.added' && ev.type === 'note.changed' && x.config?.includeChanged !== false) || (x.type === 'task.added' && ev.type === 'task.completed' && x.config?.includeCompleted))
          && triggerFits(x, ev, wf.id) && matches({ contact, opportunity, event: view, context: {}, customValues: {}, business: null }, x.filters));
        if (!tr) continue;
        if (ev.contact_id && !wf.allow_reentry) {
          const before = (await t.query('select 1 from crm_workflow_enrollments where workflow_id = $1 and contact_id = $2 limit 1', [wf.id, ev.contact_id])).rows[0];
          if (before) continue;
        }
        const r = await t.query(`insert into crm_workflow_enrollments(workflow_id, business_id, version, contact_id, opportunity_id, current_step, trigger_event_id, context)
          values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (workflow_id, contact_id) where status in ('active','waiting') do nothing returning id`,
          [wf.id, ev.business_id, wf.published_version, ev.contact_id, ev.opportunity_id, def.start, ev.id, JSON.stringify({ trigger: view })]);
        if (r.rows[0]) { await log(t, r.rows[0].id, ev.business_id, null, 'enroll', 'enrolled', { trigger: ev.type, eventId: ev.id }); started.push(r.rows[0].id); }
      }
      await t.query('update crm_workflow_events set processed_at = now() where id = $1', [ev.id]);
    }
  });
  for (const id of started) await db.system(t => runEnrollment(t, cfg, id, now));
  return { handled, started: started.length };
}

/** Wakes enrollments whose wait has ended, then runs active ones. */
export async function runDue(db: Db, cfg: Config, now = new Date(), limit = 200) {
  const ids = await db.system(async t => {
    if (await control(t, 'workflows.paused')) return [] as string[];
    const due = (await t.query(`select * from crm_workflow_enrollments where status = 'waiting' and wake_at is not null and wake_at <= $1 order by wake_at limit $2 for update skip locked`, [now, limit])).rows;
    for (const e of due) {
      const w = e.wait_for ?? {};
      const next = 'resume' in w ? w.resume : w.timeoutNext ?? null;
      await t.query(`update crm_workflow_enrollments set status = 'active', current_step = $2, wake_at = null, wait_for = null where id = $1`, [e.id, next]);
      await log(t, e.id, e.business_id, e.current_step, 'wait', 'ok', { resumed: 'resume' in w ? 'time' : 'timeout' });
    }
    const active = (await t.query(`select id from crm_workflow_enrollments where status = 'active' order by updated_at limit $1`, [limit])).rows.map(r => r.id as string);
    return active;
  });
  for (const id of ids) await db.system(t => runEnrollment(t, cfg, id, now));
  return { ran: ids.length };
}

/** Daily and periodic scans for time-based triggers. Each event carries the workflow it is for, and its dedupe key stops repeats. */
export async function scanTimeTriggers(db: Db, now = new Date()) {
  return db.system(async t => {
    if (await control(t, 'workflows.paused')) return 0;
    let n = 0;
    const wfs = (await t.query(`select w.id, w.business_id, v.definition, coalesce(s.time_zone, 'America/Chicago') tz from crm_workflows w
      join crm_workflow_versions v on v.workflow_id = w.id and v.version = w.published_version left join crm_settings s on s.business_id = w.business_id where w.status = 'published'`)).rows;
    for (const wf of wfs) {
      const def = definitionSchema.parse(wf.definition);
      for (const tr of def.triggers) {
        const c = tr.config ?? {};
        if (tr.type === 'contact.birthday' || tr.type === 'contact.custom_date') {
          const offset = Math.trunc(Number(c.daysOffset ?? 0));
          // Today in the business time zone, shifted: a reminder 3 days before matches dates 3 days from today.
          const target = localDateIn(new Date(now.getTime() - offset * 86400e3), wf.tz);
          const md = target.slice(5);
          const rows = tr.type === 'contact.birthday'
            ? (await t.query(`select id from crm_contacts where business_id = $1 and archived_at is null and merged_into is null and to_char(birth_date, 'MM-DD') = $2`, [wf.business_id, md])).rows
            : /^[a-zA-Z0-9_]{1,40}$/.test(String(c.field ?? '')) ? (await t.query(`select id from crm_contacts where business_id = $1 and archived_at is null and merged_into is null
                and (custom->>$2) ~ '^\\d{4}-\\d{2}-\\d{2}$' and (case when $4 then substr(custom->>$2, 6) = $5 else custom->>$2 = $3 end)`, [wf.business_id, c.field, target, !!c.everyYear, md])).rows : [];
          for (const r of rows) { await emit(t, wf.business_id, tr.type, { contactId: r.id, payload: { workflowId: wf.id, date: target, daysOffset: offset, field: c.field ?? null }, dedupeKey: `${tr.type}:${wf.id}:${r.id}:${localDateIn(now, wf.tz)}` }); n++; }
        }
        if (tr.type === 'opportunity.stale') {
          const days = Math.max(1, Math.trunc(Number(c.days ?? 14)));
          const rows = (await t.query(`select id, contact_id, stage_changed_at from crm_opportunities where business_id = $1 and status = 'open' and stage_changed_at <= $2::timestamptz - make_interval(days => $3)`, [wf.business_id, now, days])).rows;
          for (const r of rows) { await emit(t, wf.business_id, 'opportunity.stale', { contactId: r.contact_id, opportunityId: r.id, payload: { workflowId: wf.id, days }, dedupeKey: `stale:${wf.id}:${r.id}:${new Date(r.stage_changed_at).toISOString()}` }); n++; }
        }
        if (tr.type === 'task.reminder') {
          const hours = Math.max(0, Number(c.hoursBefore ?? 24));
          const rows = (await t.query(`select id, contact_id, due_at from crm_tasks where business_id = $1 and status = 'open' and due_at is not null and due_at <= $2::timestamptz + make_interval(hours => $3) and due_at > $2::timestamptz - interval '1 day'`, [wf.business_id, now, hours])).rows;
          for (const r of rows) { await emit(t, wf.business_id, 'task.reminder', { contactId: r.contact_id, payload: { workflowId: wf.id, taskId: r.id, dueAt: r.due_at }, dedupeKey: `taskrem:${wf.id}:${r.id}:${new Date(r.due_at).toISOString()}` }); n++; }
        }
      }
    }
    return n;
  });
}

/** Sends queued outbound webhooks. Only queued rows exist when a destination is approved and communications are in production mode. */
export async function deliverWebhooks(db: Db, cfg: Config, limit = 50) {
  if (cfg.COMMUNICATIONS_MODE !== 'production') return 0;
  const rows = await db.system(t => t.query(`select d.id, d.payload, d.signature, x.url from crm_webhook_deliveries d join crm_webhook_destinations x on x.id = d.destination_id
    where d.status = 'queued' and x.status = 'approved' and d.attempts < 6 order by d.created_at limit $1`, [limit]).then(r => r.rows));
  for (const r of rows) {
    let ok = false; let err: string | null = null;
    try {
      const res = await fetch(r.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-thenet-signature': r.signature }, body: JSON.stringify(r.payload), redirect: 'error', signal: AbortSignal.timeout(10000) });
      ok = res.ok; if (!ok) err = `http_${res.status}`;
    } catch (e) { err = (e as Error).message.slice(0, 200); }
    await db.system(t => t.query(`update crm_webhook_deliveries set attempts = attempts + 1, status = case when $2 then 'sent' when attempts + 1 >= 6 then 'failed' else 'queued' end,
      sent_at = case when $2 then now() end, last_error = $3 where id = $1`, [r.id, ok, err]));
  }
  return rows.length;
}

/** One worker tick: time scans, events, then due waits. */
export async function tick(db: Db, cfg: Config, now = new Date()) {
  const scanned = await scanTimeTriggers(db, now);
  const ev = await processEvents(db, cfg, now);
  const due = await runDue(db, cfg, now);
  const sent = await deliverWebhooks(db, cfg);
  return { scanned, ...ev, ...due, webhooksSent: sent };
}
