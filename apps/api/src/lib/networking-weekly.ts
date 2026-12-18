import type { Tx } from '../db.js';
import { notify } from './notify.js';

// RR-151 (C21-0128): on Monday from 8 AM Central, the owner and managers of each listed member business get one in-app notice
// (event networking.weekly, delivered per each member's notification settings) that the week's networking recommendations are ready.
// Run hourly by the worker as the system; the dedupe key holds it to one notice per person, business and week.
export async function networkingWeeklyNotices(t: Tx) {
  const now = (await t.query(`select extract(isodow from now() at time zone 'America/Chicago')::int dow, extract(hour from now() at time zone 'America/Chicago')::int hr,
      date_trunc('week', (now() at time zone 'America/Chicago')::date)::date::text wk`)).rows[0];
  if (now.dow !== 1 || now.hr < 8) return 0;
  const rows = (await t.query(`select m.user_id, b.id, b.display_name from businesses b
      join business_members m on m.business_id = b.id and m.status = 'active' and m.role in ('owner','manager')
      where app.biz_listed(b.id)`)).rows;
  let sent = 0;
  for (const r of rows) {
    if (await notify(t, { userId: r.user_id, event: 'networking.weekly', title: `Your networking recommendations for the week of ${now.wk} are ready`,
      body: r.display_name, link: `/portal/networking?tab=weekly&biz=${r.id}`, dedupeKey: `netwk:${now.wk}:${r.id}:${r.user_id}` })) sent++;
  }
  return sent;
}
