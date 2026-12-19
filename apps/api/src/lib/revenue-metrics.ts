import type { Tx } from '../db.js';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// EI-14 Member-to-Member Revenue metrics by reporting period. Revenue figures are member reports added up as entered (Steven 2026-12-17:
// "just add up what they say and let it calculate on its own ... This is information only"). Contracts, retainers and invoices are not tracked.
export const PERIODS = ['today', 'week', 'month', 'quarter', 'year', 'lifetime', 'custom'] as const;
export type Period = typeof PERIODS[number];
const PERIOD_LABEL: Record<Period, string> = { today: 'Today', week: 'This week', month: 'This month', quarter: 'This quarter', year: 'This year', lifetime: 'Lifetime', custom: 'Custom date range' };

type Fmt = 'money' | 'count' | 'percent';
export type Records = { columns: string[]; rows: (string | number)[][]; note?: string };
type Metric = { key: string; group: 'financial' | 'networking' | 'activity'; label: string; value: number | null; format: Fmt; definition: string; detail?: string };

const QUALIFIED = ['opportunity_qualified', 'meeting_scheduled', 'proposal_submitted', 'contract_executed', 'payment_received', 'completed'];
const CONVERTED = ['contract_executed', 'payment_received', 'completed'];
const SOURCED = [['event', 'Event-generated opportunities'], ['social', 'Social media-generated opportunities'], ['spotlight', 'Spotlight-generated opportunities'], ['matchmaker', 'Business Matchmaker-generated opportunities']] as const;
const CT = `'America/Chicago'`;
const day = (col: string) => `(${col} at time zone ${CT})::date`;

export const DEFINITIONS: Record<string, string> = {
  received: 'Revenue your business reported earning from relationships with members you met in THE NET, dated inside the period, added up as entered.',
  given: 'Revenue other member businesses reported earning from their relationship with your business, dated inside the period. You see the totals only; the reports belong to the businesses that entered them.',
  completed: 'The number of revenue reports your business entered for the period. Each report counts as one completed transaction.',
  average: 'Revenue received divided by completed transactions for the period. Not available when there are none.',
  recurring: 'Member businesses you reported revenue from in two or more different months inside the period.',
  pending: 'Open opportunities in your CRM pipelines right now, with their total entered value. This figure is not limited to the period.',
  outstanding: 'THE NET does not track invoices, so this figure is not available.',
  refunded: 'THE NET does not track refunds, so this figure is not available.',
  referrals_received: 'Referrals other members sent to your business, submitted inside the period.',
  referrals_provided: 'Referrals your business sent to other members, submitted inside the period.',
  connections: 'New followers of your business plus introductions involving your business that were accepted inside the period.',
  qualified: 'Referrals received inside the period that reached the qualified opportunity stage or any later stage.',
  introductions: 'Introductions inside the period where your business asked, was introduced, or made the introduction, and the introduction was made or accepted.',
  referral_conversion: 'Referrals received inside the period that reached contract executed, payment received or completed, divided by all referrals received inside the period.',
  opportunity_conversion: 'CRM opportunities won inside the period divided by opportunities won or lost inside the period.',
  event: 'CRM opportunities opened inside the period whose source, or whose contact\'s source, is an event.',
  social: 'CRM opportunities opened inside the period whose source, or whose contact\'s source, is social media.',
  spotlight: 'CRM opportunities opened inside the period whose source, or whose contact\'s source, is Spotlight of the Month.',
  matchmaker: 'CRM opportunities opened inside the period whose source, or whose contact\'s source, is the Business Matchmaker.',
  profile_views: 'Views of your public member page inside the period. Each visitor counts once a day. Search engines, link previews and people in your own business are not counted.',
  unique_visitors: 'Different visitors to your public member page and showcase items inside the period, counted once a day each. A visitor is a browser on a connection; THE NET keeps only a one-way code, never the address.',
  product_views: 'Views of your showcase products and services inside the period. Each visitor counts once a day per item. People in your own business are not counted.',
  inquiries: 'Questions about your products, services and pages received inside the period: member inquiries, guest inquiries and questions from your member page, Spotlight page or QR code.',
  website_clicks: 'Clicks on your tracked links inside the period, not counting search engines and link previews.',
  event_registrations: 'Confirmed registrations, inside the period, for events your business organized.',
  event_attendance: 'People checked in, inside the period, at events your business organized.',
  crm_leads: 'Contacts added to your CRM inside the period, from any source.',
  qualified_opportunities: 'CRM opportunities opened inside the period that are won or sit at a stage of 40 percent or higher (Qualified or later in the Sales pipeline).',
  post_engagement: 'Reactions and comments, inside the period, on posts by your business.',
  story_video_views: 'Times visitors started the story video on your public member page inside the period. Each visitor counts once a day. Search engines, link previews and people in your own business are not counted.',
  video_completion: 'Story video plays inside the period that were watched to the end, divided by all plays inside the period. Not available when there are no plays.',
  post_impressions: 'Times your business\'s posts were shown on screen to other people in the public feed, the member feed or a post page on THE NET inside the period. Each viewer counts once a day per post; your own people are not counted. Impressions on outside social media sites are not included, because THE NET is not connected to them.',
  membership_activity: 'Things people on your business did in THE NET inside the period: posts published, comments written, discussions started, discussion replies, event sign-ups, introductions requested and Classroom lessons completed.',
};
const ACTIVITY_LABEL: Record<string, string> = { post_published: 'Post published', comment_written: 'Comment written', discussion_started: 'Discussion started', discussion_reply: 'Discussion reply',
  event_signup: 'Event sign-up', intro_requested: 'Introduction requested', lesson_completed: 'Lesson completed' };
