import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// The QR pass image for a claimed member offer, fetched with the member's own session. Only the claiming business can load it.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse(null, { status: 404 });
  const token = (await cookies()).get('thenet_session')?.value;
  if (!token) return new NextResponse(null, { status: 401 });
  const r = await fetch(`${BASE}/v1/offers/claims/${id}/qr.png`, { headers: { 'x-thenet-association': ASSOC, authorization: `Bearer ${token}` } });
  if (!r.ok) return new NextResponse(null, { status: r.status === 401 ? 401 : 404 });
  return new NextResponse(r.body, { headers: { 'content-type': 'image/png', 'cache-control': 'private, no-store' } });
}
