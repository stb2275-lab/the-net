import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';

export default async function PortalHome() {
  const { firstName, biz, me } = await portalContext('/portal');
  const [events, notes] = await Promise.all([api<{ events: any[] }>('/v1/events?mine=true&limit=3'), api<{ notifications: any[] }>('/v1/notifications?limit=8')]);
  const next = events.ok ? events.data.events[0] : null;
  return (
    <>
      <Title sub="Here is your week.">Good to see you, {firstName}</Title>
      <div className="grid g4" style={{ marginBottom: 20 }}>
        <Stat n="Not yet" label="Shares given" />
        <Stat n="Not yet" label="Members who featured you" gold />
        <Stat n={me.businesses.length} label="Businesses on your account" />
        <Stat n={biz?.membershipStatus ? biz.membershipStatus.replace(/_/g, ' ') : 'Applicant'} label="Membership" gold />
      </div>
      <div className="notice" style={{ marginBottom: 20 }}>Share counts and monthly pairings appear here once the Share Scoreboard and Collaboration Rooms are connected.</div>
      <div className="grid g2">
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
      </div>
      {!biz ? <div className="panel"><h2>Finish your application</h2><p className="muted">Your account has no business yet. Apply to add one.</p><Link className="btn btn-gold" href="/join">Apply for membership</Link></div> : null}
    </>
  );
}
