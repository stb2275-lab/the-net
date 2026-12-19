import type { Tx } from '../db.js';
import { hashToken, newToken } from '../security/tokens.js';

// RR-204: one-time testimonial request links. The token is shown once; only its hash is kept. Links last 30 days.
export const REQUEST_DAYS = 30;
const TZ = 'America/Chicago';
export const longDate = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric' }).format(d);

export async function createTestimonialRequest(t: Tx, webUrl: string, businessId: string, contactId: string, by: string | null, via: 'person' | 'workflow') {
  const token = newToken(24);
  const expires = new Date(Date.now() + REQUEST_DAYS * 864e5);
  const r = (await t.query(`insert into testimonial_requests(business_id, contact_id, token_hash, created_by, via, expires_at) values ($1,$2,$3,$4,$5,$6) returning id`,
    [businessId, contactId, hashToken(token), by, via, expires])).rows[0];
  const c = (await t.query('select owner_user_id from crm_contacts where id = $1', [contactId])).rows[0];
  await t.query(`insert into crm_activities(business_id, contact_id, kind, body, actor_user_id, owner_user_id) values ($1,$2,'note',$3,$4,$5)`,
    [businessId, contactId, `Asked for a testimonial${via === 'workflow' ? ' by a workflow' : ''}. The link works until ${longDate(expires)}.`, by, c?.owner_user_id ?? null]);
  return { id: r.id as string, link: `${webUrl.replace(/\/$/, '')}/testimonial/${token}`, expiresAt: expires.toISOString() };
}
