// Pure helpers with no imports, so the unit tests can load them directly in Node.

export type Locale = 'en' | 'es';

export function money(cents: number | null | undefined, locale: Locale = 'en', currency = 'usd') {
  if (cents == null) return '';
  return new Intl.NumberFormat(locale === 'es' ? 'es-US' : 'en-US', { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
}

/** Parses a dollar amount typed by a member ("1,250.50", "$300") into whole cents. Returns null when it is not a positive amount. */
export function parseDollars(input: string): number | null {
  const s = input.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents > 0 ? cents : null;
}

export function monthLabel(month: string, locale: Locale = 'en') {
  return new Date(`${month.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString(locale === 'es' ? 'es-US' : 'en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function dateTime(iso: string, locale: Locale = 'en', timeZone = 'America/Chicago') {
  return new Date(iso).toLocaleString(locale === 'es' ? 'es-US' : 'en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone });
}

export function day(iso: string, locale: Locale = 'en') {
  return new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso).toLocaleDateString(locale === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** A day written out, such as December 31, 2027 (the website's long date). */
export function longDay(iso: string, locale: Locale = 'en') {
  return new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso).toLocaleDateString(locale === 'es' ? 'es-US' : 'en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

export function todayIso(now = new Date(), timeZone = 'America/Chicago') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export type NetworkTally = { amountCents: number | null; reports: number; businesses: number; shownFrom: number };
/** The home tally is shown only once enough businesses have reported, the same rule the website uses. */
export function tallyVisible(n: NetworkTally | null | undefined) {
  return !!n && n.amountCents != null && n.businesses >= n.shownFrom;
}

/** Turns a wall-clock date and time typed by a host ("2027-01-14", "18:30") in a time zone into an ISO string with that zone's
 *  offset, so the API stores the moment the host meant, daylight saving included. Returns null when the input is not a real date and time. */
export function zonedIso(date: string, time: string, timeZone = 'America/Chicago'): string | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim()); const tm = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!dm || !tm) return null;
  const [y, mo, d, h, mi] = [+dm[1], +dm[2], +dm[3], +tm[1], +tm[2]];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(wall);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  const offsetAt = (ms: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - ms) / 60000;
  };
  let off = offsetAt(wall); off = offsetAt(wall - off * 60000);
  const sign = off < 0 ? '-' : '+'; const a = Math.abs(off);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:00${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/** The wall-clock date ("2027-01-14") and time ("18:30") of a moment in a time zone, the reverse of zonedIso, for edit forms. */
export function zonedParts(iso: string | null | undefined, timeZone = 'America/Chicago'): { date: string; time: string } {
  if (!iso) return { date: '', time: '' };
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Website RR-194 (click test W-04, W-05): where an event is. The venue, else the street address, else the online word when it has a link; empty parts are left out. */
export const eventPlace = (e: { venueName?: string | null; address?: string | null; hasVirtualLink?: boolean }, online: string) => e.venueName || e.address || (e.hasVirtualLink ? online : '');
