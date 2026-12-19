import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/api';

// Counts one view of a public member page or showcase item (RR-89), a sponsor profile page (RR-145), a public event page (RR-156), a Spotlight story (RR-227), a story video play or finish, or posts seen in a feed (RR-121), or sponsored placements seen (RR-127). The API keeps a one-way daily code, never the address.
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { kind?: string; slug?: string; listingId?: string; eventId?: string; featureId?: string; postIds?: unknown; adIds?: unknown } | null;
  const KINDS = ['profile', 'listing', 'story_video', 'story_video_complete', 'posts', 'ads', 'sponsor', 'event', 'spotlight'];
  if (!body || !KINDS.includes(String(body.kind))) return new NextResponse(null, { status: 400 });
  const t = req.headers.get('cookie')?.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1];
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-thenet-association': ASSOC, 'user-agent': req.headers.get('user-agent') ?? '' };
  const xff = req.headers.get('x-forwarded-for'); if (xff) headers['x-forwarded-for'] = xff;
  if (t) headers.authorization = `Bearer ${t}`;
  // RR-121: story video plays and finishes go with the page slug; post impressions go to their own route in groups of up to 50.
  // RR-127: sponsored placements seen, up to 20 at a time.
  if (body.kind === 'ads') {
    const ids = Array.isArray(body.adIds) ? body.adIds.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
    if (!ids.length) return new NextResponse(null, { status: 400 });
    const r = await fetch(`${BASE}/v1/governance/ads/impressions`, { method: 'POST', headers, body: JSON.stringify({ adIds: ids }), signal: AbortSignal.timeout(5000) }).catch(() => null);
    return new NextResponse(null, { status: r?.status === 400 ? 400 : 204 });
  }
  if (body.kind === 'posts') {
    const ids = Array.isArray(body.postIds) ? body.postIds.filter((x): x is string => typeof x === 'string').slice(0, 50) : [];
    if (!ids.length) return new NextResponse(null, { status: 400 });
    const r = await fetch(`${BASE}/v1/pages/impressions`, { method: 'POST', headers, body: JSON.stringify({ postIds: ids }), signal: AbortSignal.timeout(5000) }).catch(() => null);
    return new NextResponse(null, { status: r?.status === 400 ? 400 : 204 });
  }
  const payload = body.kind === 'spotlight' ? { kind: 'spotlight', featureId: body.featureId } : body.kind === 'listing' ? { kind: 'listing', listingId: body.listingId } : body.kind === 'event' ? { kind: 'event', eventId: body.eventId } : { kind: body.kind, slug: body.slug };
  const r = await fetch(`${BASE}/v1/pages/views`, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(5000) }).catch(() => null);
  return new NextResponse(null, { status: r?.status === 404 ? 404 : 204 });
}
