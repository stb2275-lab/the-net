import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { EndedExport } from '@/components/portal/EndedExport';
import { SponsorRenewalNotice } from '@/components/portal/SponsorAgreements';
import { WeeklyPromotion } from '@/components/portal/WeeklyPromotion';

const day = (v?: string | null) => (v ? new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }) : '');
const human = (s: string) => s.replace(/_/g, ' ');

function Panel({ id, title, href, link, children }: { id: string; title: string; href?: string; link?: string; children: React.ReactNode }) {
  return (
    <div className="panel" data-testid={`dash-${id}`}>
      <div className="row" style={{ borderBottom: 0, padding: 0 }}><h2>{title}</h2>{href ? <Link className="small" href={href}>{link ?? 'Open'}</Link> : null}</div>
      {children}
    </div>
  );
}
const Empty = ({ children }: { children: React.ReactNode }) => <p className="muted">{children}</p>;

function Side({ events, next, notes }: { events: any; next: any; notes: any }) {
  return (
    <>
          <div className="panel">
        <h2>Next event</h2>
        {!events.ok ? <ApiNotice error={events} /> : next ? (
          <div className="row"><div><b>{next.title}</b><div className="small muted">{dateParts(next.startsAt, next.timeZone).long} · {next.venueName ?? 'Online'}</div></div><span className="tag gold">Signed up</span></div>
        ) : <p className="muted">You are not signed up for an event yet. <Link href="/portal/events">See what is coming up</Link>.</p>}
      </div>
      <div className="panel">
        <h2>Notifications</h2>
        {!notes.ok ? <ApiNotice error={notes} /> : notes.data.notifications?.length ? notes.data.notifications.map((n: any) => (
          <div key={n.id} className="row"><div><b>{n.title}</b>{n.body ? <div className="small muted">{n.body}</div> : null}</div>{n.link ? <Link className="small" href={n.link}>Open</Link> : null}</div>
        )) : <p className="muted">Nothing new.</p>}
      </div>
    </>
  );
}

