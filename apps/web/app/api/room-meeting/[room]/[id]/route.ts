import { NextResponse } from 'next/server';
import { callApi } from '../../../grants/_lib';
// RR-130: downloads one collaboration room meeting as a calendar file (America/Chicago time) with the member's own session.
const ID = /^[0-9a-f-]{36}$/;
export async function GET(req: Request, { params }: { params: Promise<{ room: string; id: string }> }) {
  const { room, id } = await params;
  if (!ID.test(room) || !ID.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const r = await callApi(`/v1/spotlight/rooms/${room}/meetings/${id}/ics`);
  if (!r) return NextResponse.redirect(new URL('/login', req.url));
  if (!r.ok) return NextResponse.redirect(new URL(`/portal/rooms?id=${room}&err=${encodeURIComponent('The meeting could not be found.')}`, req.url));
  return new NextResponse(r.body, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': r.headers.get('content-disposition') ?? 'attachment; filename="room-meeting.ics"' } });
}
