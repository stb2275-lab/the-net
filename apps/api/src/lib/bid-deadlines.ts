import type { Tx } from '../db.js';
import { notify } from './notify.js';

// RR-133 (S25-0634): bid deadline notices (event bid.deadline, delivered per each member's notification settings). For each government bid a business is Watching or Preparing with a due date still ahead,
// the owner, managers and sales reps each get one in-app notice once the due date (Central) is within their own rule's days. A changed
// due date gets a fresh notice. Run by the worker as the system.
const when = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d) + ' Central';
export async function bidDeadlineNotices(t: Tx) {
  const rows = (await t.query(`select g.id, g.title, g.agency, g.due_at, m.user_id
      from gov_bids g join business_members m on m.business_id = g.business_id and m.status = 'active' and m.role in ('owner','manager','sales_rep')
      left join bid_deadline_alerts r on r.user_id = m.user_id
      where g.status in ('watching','preparing') and g.due_at > now() and coalesce(r.enabled, true)
        and (g.due_at at time zone 'America/Chicago')::date - (now() at time zone 'America/Chicago')::date <= coalesce(r.days_before, 3)`)).rows;
  let sent = 0;
  for (const r of rows) {
    const due = new Date(r.due_at);
    if (await notify(t, { userId: r.user_id, event: 'bid.deadline', title: `Bid deadline for ${r.title} on ${when(due)}`, body: r.agency ?? undefined,
      link: '/portal/bids', dedupeKey: `biddl:${r.id}:${due.toISOString()}:${r.user_id}` })) sent++;
  }
  return sent;
}
