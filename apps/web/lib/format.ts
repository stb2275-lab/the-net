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
export const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
