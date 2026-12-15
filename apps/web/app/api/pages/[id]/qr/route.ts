import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// The member page QR code, fetched with the member's own session.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const token = (await cookies()).get('thenet_session')?.value;
  if (!token) return NextResponse.redirect(new URL('/login', req.url));
  const r = await fetch(`${BASE}/v1/pages/${id}/qr.png`, { headers: { authorization: `Bearer ${token}`, 'x-thenet-association': ASSOC } });
  if (!r.ok) return NextResponse.redirect(new URL(`/portal/profile?err=${encodeURIComponent('The QR code is not available.')}`, req.url));
  return new NextResponse(r.body, { headers: { 'content-type': 'image/png', 'content-disposition': 'attachment; filename="my-page-qr.png"' } });
}
