import Link from 'next/link';
import { dateParts } from '@/lib/format';

export function EventRow({ e, highlight }: { e: any; highlight?: { name: string; slug: string } }) {
  const d = dateParts(e.startsAt, e.timeZone);
  return (
    <div className="event">
      <div className="date"><div className="m">{d.month}</div><div className="d">{d.day}</div></div>
      <div>
        <Link href={`/events/${e.id}`}><b>{e.title}</b></Link>
        <div className="small muted">{[e.venueName, d.time].filter(Boolean).join(' · ')}{e.organizerName ? ` · Hosted by ${e.organizerName}` : ''}</div>
        {highlight ? <div className="small"><span className="tag">Referral leader</span> <Link href={`/m/${highlight.slug}`}>{highlight.name}</Link></div> : null}
        {e.organizerSlug ? <Link className="small" href={`/like-this?kind=event&id=${e.id}`}>Find someone like this host</Link> : null}
      </div>
      {e.status === 'canceled' ? <span className="tag">Canceled</span> : <Link className="btn btn-dark" href={`/events/${e.id}`}>Sign up</Link>}
    </div>
  );
}
