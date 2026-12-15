import Link from 'next/link';
import { dateParts } from '@/lib/format';

export function EventRow({ e }: { e: any }) {
  const d = dateParts(e.startsAt, e.timeZone);
  return (
    <div className="event">
      <div className="date"><div className="m">{d.month}</div><div className="d">{d.day}</div></div>
      <div>
        <b>{e.title}</b>
        <div className="small muted">{[e.venueName, d.time].filter(Boolean).join(' · ')}{e.organizerName ? ` · Hosted by ${e.organizerName}` : ''}</div>
      </div>
      {e.status === 'canceled' ? <span className="tag">Canceled</span> : <Link className="btn btn-dark" href={`/login?next=/portal/events`}>Sign up</Link>}
    </div>
  );
}
