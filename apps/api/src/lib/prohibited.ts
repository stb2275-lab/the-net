import type { Tx } from '../db.js';
import { bad } from './errors.js';

/** Checks text against the administrator-maintained prohibited terms. Returns 'block' or 'review' with the matched terms, or null. */
export async function prohibitedCheck(t: Tx, text: string) {
  const terms = (await t.query('select term, action from prohibited_terms')).rows as { term: string; action: string }[];
  const hay = text.toLowerCase();
  const hits = terms.filter(x => new RegExp(`(^|[^a-z0-9])${x.term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(hay));
  if (hits.some(h => h.action === 'block')) return { action: 'block' as const, terms: hits.map(h => h.term) };
  if (hits.length) return { action: 'review' as const, terms: hits.map(h => h.term) };
  return null;
}

/**
 * RR-54 (Apple guideline 1.2, "a method for filtering objectionable material from being posted"): posts and comments go through the same terms.
 * A block term refuses the text. A review term returns the terms so the caller holds the item (status removed) and opens a moderation report;
 * a moderator's restore publishes it.
 */
export async function screenText(t: Tx, text: string) {
  const hit = await prohibitedCheck(t, text);
  if (hit?.action === 'block') throw bad('prohibited_content', 'This text contains words that are not allowed on THE NET. Edit it and try again.');
  return hit?.action === 'review' ? hit.terms : null;
}

/** Opens the moderation report for a held post or comment, filed under the author's own account so the item shows in the moderator queue. */
export async function holdForReview(t: Tx, author: string, targetType: 'post' | 'comment', targetId: string, terms: string[]) {
  await t.query(`insert into moderation_reports(reporter_id, target_type, target_id, reason, detail) values ($1,$2,$3,'other',$4)
    on conflict (reporter_id, target_type, target_id) do update set status = 'open', detail = excluded.detail, resolution = null, resolved_at = null`,
    [author, targetType, targetId, 'Held automatically for review. Matched terms: ' + terms.join(', ')]);
}