const ACTIVITY_COUNT: Record<string, [string, string]> = { post_published: ['post published', 'posts published'], comment_written: ['comment written', 'comments written'],
  discussion_started: ['discussion started', 'discussions started'], discussion_reply: ['discussion reply', 'discussion replies'], event_signup: ['event sign-up', 'event sign-ups'],
  intro_requested: ['introduction requested', 'introductions requested'], lesson_completed: ['lesson completed', 'lessons completed'] };
export const METRIC_KEYS = Object.keys(DEFINITIONS);

export async function resolvePeriod(t: Tx, period: Period, from?: string, to?: string) {
  const d = (await t.query(`select (now() at time zone ${CT})::date today`)).rows[0].today as Date | string;
  const today = typeof d === 'string' ? d : d.toISOString().slice(0, 10);
  const r = (await t.query(`select date_trunc('week', $1::date)::date w, date_trunc('month', $1::date)::date m, date_trunc('quarter', $1::date)::date q, date_trunc('year', $1::date)::date y`, [today])).rows[0];
  const iso = (x: any) => (typeof x === 'string' ? x : x.toISOString().slice(0, 10));
  const start: Record<Exclude<Period, 'custom'>, string> = { today, week: iso(r.w), month: iso(r.m), quarter: iso(r.q), year: iso(r.y), lifetime: '2000-01-01' };
  if (period === 'custom') {
    if (!from || !to) return { error: 'Choose a start date and an end date.' } as const;
    if (from > to) return { error: 'The start date must be on or before the end date.' } as const;
    if (from < '2000-01-01') return { error: 'The start date cannot be before 2000.' } as const;
    return { period, label: `${from} to ${to}`, from, to } as const;
  }
  return { period, label: PERIOD_LABEL[period], from: start[period], to: today } as const;
}

const opSource = `coalesce(o.source, c.source)`;

