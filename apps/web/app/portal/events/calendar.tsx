import Link from 'next/link';
import { api } from '@/lib/api';
import { addDays, centralDay, centralToIso, validDay } from '@/lib/central-time';
import { dateParts } from '@/lib/format';
import { Tag, human } from '@/components/portal/Kit';
import { ApiNotice } from '@/components/Bits';

// RR-68 (V8 events calendar views): day, week and month views of published events in Central time. The list view stays the default.
const BASE = '/portal/events?tab=calendar';
const monthFirst = (d: string) => d.slice(0, 7) + '-01';
function shiftMonth(d: string, delta: number) { const x = new Date(monthFirst(d) + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + delta); return x.toISOString().slice(0, 10); }
const weekDay = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
const labelDay = (d: string) => new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
type Ev = { id: string; title: string; startsAt: string; endsAt: string; kind: string; status: string; venueName: string | null; organizerName: string | null; spotsLeft: number | null };

export async function EventCalendar({ view, date, mine }: { view: 'day' | 'week' | 'month'; date?: string; mine?: string }) {
  const day = validDay(date) ? date : centralDay();
  const start = view === 'day' ? day : view === 'week' ? addDays(day, -weekDay(day)) : monthFirst(day);
  const end = view === 'day' ? addDays(start, 1) : view === 'week' ? addDays(start, 7) : shiftMonth(start, 1);
  const prev = view === 'month' ? shiftMonth(start, -1) : addDays(start, view === 'week' ? -7 : -1);
  const href = (d: string, v: string = view, m = mine) => `${BASE}&view=${v}&date=${d}${m === 'yes' ? '&mine=yes' : ''}`;
  const q = new URLSearchParams({ from: centralToIso(start), to: new Date(Date.parse(centralToIso(end)) - 1).toISOString(), limit: '100' });
  if (mine === 'yes') q.set('mine', 'true');
  const r = await api<{ events: Ev[] }>('/v1/events?' + q);
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 864e5);
  const title = view === 'month' ? new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(start + 'T00:00:00Z'))
    : view === 'day' ? labelDay(start) : `${labelDay(start)} to ${labelDay(addDays(end, -1))}`;
  const on = (d: string) => r.ok ? r.data.events.filter(e => centralDay(new Date(e.startsAt)) <= d && centralDay(new Date(Date.parse(e.endsAt) - 1)) >= d) : [];
  return (
    <section data-testid="event-calendar">
      <div className="btns" style={{ justifyContent: 'space-between', alignItems: 'center', margin: '12px 0' }}>
        <Link className="btn btn-line" href={href(prev)}>Previous {view}</Link>
        <h2 data-testid="calendar-title">{title}</h2>
        <Link className="btn btn-line" href={href(end)}>Next {view}</Link>
      </div>
      <div className="btns"><Link className="btn btn-quiet" href={href(centralDay())}>Today</Link>
        <Link className="btn btn-quiet" href={href(day, view, mine === 'yes' ? 'no' : 'yes')}>{mine === 'yes' ? 'Show all events' : 'Only events I signed up for'}</Link></div>
      <p className="small muted">Times are Central. Open an event for its details, sign up and calendar download.</p>
      {!r.ok ? <ApiNotice error={r} /> : view === 'month' ? (
        <div className="cal" role="grid" aria-label={title}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <div className="cal-h" key={d} role="columnheader">{d}</div>)}
          {Array.from({ length: weekDay(start) }, (_, i) => <div key={'b' + i} className="cal-d off" />)}
          {Array.from({ length: days }, (_, i) => { const d = addDays(start, i); return (
            <div key={d} className="cal-d" role="gridcell" data-day={d}><Link className="cal-n" aria-label={'Open ' + labelDay(d)} href={href(d, 'day')}>{i + 1}</Link>
              {on(d).map(e => <Link key={e.id} className="cal-i event" href={`/events/${e.id}`}>{e.status === 'canceled' ? 'Canceled · ' : ''}{dateParts(e.startsAt).time} · {e.title}</Link>)}</div>); })}
        </div>
      ) : Array.from({ length: days }, (_, i) => { const d = addDays(start, i); const rows = on(d); return (
        <article key={d} className="panel" data-day={d}><h3>{labelDay(d)}</h3>
          {rows.length ? rows.map(e => (
            <div key={e.id} className="row"><div><b>{e.title}</b> <Tag>{human(e.kind)}</Tag> {e.status === 'canceled' ? <Tag>Canceled</Tag> : null}
              <div className="small muted">{dateParts(e.startsAt).time} to {dateParts(e.endsAt).time} · {e.venueName ?? 'Online'}{e.organizerName ? ` · ${e.organizerName}` : ''}{e.spotsLeft != null ? ` · ${e.spotsLeft} spots left` : ''}</div>
              <a className="small" href={`/api/events/${e.id}/ics`}>Add to my calendar</a></div>
              <Link className="btn btn-line" href={`/events/${e.id}`}>Open</Link></div>)) : <p className="muted">No events.</p>}
        </article>); })}
      {r.ok && r.data.events.length === 100 ? <p className="small muted">Showing the first 100 events in this period. Use the day or week view for the rest.</p> : null}
    </section>
  );
}
