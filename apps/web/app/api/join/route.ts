import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/api';

// Membership application: creates the account, the business record and the application through THE NET API.
// Step 1 of joining. Step 2 is /join/pay, where the first dues are taken by card (Steven, 19 December 2026: membership is paid, card at sign-up).
// The API sends nothing outside the outbox until communications are approved.
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
const secure = (process.env.SITE_URL ?? '').startsWith('https://');

async function call(path: string, body: unknown, token?: string) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-thenet-association': ASSOC, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  return { status: r.status, json: await r.json().catch(() => ({})) as any };
}

export async function POST(req: Request) {
  const f = await req.json().catch(() => null) as Record<string, string> | null;
  if (!f?.email || !f.password || !f.name || !f.business || !f.city || !f.industry || !f.services || !f.attest)
    return NextResponse.json({ error: 'missing_fields', message: 'Fill in every field and confirm the statement.' }, { status: 400 });
  try {
    const reg = await call('/v1/auth/register', { email: f.email, password: f.password, displayName: f.name, client: 'mobile' });
    if (reg.status !== 201) return NextResponse.json(reg.json, { status: reg.status });
    const token = reg.json.token as string;
    const biz = await call('/v1/businesses', { legalName: f.business, displayName: f.business, primaryIndustryId: Number(f.industry), city: f.city, region: 'TX', servicesText: f.services }, token);
    if (biz.status !== 201) return NextResponse.json(biz.json, { status: biz.status });
    const referredBy = f.ref ? { slug: String(f.ref), source: 'link' } : f.referrer ? { businessId: String(f.referrer), source: 'chosen' } : undefined;
    const app = await call('/v1/membership/applications', { businessId: biz.json.id, attest: true, ...(referredBy ? { referredBy } : {}) }, token);
    if (app.status !== 201) return NextResponse.json(app.json, { status: app.status });
    const res = NextResponse.json({ ok: true, applicationId: app.json.applicationId, next: '/join/pay' }, { status: 201 });
    res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: 30 * 86400 });
    return res;
  } catch {
    return NextResponse.json({ error: 'api_unreachable', message: 'THE NET service is not reachable right now.' }, { status: 503 });
  }
}