export async function metricRecords(t: Tx, biz: string, key: string, from: string, to: string): Promise<Records> {
  const q = async (sql: string, p: unknown[]) => (await t.query(sql, p)).rows;
  const name = (col: string) => `coalesce(${col}, 'A former member')`;
  switch (key) {
    case 'received': case 'completed': case 'average':
      return { columns: ['Date', 'Member business', 'Amount', 'Note'], rows: (await q(`select r.earned_on::text d, ${name('b.display_name')} n, r.amount_cents a, coalesce(r.note,'') note
        from revenue_reports r left join businesses b on b.id = r.from_business_id where r.business_id = $1 and r.earned_on between $2 and $3 order by r.earned_on desc, r.created_at desc`, [biz, from, to]))
        .map(r => [r.d, r.n, Number(r.a), r.note]) };
    case 'recurring':
      return { columns: ['Member business', 'Months with revenue', 'Reports', 'Amount'], rows: (await q(`select ${name('b.display_name')} n, count(distinct date_trunc('month', r.earned_on))::int m, count(*)::int c, sum(r.amount_cents) a
        from revenue_reports r left join businesses b on b.id = r.from_business_id where r.business_id = $1 and r.earned_on between $2 and $3
        group by 1 having count(distinct date_trunc('month', r.earned_on)) >= 2 order by 4 desc`, [biz, from, to])).map(r => [r.n, r.m, r.c, Number(r.a)]) };
    case 'given':
      return { columns: ['Month', 'Reports', 'Amount'], rows: (await q('select month::text m, reports, amount_cents a from app.revenue_given_months($1,$2,$3)', [biz, from, to])).map(r => [r.m.slice(0, 7), r.reports, Number(r.a)]),
        note: 'Totals only. The reports belong to the member businesses that entered them.' };
    case 'pending':
      return { columns: ['Opportunity', 'Stage', 'Value', 'Opened'], rows: (await q(`select o.name, o.stage_key, o.value_cents v, ${day('o.created_at')}::text d from crm_opportunities o
        where o.business_id = $1 and o.status = 'open' order by o.created_at desc limit 1000`, [biz])).map(r => [r.name, r.stage_key, r.v == null ? '' : Number(r.v), r.d]) };
    case 'outstanding': case 'refunded':
      return { columns: [], rows: [], note: DEFINITIONS[key] };
    case 'referrals_received': case 'referrals_provided': case 'qualified': case 'referral_conversion': {
      const mine = key === 'referrals_provided' ? 'referring_business_id' : 'receiving_business_id';
      const other = key === 'referrals_provided' ? 'receiving_business_id' : 'referring_business_id';
      const extra = key === 'qualified' ? `and r.stage = any($4)` : '';
      const p: unknown[] = [biz, from, to]; if (key === 'qualified') p.push(QUALIFIED);
      return { columns: ['Submitted', 'Referral', key === 'referrals_provided' ? 'Sent to' : 'From', 'Stage', 'Source', 'Converted'], rows: (await q(`select ${day('r.created_at')}::text d, r.referral_no, ${name('b.display_name')} n, r.stage, r.source
        from referrals r left join businesses b on b.id = r.${other} where r.${mine} = $1 and ${day('r.created_at')} between $2 and $3 ${extra} order by r.created_at desc`, p))
        .map(r => [r.d, r.referral_no, r.n, r.stage, r.source, CONVERTED.includes(r.stage) ? 'Yes' : 'No']) };
    }
    case 'connections': {
      const f = await q(`select ${day('created_at')}::text d from follows where target_type = 'business' and target_id = $1 and ${day('created_at')} between $2 and $3`, [biz, from, to]);
      const i = await q(`select ${day('i.updated_at')}::text d, ${name('b.display_name')} n from intro_requests i
        left join businesses b on b.id = case when i.business_id = $1 then i.target_business_id else i.business_id end
        where (i.business_id = $1 or i.target_business_id = $1) and i.status = 'accepted' and ${day('i.updated_at')} between $2 and $3`, [biz, from, to]);
      return { columns: ['Date', 'Connection', 'Member business'], rows: [...f.map(r => [r.d, 'New follower', '']), ...i.map(r => [r.d, 'Introduction accepted', r.n])].sort((a, b) => String(b[0]).localeCompare(String(a[0]))) };
    }
    case 'introductions':
      return { columns: ['Date', 'Asked by', 'Introduced to', 'Introduced by', 'Status'], rows: (await q(`select ${day('i.created_at')}::text d, ${name('a.display_name')} a, ${name('tb.display_name')} tb, coalesce(cb.display_name,'') cb, i.status
        from intro_requests i left join businesses a on a.id = i.business_id left join businesses tb on tb.id = i.target_business_id left join businesses cb on cb.id = i.connector_business_id
        where $1 in (i.business_id, i.target_business_id, i.connector_business_id) and i.status in ('introduced','accepted') and ${day('i.created_at')} between $2 and $3 order by i.created_at desc`, [biz, from, to]))
        .map(r => [r.d, r.a, r.tb, r.cb, r.status]) };
    case 'opportunity_conversion':
      return { columns: ['Closed', 'Opportunity', 'Result', 'Value'], rows: (await q(`select ${day('coalesce(o.won_at, o.lost_at)')}::text d, o.name, o.status, o.value_cents v from crm_opportunities o
        where o.business_id = $1 and o.status in ('won','lost') and ${day('coalesce(o.won_at, o.lost_at)')} between $2 and $3 order by coalesce(o.won_at, o.lost_at) desc`, [biz, from, to]))
        .map(r => [r.d, r.name, r.status === 'won' ? 'Won' : 'Lost', r.v == null ? '' : Number(r.v)]) };
    case 'event': case 'social': case 'spotlight': case 'matchmaker':
      return { columns: ['Opened', 'Opportunity', 'Stage', 'Status', 'Value'], rows: (await q(`select ${day('o.created_at')}::text d, o.name, o.stage_key, o.status, o.value_cents v from crm_opportunities o
        left join crm_contacts c on c.id = o.contact_id where o.business_id = $1 and ${opSource} = $4 and ${day('o.created_at')} between $2 and $3 order by o.created_at desc`, [biz, from, to, key]))
        .map(r => [r.d, r.name, r.stage_key, r.status, r.v == null ? '' : Number(r.v)]) };
    case 'profile_views': case 'product_views': case 'unique_visitors': {
      const kinds = key === 'profile_views' ? ['profile'] : key === 'product_views' ? ['listing'] : ['profile', 'listing'];
      if (key === 'unique_visitors') return { columns: ['Date', 'Visitors'], rows: (await q(`select day::text d, count(distinct visitor_day_hash)::int n from page_views
        where business_id = $1 and kind = any($4) and day between $2 and $3 group by day order by day desc`, [biz, from, to, kinds])).map(r => [r.d, r.n]) };
      return { columns: ['Date', key === 'profile_views' ? 'Page' : 'Product or service', 'Views'], rows: (await q(`select v.day::text d, coalesce(l.name, 'Member page') n, count(*)::int c from page_views v
        left join listings l on v.kind = 'listing' and l.id = v.ref_id where v.business_id = $1 and v.kind = any($4) and v.day between $2 and $3 group by 1, 2 order by 1 desc, 2`, [biz, from, to, kinds])).map(r => [r.d, r.n, r.c]) };
    }
    case 'inquiries':
      return { columns: ['Received', 'From', 'About', 'Kind'], rows: (await q(`select * from (
        select i.created_at at, ${name('fb.display_name')} f, coalesce(l.name, '') a, 'Member inquiry' k from listing_inquiries i left join businesses fb on fb.id = i.from_business_id left join listings l on l.id = i.listing_id
          where i.business_id = $1 and ${day('i.created_at')} between $2 and $3
        union all select g.created_at, g.guest_name, coalesce(l.name, ''), 'Guest inquiry' from showcase_guest_inquiries g left join listings l on l.id = g.listing_id where g.business_id = $1 and ${day('g.created_at')} between $2 and $3
        union all select p.created_at, p.guest_name, case when p.page = 'spotlight' then 'Spotlight page' when p.page = 'sponsor' then 'Sponsor page' else 'Member page' end, case when p.via = 'qr' then 'QR code question' else 'Page question' end
          from page_inquiries p where p.business_id = $1 and ${day('p.created_at')} between $2 and $3) x order by at desc`, [biz, from, to]))
        .map(r => [new Date(r.at).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }), r.f, r.a, r.k]) };
    case 'website_clicks':
      return { columns: ['Date', 'Link', 'Destination', 'Clicks'], rows: (await q(`select ${day('c.at')}::text d, l.code, l.destination_url u, count(*)::int n from link_clicks c join tracked_links l on l.id = c.link_id
        where l.business_id = $1 and not c.is_bot and ${day('c.at')} between $2 and $3 group by 1, 2, 3 order by 1 desc, 2`, [biz, from, to])).map(r => [r.d, r.code, r.u, r.n]) };
    case 'event_registrations': case 'event_attendance': {
      const col = key === 'event_attendance' ? 'r.checked_in_at' : 'r.created_at';
      const extra = key === 'event_attendance' ? 'r.checked_in_at is not null' : `r.status = 'confirmed'`;
      return { columns: ['Date', 'Event', 'People'], rows: (await q(`select ${day(col)}::text d, e.title, sum(r.quantity)::int n from event_registrations r join events e on e.id = r.event_id
        where e.organizer_business_id = $1 and ${extra} and ${day(col)} between $2 and $3 group by 1, 2 order by 1 desc, 2`, [biz, from, to])).map(r => [r.d, r.title, r.n]) };
    }
    case 'crm_leads':
      // RR-95 (S25-0501): each lead keeps its original source and shows what it became.
      return { columns: ['Added', 'Contact', 'Source', 'Source detail', 'Result', 'Won value'], rows: (await q(`select ${day('c.created_at')}::text d, trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')) n, c.source s, coalesce(c.source_detail, '') sd,
          (select case when bool_or(o.status = 'won') then 'Won' when bool_or(o.status = 'open') then 'Open opportunity' when bool_or(o.status = 'lost') then 'Lost' end from crm_opportunities o where o.contact_id = c.id) r,
          (select sum(o.value_cents) from crm_opportunities o where o.contact_id = c.id and o.status = 'won')::bigint v
        from crm_contacts c where c.business_id = $1 and c.merged_into is null and ${day('c.created_at')} between $2 and $3 order by c.created_at desc limit 2000`, [biz, from, to]))
        .map(r => [r.d, r.n, LEAD_SOURCE_LABEL[r.s] ?? r.s, r.sd, r.r ?? 'No opportunity yet', r.v == null ? '' : Number(r.v)]) };
    case 'qualified_opportunities':
      return { columns: ['Opened', 'Opportunity', 'Stage', 'Status', 'Value'], rows: (await q(`select ${day('o.created_at')}::text d, o.name, o.stage_key, o.status, o.value_cents v from crm_opportunities o
        where o.business_id = $1 and ${day('o.created_at')} between $2 and $3 and (o.status = 'won' or (o.status = 'open' and coalesce(o.probability, 0) >= 40)) order by o.created_at desc`, [biz, from, to]))
        .map(r => [r.d, r.name, r.stage_key, r.status, r.v == null ? '' : Number(r.v)]) };
    case 'story_video_views': case 'video_completion':
      return { columns: ['Date', 'Plays', 'Watched to the end'], rows: (await q(`select day::text d, count(*) filter (where kind = 'story_video')::int p, count(*) filter (where kind = 'story_video_complete')::int c from page_views
        where business_id = $1 and kind in ('story_video', 'story_video_complete') and day between $2 and $3 group by day order by day desc`, [biz, from, to])).map(r => [r.d, r.p, r.c]) };
    case 'post_impressions':
      return { columns: ['Date', 'Post', 'Impressions'], rows: (await q(`select v.day::text d, left(p.body, 80) b, count(*)::int n from page_views v join posts p on p.id = v.ref_id
        where v.business_id = $1 and v.kind = 'post' and v.day between $2 and $3 group by 1, 2, p.id order by 1 desc, 3 desc`, [biz, from, to])).map(r => [r.d, r.b, r.n]) };
    case 'membership_activity':
      return { columns: ['Date', 'Activity', 'Person', 'Detail'], rows: (await q(`select d::text d, kind, coalesce(person, '') person, coalesce(detail, '') detail from app.membership_activity($1, $2, $3) order by d desc, kind, person`,
        [biz, from, to])).map(r => [r.d, ACTIVITY_LABEL[r.kind] ?? r.kind, r.person, r.detail]) };
    case 'post_engagement':
      return { columns: ['Date', 'Post', 'Reactions', 'Comments'], rows: (await q(`select d::text d, left(p.body, 80) b, sum(r)::int r, sum(c)::int c from (
        select ${day('x.created_at')} d, x.post_id, 1 r, 0 c from reactions x union all select ${day('y.created_at')}, y.post_id, 0, 1 from comments y where y.status = 'published') e
        join posts p on p.id = e.post_id where p.business_id = $1 and p.deleted_at is null and e.d between $2 and $3 group by 1, 2, p.id order by 1 desc, 2`, [biz, from, to])).map(r => [r.d, r.b, r.r, r.c]) };
  }
  return { columns: [], rows: [] };
}

