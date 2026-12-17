import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// The QR code for a business's own card link, for its members to download and print.
export async function GET(req: Request) {
  const biz = new URL(req.url).searchParams.get('businessId') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(biz)) return new NextResponse(null, { status: 404 });
  const session = (await cookies()).get('thenet_session')?.value;
  if (!session) return new NextResponse(null, { status: 401 });
  const r = await fetch(`${BASE}/v1/cards/mine/qr.png?businessId=${biz}`, { headers: { 'x-thenet-association': ASSOC, authorization: `Bearer ${session}` }, cache: 'no-store' });
  if (!r.ok) return new NextResponse(null, { status: 404 });
  return new NextResponse(r.body, { headers: { 'content-type': 'image/png', 'cache-control': 'private, no-store', 'content-disposition': 'attachment; filename="business-card-qr.png"' } });
}
