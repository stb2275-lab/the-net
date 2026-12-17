import { NextResponse } from 'next/server';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// A member's tracked share link. The API counts the click and gives the approved destination; a withdrawn item's link goes nowhere.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (/^[A-Za-z0-9_-]{16}$/.test(token)) {
    const r = await fetch(`${BASE}/v1/share-kit/go/${token}`, { headers: { 'x-thenet-association': ASSOC }, cache: 'no-store' });
    if (r.ok) { const { url } = await r.json() as { url: string }; if (/^https:\/\//.test(url)) return NextResponse.redirect(url, 302); }
  }
  return new NextResponse('<!doctype html><title>Link not active</title><p>This shared link is no longer active.</p><p><a href="/">THE NET</a></p>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
}