export async function revenueMetrics(t: Tx, biz: string, range: { period: string; label: string; from: string; to: string }) {
  const one = async (sql: string, p: unknown[]) => (await t.query(sql, p)).rows[0] ?? {};
  const { from, to } = range;
  const rec = await one(`select coalesce(sum(amount_cents),0)::bigint a, count(*)::int c from revenue_reports where business_id = $1 and earned_on between $2 and $3`, [biz, from, to]);
  const given = await one('select * from app.revenue_given_range($1,$2,$3)', [biz, from, to]);
  const recurring = await one(`select count(*)::int n from (select from_business_id from revenue_reports where business_id = $1 and earned_on between $2 and $3
    group by 1 having count(distinct date_trunc('month', earned_on)) >= 2) x`, [biz, from, to]);
  const pending = await one(`select count(*)::int n, coalesce(sum(value_cents),0)::bigint v from crm_opportunities where business_id = $1 and status = 'open'`, [biz]);
  const refIn = await one(`select count(*)::int n, count(*) filter (where stage = any($4))::int q, count(*) filter (where stage = any($5))::int conv from referrals
    where receiving_business_id = $1 and ${day('created_at')} between $2 and $3`, [biz, from, to, QUALIFIED, CONVERTED]);
  const refOut = await one(`select count(*)::int n from referrals where referring_business_id = $1 and ${day('created_at')} between $2 and $3`, [biz, from, to]);
  const fol = await one(`select count(*)::int n from follows where target_type = 'business' and target_id = $1 and ${day('created_at')} between $2 and $3`, [biz, from, to]);
  const acc = await one(`select count(*)::int n from intro_requests where (business_id = $1 or target_business_id = $1) and status = 'accepted' and ${day('updated_at')} between $2 and $3`, [biz, from, to]);
  const intro = await one(`select count(*)::int n from intro_requests where $1 in (business_id, target_business_id, connector_business_id) and status in ('introduced','accepted') and ${day('created_at')} between $2 and $3`, [biz, from, to]);
  const opp = await one(`select count(*) filter (where status = 'won')::int w, count(*)::int c from crm_opportunities where business_id = $1 and status in ('won','lost')
    and ${day('coalesce(won_at, lost_at)')} between $2 and $3`, [biz, from, to]);
  const src = (await t.query(`select ${opSource} s, count(*)::int n from crm_opportunities o left join crm_contacts c on c.id = o.contact_id
    where o.business_id = $1 and ${day('o.created_at')} between $2 and $3 and ${opSource} = any($4) group by 1`, [biz, from, to, SOURCED.map(s => s[0])])).rows;
  const pv = await one(`select count(*) filter (where kind = 'profile')::int p, count(*) filter (where kind = 'listing')::int l from page_views where business_id = $1 and day between $2 and $3`, [biz, from, to]);
  const uv = await one(`select coalesce(sum(n), 0)::int n from (select count(distinct visitor_day_hash) n from page_views where business_id = $1 and kind in ('profile', 'listing') and day between $2 and $3 group by day) x`, [biz, from, to]);
  const media = await one(`select count(*) filter (where kind = 'story_video')::int p, count(*) filter (where kind = 'story_video_complete')::int c, count(*) filter (where kind = 'post')::int i
    from page_views where business_id = $1 and day between $2 and $3`, [biz, from, to]);
  const act = (await t.query(`select kind, count(*)::int n from app.membership_activity($1, $2, $3) group by kind`, [biz, from, to])).rows as { kind: string; n: number }[];
  const actTotal = act.reduce((s2, r) => s2 + r.n, 0);
  const actDetail = Object.entries(ACTIVITY_COUNT).map(([k, w]) => [w, act.find(r => r.kind === k)?.n ?? 0] as const).filter(x => x[1] > 0).map(([w, n]) => `${n} ${n === 1 ? w[0] : w[1]}`).join(', ');
  const inq = await one(`select (select count(*) from listing_inquiries where business_id = $1 and ${day('created_at')} between $2 and $3)::int m,
    (select count(*) from showcase_guest_inquiries where business_id = $1 and ${day('created_at')} between $2 and $3)::int g,
    (select count(*) from page_inquiries where business_id = $1 and ${day('created_at')} between $2 and $3)::int p`, [biz, from, to]);
  const clk = await one(`select count(*)::int n from link_clicks c join tracked_links l on l.id = c.link_id where l.business_id = $1 and not c.is_bot and ${day('c.at')} between $2 and $3`, [biz, from, to]);
  const ev = await one(`select coalesce(sum(r.quantity) filter (where r.status = 'confirmed' and ${day('r.created_at')} between $2 and $3), 0)::int reg,
    coalesce(sum(r.quantity) filter (where r.checked_in_at is not null and ${day('r.checked_in_at')} between $2 and $3), 0)::int att
    from event_registrations r join events e on e.id = r.event_id where e.organizer_business_id = $1`, [biz, from, to]);
  const leads = await one(`select count(*)::int n from crm_contacts where business_id = $1 and merged_into is null and ${day('created_at')} between $2 and $3`, [biz, from, to]);
  const qopp = await one(`select count(*)::int n from crm_opportunities where business_id = $1 and ${day('created_at')} between $2 and $3 and (status = 'won' or (status = 'open' and coalesce(probability, 0) >= 40))`, [biz, from, to]);
  const eng = await one(`select (select count(*) from reactions x join posts p on p.id = x.post_id where p.business_id = $1 and p.deleted_at is null and ${day('x.created_at')} between $2 and $3)::int r,
    (select count(*) from comments y join posts p on p.id = y.post_id where p.business_id = $1 and p.deleted_at is null and y.status = 'published' and ${day('y.created_at')} between $2 and $3)::int c`, [biz, from, to]);
  const received = Number(rec.a), completed = rec.c;
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);
  const m = (key: string, group: Metric['group'], label: string, value: number | null, format: Fmt, detail?: string): Metric => ({ key, group, label, value, format, definition: DEFINITIONS[key]!, ...(detail ? { detail } : {}) });
  const metrics: Metric[] = [
    m('received', 'financial', 'Total business received', received, 'money'),
    m('given', 'financial', 'Total business generated for other members', Number(given.amount_cents ?? 0), 'money', `${plural(Number(given.reports ?? 0), 'report', 'reports')} from ${plural(Number(given.businesses ?? 0), 'member business', 'member businesses')}`),
    m('completed', 'financial', 'Completed transactions', completed, 'count'),
    m('average', 'financial', 'Average transaction value', completed ? Math.round(received / completed) : null, 'money'),
    m('recurring', 'financial', 'Recurring business', recurring.n, 'count'),
    m('pending', 'financial', 'Pending opportunities', pending.n, 'count', `${(Number(pending.v) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })} open value`),
    m('outstanding', 'financial', 'Outstanding invoices', null, 'money'),
    m('refunded', 'financial', 'Refunded transactions', null, 'count'),
    m('referrals_received', 'networking', 'Business referrals received', refIn.n, 'count'),
    m('referrals_provided', 'networking', 'Business referrals provided', refOut.n, 'count'),
    m('connections', 'networking', 'New business connections', fol.n + acc.n, 'count', `${fol.n} new followers, ${acc.n} accepted introductions`),
    m('qualified', 'networking', 'Qualified leads', refIn.q, 'count'),
    m('introductions', 'networking', 'Business introductions', intro.n, 'count'),
    m('referral_conversion', 'networking', 'Referral conversion rate', pct(refIn.conv, refIn.n), 'percent', `${refIn.conv} of ${refIn.n} referrals`),
    m('opportunity_conversion', 'networking', 'Opportunity conversion rate', pct(opp.w, opp.c), 'percent', `${opp.w} won of ${opp.c} closed`),
    ...SOURCED.map(([k, label]) => m(k, 'networking', label, src.find((r: any) => r.s === k)?.n ?? 0, 'count')),
    m('profile_views', 'activity', 'Profile views', pv.p, 'count'),
    m('unique_visitors', 'activity', 'Unique visitors', uv.n, 'count'),
    m('product_views', 'activity', 'Product and service views', pv.l, 'count'),
    m('inquiries', 'activity', 'Service inquiries', inq.m + inq.g + inq.p, 'count', `${inq.m} from members, ${inq.g} from guests, ${inq.p} from your pages`),
    m('website_clicks', 'activity', 'Website clicks', clk.n, 'count'),
    m('event_registrations', 'activity', 'Event registrations', ev.reg, 'count'),
    m('event_attendance', 'activity', 'Event attendance', ev.att, 'count'),
    m('crm_leads', 'activity', 'CRM leads', leads.n, 'count'),
    m('qualified_opportunities', 'activity', 'Qualified opportunities', qopp.n, 'count'),
    m('post_engagement', 'activity', 'Social media engagement', eng.r + eng.c, 'count', `${eng.r} reactions, ${eng.c} comments`),
    m('story_video_views', 'activity', 'Story video views', media.p, 'count'),
    m('video_completion', 'activity', 'Video completion rate', pct(media.c, media.p), 'percent', `${media.c} of ${media.p} plays watched to the end`),
    m('post_impressions', 'activity', 'Post impressions', media.i, 'count'),
    m('membership_activity', 'activity', 'Membership activity', actTotal, 'count', actDetail || 'Nothing recorded in this period'),
  ];
  // Twelve months ending with the month the period ends in.
  const months = (await t.query(`select to_char(g, 'YYYY-MM') m, g::date s, (g + interval '1 month' - interval '1 day')::date e
    from generate_series(date_trunc('month', $1::date) - interval '11 months', date_trunc('month', $1::date), interval '1 month') g`, [to])).rows;
  const f0 = months[0].s, e0 = months[months.length - 1].e;
  const recM = (await t.query(`select to_char(earned_on, 'YYYY-MM') m, sum(amount_cents)::bigint a from revenue_reports where business_id = $1 and earned_on between $2 and $3 group by 1`, [biz, f0, e0])).rows;
  const givM = (await t.query(`select to_char(month, 'YYYY-MM') m, amount_cents a from app.revenue_given_months($1,$2,$3)`, [biz, f0, e0])).rows;
  const refM = (await t.query(`select to_char(${day('created_at')}, 'YYYY-MM') m, count(*)::int n from referrals where receiving_business_id = $1 and ${day('created_at')} between $2 and $3 group by 1`, [biz, f0, e0])).rows;
  const chart = months.map((x: any) => ({ month: x.m, receivedCents: Number(recM.find((r: any) => r.m === x.m)?.a ?? 0), givenCents: Number(givM.find((r: any) => r.m === x.m)?.a ?? 0), referralsReceived: refM.find((r: any) => r.m === x.m)?.n ?? 0 }));
  return { period: range, metrics, chart, periods: PERIODS.map(p => ({ key: p, label: PERIOD_LABEL[p] })),
    method: 'Dates use Central time. Weeks start on Monday. Revenue is what members reported, added up as entered; it is information only and is not matched, confirmed or audited. Contracts, retainers, invoices and refunds are not tracked. Views, visitors, video plays and post impressions count each visitor once a day and leave out search engines, link previews and your own people. Figures show zero when there are no records and Not available when a figure cannot be worked out.' };
}

