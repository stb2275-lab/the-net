import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// Save a member's digital business card as a contact file. The API decides on every request which fields this viewer may see.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{24}$/.test(token)) return new NextResponse(null, { status: 404 });
  const viewer = new URL(req.url).searchParams.get('viewerBiz');
  const session = (await cookies()).get('thenet_session')?.value;
  const h: Record<string, string> = { 'x-thenet-association': ASSOC };
  if (session) h.authorization = `Bearer ${session}`;
  const q = viewer && /^[0-9a-f-]{36}$/.test(viewer) && session ? `?viewerBiz=${viewer}` : '';
  const r = await fetch(`${BASE}/v1/cards/scan/${token}/vcard${q}`, { headers: h, cache: 'no-store' });
  if (!r.ok) return new NextResponse(null, { status: 404 });
  return new NextResponse(r.body, { headers: { 'content-type': 'text/vcard; charset=utf-8', 'cache-control': 'private, no-store', 'content-disposition': r.headers.get('content-disposition') ?? 'attachment; filename="card.vcf"' } });
}
