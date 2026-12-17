import { NextResponse } from 'next/server';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// A partner's referral link for an event. The API counts the click; the visitor lands on the event page with the link attached to registration.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (/^[A-Za-z0-9_-]{16}$/.test(token)) {
    const r = await fetch(`${BASE}/v1/event-partners/go/${token}`, { headers: { 'x-thenet-association': ASSOC }, cache: 'no-store' });
    if (r.ok) { const { eventId } = await r.json() as { eventId: string }; return NextResponse.redirect(new URL(`/events/${eventId}?ref=${token}`, req.url), 302); }
  }
  return new NextResponse('<!doctype html><title>Link not active</title><p>This event link is no longer active.</p><p><a href="/events">See events on THE NET</a></p>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
}