// RR-95 (S25-0501): leads added inside the period grouped by their original source, with what they became since. A lead counts as converted
// when any opportunity opened for that contact is won; won value adds those opportunities' entered values.
export const LEAD_SOURCE_LABEL: Record<string, string> = { manual: 'Added by hand', import: 'Import', referral: 'Referral', event: 'Event', directory: 'Directory', storefront: 'Storefront',
  spotlight: 'Spotlight', social: 'Social', qr: 'QR code', matchmaker: 'Matchmaking', email_campaign: 'Email campaign', website: 'Website', bring_three: 'Bring Three',
  bid: 'Bid', grant: 'Grant', sponsor: 'Sponsor', other: 'Other' };
export async function leadSources(t: Tx, biz: string, from: string, to: string) {
  const rows = (await t.query(`select c.source, count(*)::int leads,
      count(*) filter (where exists (select 1 from crm_opportunities o where o.contact_id = c.id))::int opportunities,
      count(*) filter (where exists (select 1 from crm_opportunities o where o.contact_id = c.id and o.status = 'won'))::int won,
      coalesce(sum((select sum(o.value_cents) from crm_opportunities o where o.contact_id = c.id and o.status = 'won')), 0)::bigint won_value
    from crm_contacts c where c.business_id = $1 and c.merged_into is null and ${day('c.created_at')} between $2 and $3
    group by c.source order by leads desc, c.source`, [biz, from, to])).rows;
  return { sources: rows.map((r: any) => ({ source: r.source as string, label: LEAD_SOURCE_LABEL[r.source] ?? r.source, leads: r.leads, withOpportunity: r.opportunities, converted: r.won,
    wonValueCents: Number(r.won_value), conversionPercent: r.leads ? Math.round((r.won / r.leads) * 1000) / 10 : null })),
    definition: 'Leads are contacts added to your CRM inside the period, grouped by the source recorded when each was added. With an opportunity counts leads that have any CRM opportunity. Converted counts leads with a won opportunity, at any date up to today. Won value adds the values entered on those won opportunities. Conversion is converted divided by leads.' };
}

const cell = (v: string | number) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
export function toCsv(columns: string[], rows: (string | number)[][]) { return [columns, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'; }
