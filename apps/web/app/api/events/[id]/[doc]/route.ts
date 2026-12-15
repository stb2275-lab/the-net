import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
const cell = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
// Calendar file for any member, and the RSVP list as CSV for the host, with the member's own session.
export async function GET(req: Request, { params }: { params: Promise<{ id: string; doc: string }> }) {
  const { id, doc } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !['attendees', 'ics'].includes(doc)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const token = (await cookies()).get('thenet_session')?.value;
  const headers: Record<string, string> = { 'x-thenet-association': ASSOC };
  if (token) headers.authorization = `Bearer ${token}`;
  if (doc === 'ics') {
    const r = await fetch(`${BASE}/v1/events/${id}/calendar.ics`, { headers });
    if (!r.ok) return NextResponse.redirect(new URL(`/portal/events?err=${encodeURIComponent('The calendar file is not available.')}`, req.url));
    return new NextResponse(r.body, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `attachment; filename="event-${id}.ics"` } });
  }
  if (!token) return NextResponse.redirect(new URL('/login', req.url));
  const r = await fetch(`${BASE}/v1/events/${id}/attendees`, { headers });
  if (!r.ok) return NextResponse.redirect(new URL(`/portal/events?id=${id}&err=${encodeURIComponent('Only the host can download the RSVP list.')}`, req.url));
  const { attendees } = await r.json() as { attendees: any[] };
  const rows = [['Name', 'Business', 'Status', 'Quantity', 'Waitlist position', 'Checked in', 'Follow-up consent', 'Email', 'Registered'],
    ...attendees.map(a => [a.name, a.business, a.status, a.quantity, a.waitlistPosition, a.checkedInAt, a.followupConsent ? 'yes' : 'no', a.followupConsent ? a.email : '', a.registeredAt])];
  return new NextResponse(rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n', { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="rsvp-${id}.csv"` } });
}
