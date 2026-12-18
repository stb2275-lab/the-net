// RFC 5545 calendar file for one event. Times are written in UTC so every calendar app shows the correct local time.
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\;');
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
function fold(line: string) {
  const out: string[] = []; let cur = '';
  for (const ch of line) { if (Buffer.byteLength(cur + ch) > 74) { out.push(cur); cur = ' ' + ch; } else cur += ch; }
  out.push(cur); return out.join('\r\n');
}
export function eventIcs(e: { id: string; title: string; description: string; startsAt: Date; endsAt: Date; location?: string | null; url: string; status: string; updatedAt: Date; organizer: string }) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//THE NET//Events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${e.id}@thenet-events`, `DTSTAMP:${utc(new Date())}`, `LAST-MODIFIED:${utc(e.updatedAt)}`, `DTSTART:${utc(e.startsAt)}`, `DTEND:${utc(e.endsAt)}`,
    `SUMMARY:${esc(e.title)}`, `DESCRIPTION:${esc(e.description.slice(0, 2000) + '\n\n' + e.url)}`, ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
    `URL:${e.url}`, `ORGANIZER;CN=${esc(e.organizer)}:noreply@invalid`, `STATUS:${e.status === 'canceled' ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR'];
  return lines.map(fold).join('\r\n') + '\r\n';
}

function parts(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o = Object.fromEntries(f.formatToParts(d).map(x => [x.type, x.value]));
  return { y: +o.year!, m: +o.month!, d: +o.day!, h: +o.hour!, mi: +o.minute!, s: +o.second! };
}
/** Converts a wall-clock time in a time zone to the UTC instant, handling daylight saving changes. */
export function zonedToUtc(y: number, m: number, d: number, h: number, mi: number, tz: string) {
  let guess = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(guess), tz);
    const diff = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Date.UTC(y, m - 1, d, h, mi);
    if (!diff) break; guess -= diff;
  }
  return new Date(guess);
}

/** Expands FREQ=DAILY|WEEKLY|MONTHLY with optional INTERVAL, COUNT and UNTIL=YYYYMMDD into start times that keep the same local wall-clock
 * time in the event's time zone. Capped at 52 occurrences and 18 months. Monthly dates that do not exist in a month (the 31st) are skipped. */
export function expandRecurrence(rule: string, first: Date, tz: string): Date[] {
  const p = Object.fromEntries(rule.split(';').filter(Boolean).map(x => x.split('=') as [string, string]));
  const freq = p.FREQ; const interval = Math.max(1, Number(p.INTERVAL ?? 1));
  const count = Math.min(52, Number(p.COUNT ?? 52));
  const until = p.UNTIL ? new Date(`${p.UNTIL.slice(0, 4)}-${p.UNTIL.slice(4, 6)}-${p.UNTIL.slice(6, 8)}T23:59:59Z`) : null;
  const cap = new Date(first.getTime() + 548 * 864e5);
  const l = parts(first, tz);
  const out: Date[] = [];
  for (let i = 0; out.length < count && i < 600; i++) {
    const base = new Date(Date.UTC(l.y, l.m - 1, l.d));
    if (freq === 'DAILY') base.setUTCDate(base.getUTCDate() + i * interval);
    else if (freq === 'WEEKLY') base.setUTCDate(base.getUTCDate() + i * 7 * interval);
    else if (freq === 'MONTHLY') { base.setUTCMonth(base.getUTCMonth() + i * interval); if (base.getUTCDate() !== l.d) continue; }
    else break;
    const d = zonedToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), l.h, l.mi, tz);
    if ((until && d > until) || d > cap) break;
    out.push(d);
  }
  return out;
}

// RR-114: an appointment as a calendar file in America/Chicago time (matching the member app). The time zone block follows the
// United States daylight saving rules in force since 2007.
const CHICAGO = ['BEGIN:VTIMEZONE', 'TZID:America/Chicago',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0600', 'TZOFFSETTO:-0500', 'TZNAME:CDT', 'DTSTART:20070311T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0600', 'TZNAME:CST', 'DTSTART:20071104T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD',
  'END:VTIMEZONE'];
const local = (d: Date) => { const p = parts(d, 'America/Chicago'); const z = (n: number) => String(n).padStart(2, '0'); return `${p.y}${z(p.m)}${z(p.d)}T${z(p.h)}${z(p.mi)}${z(p.s)}`; };
export function appointmentIcs(a: { id: string; title: string; startsAt: Date; durationMin: number; location?: string | null; videoUrl?: string | null; notes?: string | null; status: string; updatedAt: Date }) {
  const end = new Date(a.startsAt.getTime() + a.durationMin * 60000);
  const where = [a.location, a.videoUrl].filter(Boolean).join(' ');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//THE NET//CRM appointments//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...CHICAGO, 'BEGIN:VEVENT',
    `UID:${a.id}@thenet-crm`, `DTSTAMP:${utc(new Date())}`, `LAST-MODIFIED:${utc(a.updatedAt)}`,
    `DTSTART;TZID=America/Chicago:${local(a.startsAt)}`, `DTEND;TZID=America/Chicago:${local(end)}`, `SUMMARY:${esc(a.title)}`,
    ...(a.notes ? [`DESCRIPTION:${esc(a.notes)}`] : []), ...(where ? [`LOCATION:${esc(where)}`] : []), ...(a.videoUrl ? [`URL:${a.videoUrl}`] : []),
    `STATUS:${a.status === 'canceled' ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR'];
  return lines.map(fold).join('\r\n') + '\r\n';
}
