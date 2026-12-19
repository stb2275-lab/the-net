// Central time helpers for calendar pages. Days are YYYY-MM-DD strings in America/Chicago.
const TZ = 'America/Chicago';
export const validDay = (d?: string): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'));
export function centralDay(at: Date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
export function addDays(d: string, n: number) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
/** Central midnight (or a Central local time YYYY-MM-DDTHH:mm) as an ISO instant. */
export function centralToIso(local: string) {
  const guess = new Date((local.length === 10 ? local + 'T00:00' : local) + 'Z');
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess);
  const g = (t: string) => Number(parts.find(p => p.type === t)?.value);
  const asCentral = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
  return new Date(guess.getTime() + (guess.getTime() - asCentral)).toISOString();
}

/** An ISO instant as a Central datetime-local value, YYYY-MM-DDTHH:mm. */
export function centralLocal(iso: string | Date) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso));
  const g = (t: string) => p.find(x => x.type === t)?.value ?? '00';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;
}
