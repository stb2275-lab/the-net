import type { Tx } from '../db.js';
import { notify } from './notify.js';

// RR-152 (S25-0635): grant deadline notices (event grant.deadline, delivered per each member's notification settings). For each grant project
// not yet submitted and with no decision whose close date is still ahead, the business owner, managers and the project owner each get one
// in-app notice once the close date (Central) is within their own rule's days (default 7). A changed close date gets a fresh notice.
// Run by the worker as the system.
const when = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d) + ' Central';
export async function grantDeadlineNotices(t: Tx) {
  const rows = (await t.query(`select distinct p.id, p.name, p.funder, p.close_at, u.user_id
      from grant_projects p
      join lateral (select m.user_id from business_members m where m.business_id = p.business_id and m.status = 'active' and m.role in ('owner','manager')
        union select m.user_id from business_members m where m.business_id = p.business_id and m.status = 'active' and m.user_id = p.owner_user_id) u on true
      left join grant_deadline_alerts r on r.user_id = u.user_id
      where p.submitted_at is null and p.decision is null and p.close_at > now() and coalesce(r.enabled, true)
        and (p.close_at at time zone 'America/Chicago')::date - (now() at time zone 'America/Chicago')::date <= coalesce(r.days_before, 7)`)).rows;
  let sent = 0;
  for (const r of rows) {
    const due = new Date(r.close_at);
    if (await notify(t, { userId: r.user_id, event: 'grant.deadline', title: `Grant deadline for ${r.name} on ${when(due)}`, body: r.funder ?? undefined,
      link: `/portal/grants?id=${r.id}`, dedupeKey: `grantdl:${r.id}:${due.toISOString()}:${r.user_id}` })) sent++;
  }
  return sent;
}
