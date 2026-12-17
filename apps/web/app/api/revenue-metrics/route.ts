import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// Downloads Member-to-Member Revenue metrics, or one metric's records, as CSV with the member's own session.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const q = new URLSearchParams();
  for (const k of ['businessId', 'period', 'from', 'to', 'metric', 'report']) { const v = u.searchParams.get(k); if (v) q.set(k, v); }
  const token = (await cookies()).get('thenet_session')?.value;
  if (!token) return new NextResponse(null, { status: 401 });
  const r = await fetch(`${BASE}/v1/revenue-reports/metrics.csv?${q}`, { headers: { 'x-thenet-association': ASSOC, authorization: `Bearer ${token}` } });
  if (!r.ok) return new NextResponse(null, { status: r.status === 401 ? 401 : r.status === 400 ? 400 : 404 });
  return new NextResponse(r.body, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': r.headers.get('content-disposition') ?? 'attachment; filename="member-to-member-revenue.csv"', 'cache-control': 'private, no-store' } });
}
