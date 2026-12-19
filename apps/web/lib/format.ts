export const money = (cents: number, currency = 'usd') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
export const dateParts = (iso: string, tz = 'America/Chicago') => {
  const d = new Date(iso);
  return {
    month: new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: tz }).format(d).toUpperCase(),
    day: new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: tz }).format(d),
    time: new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(d),
    long: new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: tz }).format(d),
    full: new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: tz }).format(d),
  };
};
// Click test P4-W02/W04: a calendar date from a date column ("2027-01-18" or "2027-01-18T00:00:00.000Z") shown as that same day in Central time.
export const dayParts = (v: string) => dateParts(v.slice(0, 10) + 'T12:00:00');
export const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');

// Click test W-04/W-05: where an event is. The venue, else the street address, else Online when it has a link; never a blank between dots.
export const eventPlace = (e: { venueName?: string | null; address?: string | null; hasVirtualLink?: boolean }) =>
  e.venueName || e.address || (e.hasVirtualLink ? 'Online' : '');
export const dots = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');
// Click test W-09: "1 lesson", "2 lessons".
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
// Click test W-13: a storefront item kind as a word, not a code ("service" -> "Service").
export const kindLabel = (k: string | null | undefined) => (k ?? '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
// Click test W-08: "2027-02-01T00:00:00.000Z" or "2027-02" shown as "February 2027".
export const monthLabel = (v: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})/.exec(v ?? ''); if (!m) return v ?? '';
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