export default async function PortalHome() {
  const { firstName, biz, me } = await portalContext('/portal');
  const [events, notes, dash, week] = await Promise.all([
    api<{ events: any[] }>('/v1/events?mine=true&limit=3'),
    api<{ notifications: any[] }>('/v1/notifications?limit=8'),
    biz ? api<any>(`/v1/dashboard?businessId=${biz.id}`) : Promise.resolve(null),
    biz ? api<any>(`/v1/dashboard/weekly?businessId=${biz.id}`) : Promise.resolve(null),
  ]);
  // RR-117 (C21-0134): the getting started checklist, worked out from the member's own records.
  const gs = biz ? await api<{ done: number; total: number; percent: number; steps: any[] }>(`/v1/onboarding/checklist?businessId=${biz.id}`) : null;
  // RR-126 (S25-0569): a member in the dues grace period sees when dues were due and the last day of the grace period.
  const ms = biz ? await api<{ membership: any }>(`/v1/membership/status?businessId=${biz.id}`) : null;
  const grace = ms?.ok ? ms.data.membership?.grace ?? null : null;
  const next = events.ok ? events.data.events[0] : null;
  const d = dash?.ok ? dash.data : null;
  const w = week?.ok ? week.data : null;
  return (
    <>
      <Title sub="Here is your day on THE NET.">Good to see you, {firstName}</Title>
      <EndedExport />
      {biz ? <SponsorRenewalNotice businessId={biz.id} /> : null}
      <WeeklyPromotion />
      {grace ? <div className="notice" data-testid="dues-grace-notice" style={{ marginBottom: 20 }}>Your dues have been past due since {dateParts(grace.pastDueSince + 'T12:00:00').full}. Your membership stays in good standing through the grace period, which ends {dateParts(grace.lastDay + 'T12:00:00').full}. <Link href="/portal/settings?tab=membership">Membership</Link></div> : null}
      <div className="grid g4" style={{ marginBottom: 20 }} data-testid="dash-counts">
        <Stat n={d ? d.counts.unreadMessages : 0} label="Unread messages" />
        <Stat n={d ? d.counts.referralsAwaiting : 0} label="Referrals waiting on you" gold />
        <Stat n={d ? d.counts.outstandingTasks : 0} label="Outstanding tasks" />
        <Stat n={biz?.membershipStatus ? human(biz.membershipStatus) : 'Applicant'} label="Membership" gold />
        <Stat n={d ? d.counts.sharesGiven : 0} label="Shares given" />
        <Stat n={d ? d.counts.featuredBy : 0} label="Members who featured you" gold />
        <Stat n={d ? d.counts.newInquiries : 0} label="New storefront inquiries" />
        <Stat n={me.businesses.length} label="Businesses on your account" gold />
      </div>
      {dash && !dash.ok ? <ApiNotice error={dash} /> : null}
      {gs && gs.ok && gs.data.done < gs.data.total ? <Panel id="getting-started" title="Getting started">
        <p><b>{gs.data.done} of {gs.data.total} done ({gs.data.percent}%)</b></p>
        {gs.data.steps.map((x: any) => <div key={x.key} className="row" data-testid={`gs-${x.key}`}><span>{x.label}</span>{x.done ? <span className="tag gold">Done</span> : <Link className="small" href={x.href}>Do this</Link>}</div>)}
      </Panel> : null}
      {!biz ? <div className="panel"><h2>Finish your application</h2><p className="muted">Your account has no business yet. Apply to add one.</p><Link className="btn btn-gold" href="/join">Apply for membership</Link></div> : null}

      {d ? (
        <div className="grid g2">
          <Panel id="matches" title="New business matches" href="/portal/introductions" link="Introductions">
            {d.matches.length ? d.matches.map((m: any) => (
              <div key={m.businessId} className="row"><div><b>{m.name}</b><div className="small muted">{[m.industry, m.city].filter(Boolean).join(' · ')} · {m.why}</div></div>
                <div className="btns"><Link className="small" href={`/portal/introductions?tab=ask&to=${m.businessId}`}>Ask for an introduction</Link>{m.slug ? <Link className="small" href={`/m/${m.slug}`}>View</Link> : null}</div></div>
            )) : <Empty>{d.member ? 'No new members in your industry or city right now.' : d.note}</Empty>}
          </Panel>

          <Panel id="messages" title="Messages" href="/portal/messages" link="Open messages">
            <p>{d.counts.unreadMessages ? <><b>{d.counts.unreadMessages}</b> unread {d.counts.unreadMessages === 1 ? 'message' : 'messages'}.</> : <span className="muted">You are all caught up.</span>}</p>
          </Panel>

          <Panel id="referrals" title="Pending referrals" href="/portal/referrals" link="All referrals">
            {d.referrals.length ? d.referrals.map((r: any) => (
              <div key={r.id} className="row"><div><b>{r.incoming ? `From ${r.other}` : `To ${r.other}`}</b><div className="small muted">{r.summary}</div></div>
                <span className={`tag${r.needsYou ? ' gold' : ''}`}>{r.needsYou ? 'Needs your answer' : human(r.stage)}</span></div>
            )) : <Empty>No open referrals.</Empty>}
          </Panel>

          <Panel id="tasks" title="Outstanding tasks" href="/portal/crm" link="CRM">
            {d.tasks.length ? d.tasks.map((k: any) => (
              <div key={k.id} className="row"><div><b>{k.title}</b><div className="small muted">{k.kind === 'grant' ? `Grant: ${k.project}` : 'CRM task'}{k.dueAt || k.dueOn ? ` · due ${day(k.dueAt ?? k.dueOn)}` : ''}</div></div>
                {k.overdue ? <span className="tag">Overdue</span> : k.kind === 'grant' ? <Link className="small" href={`/portal/grants?id=${k.projectId}&tab=overview`}>Open</Link> : null}</div>
            )) : <Empty>No open tasks.</Empty>}
          </Panel>

          <Panel id="grants" title="Grant opportunities" href="/portal/grants" link="Grant Agent">
            {d.grants.length ? d.grants.map((g: any) => (
              <div key={g.id} className="row"><div><b>{g.title}</b><div className="small muted">{[g.issuer, g.closeDate ? `closes ${day(g.closeDate)}` : null].filter(Boolean).join(' · ')}</div></div>{g.url ? <a className="small" href={g.url} target="_blank" rel="noreferrer">Source</a> : null}</div>
            )) : <Empty>No saved grant opportunities yet.</Empty>}
            {d.grantFeeds.length ? <p className="small muted">{d.grantFeeds.reduce((s: number, f: any) => s + f.records, 0)} records loaded from grant feeds this week.</p> : null}
          </Panel>

          <Panel id="contracts" title="Contract opportunities" href="/portal/bids" link="Bids">
            {d.contracts.length ? d.contracts.map((c: any) => (
              <div key={c.id} className="row"><div><b>{c.title}</b><div className="small muted">{c.agency}{c.dueAt ? ` · due ${day(c.dueAt)}` : ''}</div></div><span className="tag">{human(c.status)}</span></div>
            )) : <Empty>No open contract opportunities on your bid list.</Empty>}
          </Panel>

          <Panel id="lessons" title="Recommended lessons" href="/portal/classroom" link="Classroom">
            {d.lessons.length ? d.lessons.map((l: any) => (
              <div key={l.courseId} className="row"><div><b>{l.nextLesson}</b><div className="small muted">{l.course} · {l.done} of {l.total} done · {l.why}</div></div></div>
            )) : <Empty>No lessons waiting.</Empty>}
          </Panel>

          <Panel id="announcements" title="Announcements" href="/portal/feed" link="Feed">
            {d.announcements.length ? d.announcements.map((p: any) => (
              <div key={p.id} className="row"><div><b>{p.author}</b><div className="small muted">{p.text}</div></div><span className="small muted">{day(p.publishedAt)}</span></div>
            )) : <Empty>No announcements in the last 30 days.</Empty>}
          </Panel>

          <Panel id="collaboration" title="Social media collaboration requests" href="/portal/feed" link="Feed">
            {d.collaboration.length ? d.collaboration.map((p: any) => (
              <div key={p.id} className="row"><div><b>{p.author}</b><div className="small muted">{p.text}</div></div><span className="small muted">{day(p.publishedAt)}</span></div>
            )) : <Empty>No collaboration requests from other members in the last 30 days.</Empty>}
          </Panel>

          <Panel id="marketplace" title="Member marketplace activity" href="/portal/network?tab=wanted" link="Business Exchange">
            {d.marketplace.inquiries.map((i: any) => (
              <div key={i.id} className="row"><div><b>Inquiry on {i.listing}</b><div className="small muted">From {i.from} · {day(i.at)}</div></div><Link className="small" href="/portal/inquiries">Answer</Link></div>
            ))}
            {d.marketplace.exchange.map((e: any) => (
              <div key={e.id} className="row"><div><b>{e.title}</b><div className="small muted">{e.business} · {human(e.kind)} · {day(e.at)}</div></div></div>
            ))}
            {d.marketplace.responses ? <p className="small">{d.marketplace.responses} new {d.marketplace.responses === 1 ? 'response' : 'responses'} to your exchange posts.</p> : null}
            {!d.marketplace.inquiries.length && !d.marketplace.exchange.length && !d.marketplace.responses ? <Empty>No new marketplace activity.</Empty> : null}
          </Panel>

          <Side events={events} next={next} notes={notes} />
        </div>
      ) : <div className="grid g2"><Side events={events} next={next} notes={notes} /></div>}

      {w ? (
        <div className="panel" data-testid="dash-weekly" style={{ marginTop: 20 }}>
          <h2>Weekly business development report</h2>
          <p className="small muted">{day(w.from)} to {day(w.to)}. {w.note}</p>
          <div className="grid g3">
            <div><h3>Engagement</h3>
              <div className="row"><span>Posts published</span><b>{w.engagement.postsPublished}</b></div>
              <div className="row"><span>Reactions received</span><b>{w.engagement.reactionsReceived}</b></div>
              <div className="row"><span>Comments received</span><b>{w.engagement.commentsReceived}</b></div>
              <div className="row"><span>Shares given</span><b>{w.engagement.sharesGiven}</b></div>
              <div className="row"><span>Times members shared you</span><b>{w.engagement.sharesReceived}</b></div>
            </div>
            <div><h3>Introductions</h3>
              <div className="row"><span>Introductions you asked for</span><b>{w.introductions.requested}</b></div>
              <div className="row"><span>Members asking to meet you</span><b>{w.introductions.receivedAsTarget}</b></div>
              <div className="row"><span>Asked to connect others</span><b>{w.introductions.askedToConnect}</b></div>
              <div className="row"><span>One to ones set up</span><b>{w.introductions.oneToOnesScheduled}</b></div>
              <div className="row"><span>One to ones held</span><b>{w.introductions.oneToOnesHeld}</b></div>
            </div>
            <div><h3>Opportunities</h3>
              <div className="row"><span>Referrals sent</span><b>{w.opportunities.referralsSent}</b></div>
              <div className="row"><span>Referrals received</span><b>{w.opportunities.referralsReceived}</b></div>
              <div className="row"><span>Storefront inquiries</span><b>{w.opportunities.storefrontInquiries}</b></div>
              <div className="row"><span>Exchange responses</span><b>{w.opportunities.exchangeResponses}</b></div>
              <div className="row"><span>Grant opportunities saved</span><b>{w.opportunities.grantOpportunitiesSaved}</b></div>
              <div className="row"><span>Contract opportunities added</span><b>{w.opportunities.contractOpportunitiesAdded}</b></div>
              <div className="row"><span>Member-to-Member Revenue reported</span><b>{money(w.opportunities.revenueReported)}</b></div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
