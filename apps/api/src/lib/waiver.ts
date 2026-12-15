// Maintenance fee waiver dates (Master Build Prompts 15).
// The waiver starts on the production activation date, a local date in the association's billing time zone.
// The first billable date is the activation date plus the approved number of calendar months, using the last day of the
// target month when that month is shorter. Billing starts at local midnight on that date.

/** Adds calendar months to an ISO date (YYYY-MM-DD) with the month-end rule. */
export function addMonthsClamped(isoDate: string, months: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) throw new Error('date must be YYYY-MM-DD');
  if (!Number.isInteger(months) || months < 0) throw new Error('months must be a whole number of zero or more');
  const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
  const total = y * 12 + mo + months;
  const ty = Math.floor(total / 12), tm = total % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const day = Math.min(d, last);
  return `${String(ty).padStart(4, '0')}-${String(tm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The local date (YYYY-MM-DD) of an instant in a time zone. */
export function localDate(at: Date, timeZone: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const g = (t: string) => p.find(x => x.type === t)!.value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

/** True when a settlement at this instant falls on or after the first billable date in the association's time zone. */
export function isBillable(settledAt: Date, firstBillableDate: string | null, timeZone: string): boolean {
  if (!firstBillableDate) return false; // No accepted paid terms yet: hold billing.
  return localDate(settledAt, timeZone) >= firstBillableDate;
}
