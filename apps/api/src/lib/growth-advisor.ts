import type { Tx } from '../db.js';

// EI-16 Growth Advisor. Every finding is computed from the business's own records in THE NET, with the evidence it rests on.
// No figure is estimated and nothing is sent to an outside AI service; when a record type does not exist the finding says so.
export type Finding = { key: string; label: string; finding: string; evidence: string; action: string | null; link: string | null; missed: boolean };

const one = async (t: Tx, q: string, p: unknown[]) => (await t.query(q, p)).rows[0] ?? {};
const pl = (n: number, w: string, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;
const usd = (c: number) => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const ago = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
const DONE = ['contract_executed', 'payment_received', 'completed'];

export async function adviseBusiness(t: Tx, biz: string, userId: string) {
  const d30 = ago(30), d90 = ago(90), d180 = ago(180);
  const F: Finding[] = [];
  const add = (f: Omit<Finding, 'missed'> & { missed?: boolean }) => F.push({ missed: !!f.missed, ...f });

  const ref = await one(t, `select count(*)::int n, count(*) filter (where stage = any($2))::int won, count(*) filter (where stage not in ('declined','lost','withdrawn') and not (stage = any($2)))::int open
    from referrals where receiving_business_id = $1 and created_at >= $3`, [biz, DONE, d180]);
  add({ key: 'referral_conversion', label: 'Referral conversion rate', finding: ref.n ? `${ref.won} of ${ref.n} referrals you received in the last 180 days reached a contract, payment or completion (${Math.round((ref.won / ref.n) * 100)}%)` : 'No referrals received in the last 180 days',
    evidence: 'Referrals sent to your business and the stage each one reached in the Referral tracker', action: ref.open ? `Move your ${pl(ref.open, 'open referral')} to the next stage` : null, link: ref.open ? '/portal/referrals' : null, missed: ref.open > 0 });

  const inq = await one(t, `select count(*) filter (where status = 'new' and created_at < $2)::int waiting, count(*) filter (where created_at >= $3)::int recent from listing_inquiries where business_id = $1`, [biz, ago(2), d30]);
  add({ key: 'unanswered_inquiries', label: 'Unanswered customer inquiries', finding: inq.waiting ? `${pl(inq.waiting, 'inquiry', 'inquiries')} waiting more than two days for your reply` : 'None waiting',
    evidence: 'Inquiries and booking requests on your listings that are still marked new', action: inq.waiting ? 'Reply to the oldest inquiry first' : null, link: inq.waiting ? '/portal/inquiries' : null, missed: inq.waiting > 0 });

  const tasks = await one(t, `select count(*)::int n, min(due_at) oldest from crm_tasks where business_id = $1 and status = 'open' and due_at < now()`, [biz]);
  add({ key: 'crm_followups', label: 'Outstanding CRM follow-ups', finding: tasks.n ? `${pl(tasks.n, 'CRM task')} past due, the oldest due ${new Date(tasks.oldest).toISOString().slice(0, 10)}` : 'No CRM tasks past due',
    evidence: 'Open tasks in your CRM with a due date before now', action: tasks.n ? 'Clear the oldest overdue task' : null, link: tasks.n ? '/portal/crm' : null, missed: tasks.n > 0 });

  const cold = await one(t, `select count(*)::int n from crm_contacts where business_id = $1 and archived_at is null and merged_into is null and updated_at < $2`, [biz, d90]);
  const quiet = (await t.query(`select b.display_name, max(r.earned_on) last from revenue_reports r join businesses b on b.id = r.from_business_id where r.business_id = $1 group by b.display_name having max(r.earned_on) < $2::date order by 2 limit 3`, [biz, d180])).rows;
  add({ key: 'inactive_relationships', label: 'Inactive business relationships', finding: cold.n || quiet.length ? `${pl(cold.n, 'CRM contact')} untouched for 90 days; ${pl(quiet.length, 'member business', 'member businesses')} you last reported revenue from more than 180 days ago` : 'None',
    evidence: 'CRM contact last updated dates and your Member-to-Member Revenue reports', action: quiet.length ? `Check in with ${quiet.map(q => q.display_name).join(', ')}` : cold.n ? 'Review contacts you have not touched in 90 days' : null, link: quiet.length || cold.n ? '/portal/crm' : null, missed: quiet.length > 0 });

  const soc = await one(t, `select count(*)::int posts, coalesce(sum(s.reactions),0)::int reactions, coalesce(sum(s.comments),0)::int comments from posts p left join post_stats s on s.post_id = p.id
    where p.business_id = $1 and p.status = 'published' and p.published_at >= $2`, [biz, d30]);
  add({ key: 'social_engagement', label: 'Social media engagement', finding: `${pl(soc.posts, 'post')} on THE NET feed in 30 days, ${pl(soc.reactions, 'reaction')}, ${pl(soc.comments, 'comment')}`,
    evidence: 'Your posts on THE NET feed and their recorded reactions and comments. Outside social platforms are not connected, so their figures are not included', action: soc.posts ? null : 'Post one update about your business this week', link: soc.posts ? null : '/portal/feed', missed: soc.posts === 0 });

  const lst = await one(t, `select count(*) filter (where kind not in ('service','consultation'))::int products, count(*) filter (where kind in ('service','consultation'))::int services from listings where business_id = $1 and status = 'published'`, [biz]);
  const li = await one(t, `select count(*) filter (where l.kind not in ('service','consultation'))::int products, count(*) filter (where l.kind in ('service','consultation'))::int services from listing_inquiries q join listings l on l.id = q.listing_id where q.business_id = $1 and q.created_at >= $2`, [biz, d90]);
  add({ key: 'product_listings', label: 'Product listing performance', finding: `${pl(lst.products, 'active product listing')}, ${pl(li.products, 'product inquiry', 'product inquiries')} in 90 days`,
    evidence: 'Your active listings and the inquiries recorded on them. Listing views are not recorded', action: lst.products ? null : 'List a product on the Business Exchange', link: lst.products ? null : '/portal/storefront', missed: false });
  add({ key: 'service_inquiries', label: 'Service inquiries', finding: `${pl(lst.services, 'active service listing')}, ${pl(li.services, 'service inquiry', 'service inquiries')} in 90 days`,
    evidence: 'Inquiries and booking requests on your service listings', action: lst.services ? null : 'List the services you want members to book', link: lst.services ? null : '/portal/storefront', missed: false });

  const ev = await one(t, `select count(*)::int n from event_registrations r join events e on e.id = r.event_id where r.user_id = $1 and r.status = 'confirmed' and e.starts_at >= $2`, [userId, d90]);
  const up = await one(t, `select count(*)::int n from events where status = 'published' and starts_at > now()`, []);
  add({ key: 'event_participation', label: 'Event participation', finding: `${pl(ev.n, 'event')} you registered for in the last 90 days; ${pl(up.n, 'upcoming event')} open now`,
    evidence: 'Your confirmed event registrations and the published event calendar', action: !ev.n && up.n ? 'Register for an upcoming event' : null, link: !ev.n && up.n ? '/portal/events' : null, missed: !ev.n && up.n > 0 });

  const sh = await one(t, `select count(*) filter (where business_id = $1)::int given, count(*) filter (where featured_business_id = $1)::int received from shares where (business_id = $1 or featured_business_id = $1) and created_at >= $2`, [biz, d90]);
  const sp = await one(t, `select count(*)::int n, max(month) last from spotlight_features where business_id = $1 and status = 'published'`, [biz]);
  add({ key: 'spotlight', label: 'Spotlight performance', finding: `${pl(sh.given, 'share')} of other members and ${pl(sh.received, 'share')} of your business in 90 days; ${sp.n ? `Spotlight of the Month ${pl(sp.n, 'time')}, last ${String(sp.last).slice(0, 7)}` : 'not yet featured as Spotlight of the Month'}`,
    evidence: 'Share Scoreboard records and published Spotlight features', action: sh.given ? null : 'Share another member on your platforms this week', link: sh.given ? null : '/portal/share', missed: false });

  const mm = await one(t, `select count(*)::int n from match_searches where user_id = $1 and created_at >= $2`, [userId, d90]);
  const intro = await one(t, `select count(*) filter (where business_id = $1)::int asked, count(*) filter (where business_id = $1 and status = 'accepted')::int accepted from intro_requests where business_id = $1 and created_at >= $2`, [biz, d90]);
  add({ key: 'matchmaker', label: 'Business Matchmaker results', finding: `${pl(mm.n, 'Matchmaker search', 'Matchmaker searches')} and ${pl(intro.asked, 'introduction request')} in 90 days, ${intro.accepted} accepted`,
    evidence: 'Your Find me someone like this searches and introduction requests', action: intro.asked ? null : 'Ask for an introduction to a compatible member business', link: intro.asked ? null : '/portal/introductions?tab=ask', missed: false });

  const months = (await t.query(`select to_char(date_trunc('month', earned_on), 'YYYY-MM') m, sum(amount_cents)::bigint v from revenue_reports where business_id = $1 and earned_on >= date_trunc('month', now()) - interval '2 months' group by 1 order by 1`, [biz])).rows;
  const cur = new Date().toISOString().slice(0, 7); const prevD = new Date(); prevD.setUTCDate(1); prevD.setUTCMonth(prevD.getUTCMonth() - 1); const prev = prevD.toISOString().slice(0, 7);
  const v = (m: string) => Number(months.find(x => x.m === m)?.v ?? 0);
  add({ key: 'revenue_trend', label: 'Revenue trends', finding: `${usd(v(cur))} reported this month so far, ${usd(v(prev))} last month`,
    evidence: 'Your Member-to-Member Revenue reports, as you entered them', action: v(cur) ? null : 'Report revenue you made this month from relationships with members', link: v(cur) ? null : '/portal/numbers', missed: false });

  const mem = await one(t, `select m.status, m.paid_through, (select coalesce(sum(points),0)::int from point_ledger where user_id = $2) pts from memberships m where m.business_id = $1`, [biz, userId]);
  const good = ['active', 'past_due', 'grace'].includes(mem.status);
  add({ key: 'membership', label: 'Membership performance', finding: `Membership ${mem.status ?? 'not started'}${mem.paid_through ? `, paid through ${String(mem.paid_through).slice(0, 10)}` : ''}; ${pl(mem.pts ?? 0, 'point')} earned`,
    evidence: 'Your membership record and point history', action: good ? null : 'Bring your membership into good standing so your page and links stay live', link: good ? null : '/portal/settings', missed: !good });

  // Plan for the week: the open actions in order, one or two a day, Monday to Friday.
  const acts = F.filter(f => f.action);
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const plan = days.map((day, i) => ({ day, items: acts.filter((_, j) => j % 5 === i).map(f => ({ action: f.action!, link: f.link, why: f.finding })) })).filter(d => d.items.length);
  plan.push(...(plan.length ? [] : [{ day: 'This week', items: [{ action: 'Keep reporting revenue and sending referrals', link: '/portal/numbers', why: 'Nothing is overdue' }] }]));

  const summary = [`In the last 30 days your business posted ${pl(soc.posts, 'update')} on THE NET feed and reported ${usd(v(cur))} in Member-to-Member Revenue this month.`,
    ref.n ? `${ref.won} of ${ref.n} referrals you received in 180 days have closed.` : 'You have not received referrals in the last 180 days.',
    F.filter(f => f.missed).length ? `${pl(F.filter(f => f.missed).length, 'item needs', 'items need')} attention: ${F.filter(f => f.missed).map(f => f.label.toLowerCase()).join(', ')}.` : 'Nothing is overdue.'].join(' ');

  const report = await one(t, `select id, period from monthly_reports where kind = 'owner' and subject_id = $1 and app.uid() = any(recipient_ids) order by period desc limit 1`, [biz]);
  return { generatedAt: new Date().toISOString(), summary, findings: F, missed: F.filter(f => f.missed), plan, monthlyReport: report.id ? { id: report.id, period: report.period } : null,
    method: 'Each finding is computed from your business\'s own records in THE NET at the time you open this page. Nothing is estimated, and no outside AI service reads your data. Figures from outside platforms are not connected.' };
}
