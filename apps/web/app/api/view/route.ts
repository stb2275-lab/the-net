import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/api';

// Counts one view of a public member page or showcase item (RR-89). The API keeps a one-way daily code, never the address.
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { kind?: string; slug?: string; listingId?: string } | null;
  if (!body || (body.kind !== 'profile' && body.kind !== 'listing')) return new NextResponse(null, { status: 400 });
  const t = req.headers.get('cookie')?.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1];
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-thenet-association': ASSOC, 'user-agent': req.headers.get('user-agent') ?? '' };
  const xff = req.headers.get('x-forwarded-for'); if (xff) headers['x-forwarded-for'] = xff;
  if (t) headers.authorization = `Bearer ${t}`;
  const payload = body.kind === 'profile' ? { kind: 'profile', slug: body.slug } : { kind: 'listing', listingId: body.listingId };
  const r = await fetch(`${BASE}/v1/pages/views`, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(5000) }).catch(() => null);
  return new NextResponse(null, { status: r?.status === 404 ? 404 : 204 });
}
