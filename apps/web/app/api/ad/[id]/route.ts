import { NextResponse } from 'next/server';

// RR-124: follows a sponsored placement. The API counts one click per visitor per day and answers with the sponsor's link.
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const headers: Record<string, string> = { 'x-thenet-association': ASSOC, 'user-agent': req.headers.get('user-agent') ?? '' };
  const xff = req.headers.get('x-forwarded-for'); if (xff) headers['x-forwarded-for'] = xff;
  const r = await fetch(`${BASE}/v1/governance/ads/${id}/click`, { headers, redirect: 'manual', signal: AbortSignal.timeout(5000) }).catch(() => null);
  const to = r?.headers.get('location');
  if (!r || r.status < 300 || r.status >= 400 || !to || !/^https?:\/\//.test(to)) return NextResponse.redirect(new URL('/sponsors', req.url), 302);
  return NextResponse.redirect(to, 302);
}
