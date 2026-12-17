import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// Sponsor agreements and 501(c)(3) documents, fetched with the member's own session. The API's row level security decides who may download each file.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const token = (await cookies()).get('thenet_session')?.value;
  if (!token) return NextResponse.redirect(new URL('/login?next=/portal/sponsors', req.url));
  const r = await fetch(`${BASE}/v1/sponsorship/documents/${id}/download`, { headers: { 'x-thenet-association': ASSOC, authorization: `Bearer ${token}` } });
  if (!r.ok) return NextResponse.redirect(new URL(`/portal/sponsors?err=${encodeURIComponent('This document is not available to your account.')}`, req.url));
  return new NextResponse(r.body, { headers: { 'content-type': 'application/pdf', 'cache-control': 'private, no-store',
    'content-disposition': r.headers.get('content-disposition') ?? 'attachment; filename="document.pdf"' } });
}
