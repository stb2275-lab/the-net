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

export function todayIso(now = new Date(), timeZone = 'America/Chicago') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export type NetworkTally = { amountCents: number | null; reports: number; businesses: number; shownFrom: number };
/** The home tally is shown only once enough businesses have reported, the same rule the website uses. */
export function tallyVisible(n: NetworkTally | null | undefined) {
  return !!n && n.amountCents != null && n.businesses >= n.shownFrom;
}
