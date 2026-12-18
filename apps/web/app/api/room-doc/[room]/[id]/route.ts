import { NextResponse } from 'next/server';
import { callApi } from '../../../grants/_lib';
// RR-144: downloads a room document with the member's own session; the API checks its SHA-256 before sending it.
const ID = /^[0-9a-f-]{36}$/;
export async function GET(req: Request, { params }: { params: Promise<{ room: string; id: string }> }) {
  const { room, id } = await params;
  if (!ID.test(room) || !ID.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const r = await callApi(`/v1/spotlight/rooms/${room}/documents/${id}`);
  if (!r) return NextResponse.redirect(new URL('/login', req.url));
  if (!r.ok) { const j = await r.json().catch(() => ({}));
    return NextResponse.redirect(new URL(`/portal/rooms?id=${room}&err=${encodeURIComponent(j.error === 'file_check_failed' ? j.message : 'The document could not be found.')}`, req.url)); }
  return new NextResponse(r.body, { headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream', 'content-disposition': r.headers.get('content-disposition') ?? 'attachment',
    'x-content-type-options': 'nosniff', ...(r.headers.get('x-sha256') ? { 'x-sha256': r.headers.get('x-sha256')! } : {}) } });
}
