import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
const KEYS = ['state', 'county', 'city', 'zip', 'naics', 'q', 'regionId', 'listSource'];
// The CRM business list as CSV with the member's own session. Do-not-contact businesses are never in it (the API leaves them out).
export async function GET(req: Request, { params }: { params: Promise<{ bizId: string }> }) {
  const { bizId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(bizId)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const token = (await cookies()).get('thenet_session')?.value;
  if (!token) return NextResponse.redirect(new URL('/login', req.url));
  const inq = new URL(req.url).searchParams; const q = new URLSearchParams();
  for (const k of KEYS) { const v = inq.get(k); if (v) q.set(k, v); }
  const r = await fetch(`${BASE}/v1/crm/${bizId}/texas/export.csv?${q}`, { headers: { 'x-thenet-association': ASSOC, authorization: `Bearer ${token}` } });
  if (!r.ok) return NextResponse.redirect(new URL(`/portal/crm?tab=texas&err=${encodeURIComponent(r.status === 403 ? 'Owners and managers download the business list.' : 'The download is not available right now.')}`, req.url));
  return new NextResponse(r.body, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="business-list.csv"' } });
}
