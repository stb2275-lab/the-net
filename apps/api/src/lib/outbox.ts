import type { Tx } from '../db.js';
import { renderTemplate, type TemplateKey } from './templates.js';

export interface OutboundInput {
  userId: string | null; channel: 'email' | 'sms' | 'push'; to: string; template: TemplateKey; locale: 'en' | 'es';
  vars: Record<string, string>; dedupeKey: string; marketing?: boolean; consentRecordId?: number | null;
}

/** Queues a message. Duplicate dedupe keys are ignored, which prevents repeat sends when a request or job is retried. */
export async function enqueue(t: Tx, m: OutboundInput) {
  const suppressed = m.channel !== 'push' && (await t.query('select app.is_suppressed($1,$2) as s', [m.to, m.channel])).rows[0]?.s;
  const r = renderTemplate(m.template, m.locale, m.vars);
  const status = suppressed ? 'suppressed' : 'queued';
  await t.query(
    `insert into outbound_messages(user_id, channel, to_address, template_key, locale, subject, body_text, is_marketing, consent_record_id, dedupe_key, status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (dedupe_key) do nothing`,
    [m.userId, m.channel, m.to.toLowerCase(), m.template, m.locale, r.subject, r.text, !!m.marketing, m.consentRecordId ?? null, m.dedupeKey, status]);
}
