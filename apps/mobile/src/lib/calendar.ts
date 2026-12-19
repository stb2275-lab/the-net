// Calendar periods in Central time for the events day, week and month views, the same periods the website's
// portal Events calendar uses (apps/web/app/portal/events/calendar.tsx). Days are YYYY-MM-DD strings. Pure, so unit tested.
// No imports, so the unit tests load it directly in Node.
const TZ = 'America/Chicago';

export type CalView = 'day' | 'week' | 'month';
export const validDay = (d?: string | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'));
export function addDays(d: string, n: number) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
const monthFirst = (d: string) => d.slice(0, 7) + '-01';
export function shiftMonth(d: string, delta: number) { const x = new Date(monthFirst(d) + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + delta); return x.toISOString().slice(0, 10); }
export const weekDay = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
/** The Central calendar day an instant falls on. */
export const centralDay = (at: Date | string = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(typeof at === 'string' ? new Date(at) : at);
/** Central midnight of a day as an ISO instant, daylight saving included. */
export function centralMidnight(d: string) {
  const guess = new Date(d + 'T00:00:00Z');
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(guess).map(x => [x.type, x.value]));
  const asCentral = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(guess.getTime() + (guess.getTime() - asCentral)).toISOString();
}

/** The period shown for a view around a day: first day, the day after the last, the previous period's first day, and the API query range. */
export function period(view: CalView, day: string) {
  const start = view === 'day' ? day : view === 'week' ? addDays(day, -weekDay(day)) : monthFirst(day);
  const end = view === 'day' ? addDays(start, 1) : view === 'week' ? addDays(start, 7) : shiftMonth(start, 1);
  const prev = view === 'month' ? shiftMonth(start, -1) : addDays(start, view === 'week' ? -7 : -1);
  const from = centralMidnight(start);
  const to = new Date(Date.parse(centralMidnight(end)) - 1).toISOString();
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 864e5);
  return { start, end, prev, from, to, days };
}

/** Events that fall on a Central day: starting on or before it and ending after its start. */
export function onDay<E extends { startsAt: string; endsAt: string }>(events: E[], d: string) {
  return events.filter(e => centralDay(e.startsAt) <= d && centralDay(new Date(Date.parse(e.endsAt) - 1)) >= d);
}
