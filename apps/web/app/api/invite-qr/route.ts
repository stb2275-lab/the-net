import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// RR-117: the QR code (SVG) for a member's own invitation link.
export async function GET(req: Request) {
  const biz = new URL(req.url).searchParams.get('businessId') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(biz)) return new NextResponse(null, { status: 404 });
  const session = (await cookies()).get('thenet_session')?.value;
  if (!session) return new NextResponse(null, { status: 401 });
  const r = await fetch(`${BASE}/v1/onboarding/invite-link.svg?businessId=${biz}`, { headers: { 'x-thenet-association': ASSOC, authorization: `Bearer ${session}` }, cache: 'no-store' });
  if (!r.ok) return new NextResponse(null, { status: 404 });
  return new NextResponse(r.body, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'private, no-store', 'content-disposition': 'attachment; filename="invitation-qr.svg"' } });
}
