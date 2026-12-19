// EI-21 automated monthly reports. Every figure comes from records in the database for the month; nothing is estimated.
// Revenue is what members reported (Steven 2026-12-17: members just report revenue; information only; no contracts or confirmation).
import PDFDocument from 'pdfkit';
import type { Tx } from '../db.js';
import { notify } from './notify.js';

export type Section = { title: string; rows: [string, string][]; note?: string };
export type ReportData = { title: string; audience: string; period: string; from: string; to: string; sections: Section[]; actions: string[]; definitions: [string, string][]; method: string };
const monthLabel = (p: string) => new Date(`${p}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const KINDS = ['member', 'owner', 'industry', 'chapter', 'executive', 'sponsor'] as const;
const TZ = 'America/Chicago';
const MIN_GROUP = 3;

const usd = (c: number | string | null | undefined) => (Number(c ?? 0) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const n = (x: unknown) => String(Number(x ?? 0));

export function previousPeriod(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function bounds(period: string) {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { from: `${period}-01`, to: `${next}-01` };
}

export const DEFINITIONS: [string, string][] = [
  ['Revenue you reported', 'Revenue the business reported in Member-to-Member Revenue for the month, from relationships with members it met in THE NET, added up as entered.'],
  ['Revenue members reported from you', 'Revenue other member businesses reported for the month as coming from their relationship with this business.'],
  ['Referrals', 'Referrals created in THE NET during the month, counted by who sent and who received them; closed means completed or payment received.'],
  ['New connections', 'Follows and accepted introductions made during the month.'],
  ['Open opportunities', 'Open deals in the business CRM at the end of the month. Their values are the business\'s own estimates, never revenue.'],
  ['Small groups', `Totals for industries and chapters are shown only when at least ${MIN_GROUP} businesses contributed, so no single business can be identified.`],
];
export const METHOD = 'Figures are read from THE NET\'s records at the time the report was generated. Revenue is self-reported by members and is not matched, confirmed or audited, and is information only. Contracts and retainers are not tracked. Counts use Central time month boundaries.';

async function one<T = any>(t: Tx, sql: string, args: unknown[]) { return (await t.query(sql, args)).rows[0] as T; }

// Month window expressed in Central time.
const W = (col: string, a: number) => `${col} >= ($${a}::date::timestamp at time zone '${TZ}') and ${col} < ($${a + 1}::date::timestamp at time zone '${TZ}')`;

async function businessFigures(t: Tx, biz: string, from: string, to: string) {
  const rev = await one(t, `select coalesce(sum(amount_cents),0) got, count(*)::int n, count(distinct from_business_id)::int b from revenue_reports where business_id = $1 and earned_on >= $2 and earned_on < $3`, [biz, from, to]);
  const gave = await one(t, `select coalesce(sum(amount_cents),0) gave, count(distinct business_id)::int b from revenue_reports where from_business_id = $1 and earned_on >= $2 and earned_on < $3`, [biz, from, to]);
  const all = await one(t, `select coalesce(sum(amount_cents),0) got from revenue_reports where business_id = $1 and earned_on < $2`, [biz, to]);
  const ref = await one(t, `select count(*) filter (where referring_business_id = $1)::int sent, count(*) filter (where receiving_business_id = $1)::int recv,
      count(*) filter (where receiving_business_id = $1 and stage in ('completed','payment_received'))::int closed
    from referrals where (referring_business_id = $1 or receiving_business_id = $1) and ${W('created_at', 2)}`, [biz, from, to]);
  const fol = await one(t, `select count(*)::int n from follows where target_type = 'business' and target_id = $1 and ${W('created_at', 2)}`, [biz, from, to]);
  const intro = await one(t, `select count(*)::int n from intro_requests where (business_id = $1 or target_business_id = $1) and status = 'accepted' and ${W('created_at', 2)}`, [biz, from, to]);
  const opp = await one(t, `select count(*)::int n, coalesce(sum(value_cents),0) v from crm_opportunities where business_id = $1 and status = 'open' and created_at < ($2::date::timestamp at time zone '${TZ}')`, [biz, to]);
  const tasks = await one(t, `select count(*)::int n from crm_tasks where business_id = $1 and status = 'open' and due_at < ($2::date::timestamp at time zone '${TZ}')`, [biz, to]);
  const mem = await one(t, `select m.status, m.paid_through, m.started_at, m.complimentary from memberships m where m.business_id = $1`, [biz]);
  return { rev, gave, all, ref, fol, intro, opp, tasks, mem };
}

function bizActions(f: Awaited<ReturnType<typeof businessFigures>>) {
  const a: string[] = [];
  if (!f.rev.n) a.push('Report any revenue you made this month from relationships with members you met in THE NET.');
  if (f.ref.recv && !f.ref.closed) a.push(`Follow up on the ${f.ref.recv} referrals you received this month.`);
  if (!f.ref.sent) a.push('Send at least one referral to a member business this month.');
  if (f.tasks.n) a.push(`Close out the ${f.tasks.n} CRM tasks that were due by month end.`);
  if (f.opp.n) a.push(`Move your ${f.opp.n} open opportunities forward.`);
  if (f.mem && !['active', 'grace', 'past_due'].includes(f.mem.status)) a.push('Bring your membership into good standing so your page and links stay live.');
  return a.length ? a : ['Keep reporting revenue and sending referrals; nothing is overdue this month.'];
}

function bizSections(f: Awaited<ReturnType<typeof businessFigures>>): Section[] {
  return [
    { title: 'Member-to-Member Revenue', rows: [['Revenue you reported for the month', usd(f.rev.got)], ['Member businesses it came from', n(f.rev.b)],
      ['Revenue members reported from you', usd(f.gave.gave)], ['Member businesses reporting it', n(f.gave.b)], ['Revenue you reported, all time to month end', usd(f.all.got)]],
      note: 'Contracts are not tracked. Collected revenue is the revenue members reported.' },
    { title: 'Referrals and connections', rows: [['Referrals you sent', n(f.ref.sent)], ['Referrals you received', n(f.ref.recv)], ['Received and closed', n(f.ref.closed)],
      ['New followers', n(f.fol.n)], ['Accepted introductions', n(f.intro.n)]] },
    { title: 'Membership', rows: [['Status', f.mem ? `${f.mem.status}${f.mem.complimentary ? ', complimentary' : ''}` : 'none'], ['Paid through', f.mem?.paid_through ? String(f.mem.paid_through).slice(0, 10) : 'not recorded'], ['Member since', f.mem?.started_at ? new Date(f.mem.started_at).toISOString().slice(0, 10) : 'not recorded']] },
    { title: 'Outstanding opportunities', rows: [['Open CRM opportunities', n(f.opp.n)], ['Their estimated value (your own estimates, not revenue)', usd(f.opp.v)], ['CRM tasks overdue at month end', n(f.tasks.n)]] },
  ];
}

async function leadsOf(t: Tx, biz: string) { return (await t.query(`select user_id from business_members where business_id = $1 and status = 'active' and role in ('owner','manager')`, [biz])).rows.map(r => r.user_id as string); }

/** Builds every report for one association and month. Existing reports for the month are replaced with fresh snapshots. */
export async function generateMonthly(t: Tx, assoc: string, period: string, by: string | null = null) {
  const { from, to } = bounds(period);
  const made: { kind: string; id: string; recipients: string[] }[] = [];
  const save = async (kind: string, subject: string, name: string, data: ReportData, recipients: string[]) => {
    const rec = [...new Set(recipients)].filter(Boolean);
    if (!rec.length) return;
    const r = await one(t, `insert into monthly_reports(association_id, kind, subject_id, subject_name, period, data, recipient_ids, generated_by) values ($1,$2,$3,$4,$5,$6,$7,$8)
      on conflict (association_id, kind, subject_id, period) do update set data = excluded.data, recipient_ids = excluded.recipient_ids, subject_name = excluded.subject_name, generated_at = now(), generated_by = excluded.generated_by
      returning id, (xmax = 0) as fresh`, [assoc, kind, subject, name, period, JSON.stringify(data), rec, by]);
    if (r.fresh) for (const u of rec) await notify(t, { userId: u, event: 'report.monthly', title: `Your ${period} ${data.audience.toLowerCase()} report is ready`, link: `/portal/monthly-reports?id=${r.id}`, dedupeKey: `mr:${r.id}:${u}` });
    made.push({ kind, id: r.id, recipients: rec });
  };
  const base = (title: string, audience: string): Omit<ReportData, 'sections' | 'actions'> => ({ title, audience, period, from, to, definitions: DEFINITIONS, method: METHOD });

  // Business owners: one report per member business, to its owners and managers.
  const bizs = (await t.query(`select b.id, b.display_name, b.primary_industry_id from businesses b join memberships m on m.business_id = b.id
    where b.association_id = $1 and b.status = 'active' and m.status in ('active','past_due','grace') order by b.display_name`, [assoc])).rows;
  for (const b of bizs) {
    const f = await businessFigures(t, b.id, from, to);
    await save('owner', b.id, b.display_name, { ...base(`${b.display_name}: monthly business report`, 'Business owner'), sections: bizSections(f), actions: bizActions(f) }, await leadsOf(t, b.id));
  }

  // Individual members: one report per person on an active member business, about their own activity and their business's results.
  const people = (await t.query(`select distinct on (u.id) u.id, u.display_name, bm.business_id, b.display_name biz from users u join business_members bm on bm.user_id = u.id and bm.status = 'active'
    join businesses b on b.id = bm.business_id join memberships m on m.business_id = b.id where b.association_id = $1 and b.status = 'active' and m.status in ('active','past_due','grace') order by u.id, bm.business_id`, [assoc])).rows;
  for (const p of people) {
    const f = await businessFigures(t, p.business_id, from, to);
    const mine = await one(t, `select count(*)::int n from referrals where referring_user_id = $1 and ${W('created_at', 2)}`, [p.id, from, to]);
    const fol = await one(t, `select count(*)::int n from follows where follower_id = $1 and ${W('created_at', 2)}`, [p.id, from, to]);
    const pts = await one(t, `select coalesce(sum(points) filter (where ${W('created_at', 3)}),0)::int m, coalesce(sum(points),0)::int total from point_ledger where user_id = $1 and association_id = $2`, [p.id, assoc, from, to]);
    const lvl = await one(t, `select name from level_thresholds where association_id = $1 and min_points <= $2 order by min_points desc limit 1`, [assoc, pts.total]);
    const ev = await one(t, `select count(*)::int n from event_registrations r join events e on e.id = r.event_id where r.user_id = $1 and r.status = 'confirmed' and ${W('e.starts_at', 2)}`, [p.id, from, to]);
    const sections: Section[] = [
      { title: 'Business received and generated', rows: [['Revenue your business reported (business received)', usd(f.rev.got)], ['Revenue members reported from your business (business generated for others)', usd(f.gave.gave)]],
        note: `For ${p.biz}. Contracts are not tracked; collected revenue is the revenue members reported.` },
      { title: 'Your referrals and connections', rows: [['Referrals you sent', n(mine.n)], ['Referrals your business received', n(f.ref.recv)], ['People and businesses you followed', n(fol.n)], ['Events you were registered for', n(ev.n)]] },
      { title: 'Membership performance', rows: [['Points earned this month', n(pts.m)], ['Points to date', n(pts.total)], ['Level', lvl?.name ?? 'not set'], ['Business membership', f.mem?.status ?? 'none']] },
      { title: 'Outstanding opportunities', rows: [['Open CRM opportunities for your business', n(f.opp.n)], ['Overdue CRM tasks', n(f.tasks.n)]] },
    ];
    const actions = bizActions(f); if (!mine.n) actions.unshift('Send one referral to a member business this month.');
    await save('member', p.id, p.display_name, { ...base(`${p.display_name}: monthly member report`, 'Member'), sections, actions: [...new Set(actions)] }, [p.id]);
  }

  // Groups: industry and chapter reports with small-group suppression.
  const group = async (ids: string[]) => {
    const rev = await one(t, `select coalesce(sum(amount_cents),0) v, count(distinct business_id)::int b from revenue_reports where business_id = any($1) and earned_on >= $2 and earned_on < $3`, [ids, from, to]);
    const ref = await one(t, `select count(*)::int n from referrals where receiving_business_id = any($1) and ${W('created_at', 2)}`, [ids, from, to]);
    const sent = await one(t, `select count(*)::int n from referrals where referring_business_id = any($1) and ${W('created_at', 2)}`, [ids, from, to]);
    const joined = await one(t, `select count(*)::int n from memberships where business_id = any($1) and ${W('started_at', 2)}`, [ids, from, to]);
    return [['Member businesses', n(ids.length)], ['Joined this month', n(joined.n)], ['Revenue reported', rev.b >= MIN_GROUP ? usd(rev.v) : `Not shown: fewer than ${MIN_GROUP} businesses reported`],
      ['Businesses that reported revenue', n(rev.b)], ['Referrals sent', n(sent.n)], ['Referrals received', n(ref.n)]] as [string, string][];
  };
  const leaders = (await t.query(`select l.industry_id, i.name_en name, array_agg(l.user_id) users from industry_leaders l join industries i on i.id = l.industry_id where l.association_id = $1 group by l.industry_id, i.name_en`, [assoc])).rows;
  for (const l of leaders) {
    const ids = bizs.filter(b => b.primary_industry_id === l.industry_id).map(b => b.id as string);
    const sub = (await t.query(`select b.id from businesses b join industries i on i.id = b.primary_industry_id join memberships m on m.business_id = b.id where i.parent_id = $1 and b.association_id = $2 and m.status in ('active','past_due','grace')`, [l.industry_id, assoc])).rows.map(r => r.id as string);
    const all = [...new Set([...ids, ...sub])];
    const rows = await group(all);
    await save('industry', String(l.industry_id), l.name, { ...base(`${l.name}: monthly industry report`, 'Industry leader'), sections: [{ title: 'Industry performance', rows }],
      actions: Number(rows[1]?.[1] ?? 0) ? ['Welcome the businesses that joined this month.'] : ['Invite businesses in this industry to apply.'] }, l.users);
  }
  const chapters = (await t.query(`select c.id, c.name, c.lead_user_id, array_remove(array_agg(cm.business_id), null) ids from chapters c left join chapter_members cm on cm.chapter_id = c.id
    where c.association_id = $1 and c.lead_user_id is not null and c.status in ('forming','active') group by c.id`, [assoc])).rows;
  for (const c of chapters) {
    const rows = await group(c.ids ?? []);
    await save('chapter', c.id, c.name, { ...base(`${c.name}: monthly chapter report`, 'Chapter administrator'), sections: [{ title: 'Chapter performance', rows }],
      actions: ['Share this report at the next chapter meeting.'] }, [c.lead_user_id]);
  }

  // Sponsors whose agreement authorizes reports.
  const sponsors = (await t.query(`select s.id, s.business_id, b.display_name from sponsor_applications s join businesses b on b.id = s.business_id
    where s.association_id = $1 and s.status = 'approved' and s.reports_authorized`, [assoc])).rows;
  for (const s of sponsors) {
    const ads = (await t.query(`select a.headline, a.slot, (select count(*)::int from ad_clicks c where c.ad_id = a.id and c.day >= $2 and c.day < $3) clicks,
      (select count(*)::int from ad_impressions i where i.ad_id = a.id and i.day >= $2 and i.day < $3) seen from ad_placements a
      where a.business_id = $1 and a.status in ('approved','ended','paused') and a.starts_on < $3 and a.ends_on >= $2 order by a.starts_on`, [s.business_id, from, to])).rows;
    const rows: [string, string][] = ads.length ? ads.map(a => [`${a.headline} (${a.slot.replace('_', ' ')})`, `${a.seen} seen, ${a.clicks} clicks`]) : [['Placements running this month', '0']];
    // RR-193: the program measures for the month, the month before and the year to date.
    const last = (await t.query(`select ($1::date - 1)::text d, ($2::date - interval '1 month')::date::text pf, ($2::date - 1)::text pe`, [to, from])).rows[0];
    const pm = async (f: string, e: string) => (await t.query('select app.sponsor_program_measures($1, $2::date, $3::date) j', [s.business_id, f, e])).rows[0].j ?? {};
    const [cur, prev, ytd] = [await pm(from, last.d), await pm(last.pf, last.pe), await pm(`${String(from).slice(0, 4)}-01-01`, last.d)];
    const cents = (x: unknown) => x == null ? 'Shown once 3 members report' : `$${(Number(x) / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
    const tri = (k: string, f: (x: unknown) => string = n) => `${f(cur[k])} this month, ${f(prev[k])} last month, ${f(ytd[k])} this year`;
    const program: [string, string][] = [['Member offers claimed', tri('offersClaimed')], ['Sign-ups at THE NET events that named you as a sponsor', tri('eventRegistrations')],
      ['Check-ins at those events', tri('eventCheckIns')], ['Introductions members accepted', tri('acceptedIntroductions')], ['Business members reported doing with you', tri('memberReportedCents', cents)],
      ['Package deliverables done', `${n(cur.deliverablesDone)} of ${n(cur.deliverablesTotal)}`]];
    await save('sponsor', s.id, s.display_name, { ...base(`${s.display_name}: monthly sponsor report`, 'Sponsor'), sections: [{ title: 'Sponsor performance', rows, note: 'Seen and clicks are counted once per visitor per day. Seen means at least half of the placement was on screen for one second.' },
      { title: 'Program results', rows: program, note: 'Counts only. What members report doing with you is information only, as they reported it, and shows once three or more member businesses have reported.' }],
      actions: ['Talk with the sponsorship office about next month\'s placements.'] }, await leadsOf(t, s.business_id));
  }

  // Executive administrators: holders of an administrator role with finance.read (or all permissions) for this association or the platform.
  const execs = (await t.query(`select distinct a.user_id from admin_role_assignments a join admin_roles r on r.id = a.role_id where a.revoked_at is null
    and ('*' = any(r.permissions) or 'finance.read' = any(r.permissions)) and (a.association_id is null or a.association_id = $1)`, [assoc])).rows.map(r => r.user_id as string);
  if (execs.length) {
    const rev = await one(t, `select coalesce(sum(amount_cents),0) v, count(*)::int n, count(distinct business_id)::int b from revenue_reports where association_id = $1 and earned_on >= $2 and earned_on < $3`, [assoc, from, to]);
    const trend = (await t.query(`select to_char(earned_on, 'YYYY-MM') p, coalesce(sum(amount_cents),0) v, count(distinct business_id)::int b from revenue_reports where association_id = $1 and earned_on < $2 and earned_on >= ($2::date - interval '6 months') group by 1 order by 1`, [assoc, to])).rows;
    const ind = (await t.query(`select i.name_en name, coalesce(sum(r.amount_cents),0) v, count(distinct r.business_id)::int b from revenue_reports r join businesses b on b.id = r.business_id join industries i on i.id = b.primary_industry_id
      where r.association_id = $1 and r.earned_on >= $2 and r.earned_on < $3 group by i.name_en order by 2 desc limit 10`, [assoc, from, to])).rows;
    const growth = await one(t, `select count(*) filter (where ${W('m.started_at', 2)})::int joined, count(*) filter (where m.status in ('active','past_due','grace'))::int active,
      count(*) filter (where m.canceled_at is not null and ${W('m.canceled_at', 2)})::int canceled,
      count(*) filter (where m.started_at < ($2::date::timestamp at time zone '${TZ}') and (m.canceled_at is null or m.canceled_at >= ($2::date::timestamp at time zone '${TZ}')))::int at_start
      from memberships m join businesses b on b.id = m.business_id where b.association_id = $1`, [assoc, from, to]);
    const refs = await one(t, `select count(*)::int made, count(*) filter (where stage = 'accepted' or stage_changed_at is not null and stage not in ('submitted','declined','withdrawn'))::int moving,
      count(*) filter (where stage in ('completed','payment_received'))::int closed, count(*) filter (where stage = 'declined')::int declined from referrals where association_id = $1 and ${W('created_at', 2)}`, [assoc, from, to]);
    const spon = await one(t, `select count(*) filter (where status = 'approved')::int active, (select count(*)::int from ad_clicks c join ad_placements a on a.id = c.ad_id where a.association_id = $1 and c.day >= $2 and c.day < $3) clicks from sponsor_applications where association_id = $1`, [assoc, from, to]);
    const dq = await one(t, `select (select count(*)::int from businesses b join memberships m on m.business_id = b.id where b.association_id = $1 and m.status in ('active','past_due','grace') and b.primary_industry_id is null) noind,
      (select count(*)::int from revenue_reports r join memberships m on m.business_id = r.from_business_id where r.association_id = $1 and r.earned_on >= $2 and r.earned_on < $3 and m.status not in ('active','past_due','grace')) lapsed,
      (select count(*)::int from referrals where association_id = $1 and stage = 'submitted' and created_at < now() - interval '14 days') stale`, [assoc, from, to]);
    const retention = growth.at_start ? `${Math.round(((growth.at_start - growth.canceled) / growth.at_start) * 1000) / 10}%` : 'No members at the start of the month';
    const sections: Section[] = [
      { title: 'Network-wide economic activity', rows: [['Revenue members reported for the month', rev.b >= MIN_GROUP ? usd(rev.v) : `Not shown: fewer than ${MIN_GROUP} businesses reported`], ['Reports', n(rev.n)], ['Businesses reporting', n(rev.b)]] },
      { title: 'Economic growth trend, last six months', rows: trend.length ? trend.map(x => [monthLabel(x.p), x.b >= MIN_GROUP ? usd(x.v) : `fewer than ${MIN_GROUP} businesses`] as [string, string]) : [['No revenue reported yet', '']] },
      { title: 'Industry performance', rows: ind.length ? ind.map(x => [x.name, x.b >= MIN_GROUP ? usd(x.v) : `fewer than ${MIN_GROUP} businesses`] as [string, string]) : [['No revenue reported this month', '']] },
      { title: 'Membership growth and retention', rows: [['Membership applications approved this month', n(growth.joined)], ['Member businesses in standing now', n(growth.active)], ['Memberships ended this month', n(growth.canceled)], ['Retention for the month', retention]] },
      { title: 'Business referral activity', rows: [['Referrals made', n(refs.made)], ['Moving past submitted', n(refs.moving)], ['Closed', n(refs.closed)], ['Declined', n(refs.declined)]] },
      { title: 'Sponsor performance', rows: [['Approved sponsors', n(spon.active)], ['Placement clicks this month', n(spon.clicks)]] },
      { title: 'Verification and disputes', rows: [['Revenue verification', 'Not performed: revenue is self-reported, information only'], ['Open disputes', 'None tracked: revenue reports are not matched or confirmed']] },
      { title: 'Data quality issues', rows: [['Active businesses with no industry', n(dq.noind)], ['Revenue naming a business no longer in standing', n(dq.lapsed)], ['Referrals still submitted after 14 days', n(dq.stale)]] },
    ];
    const actions = [dq.noind ? `Ask the ${dq.noind} businesses with no industry to choose one.` : '', dq.stale ? `Nudge receivers on ${dq.stale} referrals waiting more than 14 days.` : '', growth.canceled ? `Reach out to the ${growth.canceled} businesses whose membership ended.` : ''].filter(Boolean);
    await save('executive', 'network', 'THE NET', { ...base(`THE NET: monthly executive report`, 'Executive'), sections, actions: actions.length ? actions : ['No follow-up items this month.'] }, execs);
  }
  return made;
}

// THE NET brand standard for documents: black emerald band, champagne gold rule, soft ivory page, black body text.
const EMERALD = '#04140f', GOLD = '#c9a96e', IVORY = '#f6f1e7';
export function reportPdf(d: ReportData, generatedAt: Date): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 64, info: { Title: d.title, Author: 'THE NET' } });
    const parts: Buffer[] = []; doc.on('data', x => parts.push(x)); doc.on('end', () => resolve(Buffer.concat(parts))); doc.on('error', reject);
    const W2 = doc.page.width;
    const page = () => { doc.rect(0, 0, W2, doc.page.height).fill(IVORY); doc.rect(0, 0, W2, 92).fill(EMERALD); doc.rect(0, 92, W2, 3).fill(GOLD);
      doc.fillColor(IVORY).font('Helvetica-Bold').fontSize(11).text('THE NET', 64, 30, { characterSpacing: 3 }); doc.font('Helvetica').fontSize(9).fillColor(GOLD).text('Business network ecosystem · Dallas–Fort Worth', 64, 48);
      doc.fillColor('#000000'); doc.x = 64; doc.y = 120; };
    page(); doc.on('pageAdded', page);
    doc.font('Helvetica-Bold').fontSize(18).text(d.title).moveDown(0.3);
    doc.font('Helvetica').fontSize(10).text(`Reporting period: ${monthLabel(d.period)}   Generated: ${new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: TZ }).format(generatedAt)} Central time   Report for: ${d.audience}`).moveDown(0.8);
    const w = W2 - 128;
    for (const s of d.sections) {
      if (doc.y > doc.page.height - 140) doc.addPage();
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#000000').text(s.title).moveDown(0.2);
      doc.moveTo(64, doc.y).lineTo(64 + w, doc.y).strokeColor(GOLD).lineWidth(1).stroke().moveDown(0.3);
      for (const [k, v] of s.rows) {
        if (doc.y > doc.page.height - 90) doc.addPage();
        const y = doc.y; doc.font('Helvetica').fontSize(10).text(k, 64, y, { width: w * 0.62 }); const h1 = doc.y - y;
        doc.font('Helvetica-Bold').text(v, 64 + w * 0.64, y, { width: w * 0.36, align: 'right' }); doc.x = 64; doc.y = y + Math.max(h1, doc.y - y) + 3;
      }
      if (s.note) doc.font('Helvetica-Oblique').fontSize(9).text(s.note, 64, doc.y, { width: w });
      doc.moveDown(0.7);
    }
    doc.font('Helvetica-Bold').fontSize(12).text('Recommended next actions').moveDown(0.2);
    d.actions.forEach((a, i) => doc.font('Helvetica').fontSize(10).text(`${i + 1}. ${a}`, { width: w }));
    doc.moveDown(0.7).font('Helvetica-Bold').fontSize(12).text('Data definitions').moveDown(0.2);
    for (const [k, v] of d.definitions) doc.font('Helvetica-Bold').fontSize(9).text(k, { continued: true }).font('Helvetica').text(`. ${v}`, { width: w });
    doc.moveDown(0.5).font('Helvetica-Bold').fontSize(12).text('Method').moveDown(0.2).font('Helvetica').fontSize(9).text(d.method, { width: w });
    doc.end();
  });
}
