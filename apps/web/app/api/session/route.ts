import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/api';

// Signs in against THE NET API and keeps the session token in an httpOnly cookie on this site. The browser never sees the token.
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
const secure = (process.env.SITE_URL ?? '').startsWith('https://');

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { email?: string; password?: string } | null;
  if (!body?.email || !body.password) return NextResponse.json({ error: 'missing_fields', message: 'Enter your email and password.' }, { status: 400 });
  try {
    const r = await fetch(`${BASE}/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-thenet-association': ASSOC, 'x-forwarded-for': req.headers.get('x-forwarded-for') ?? '' },
      body: JSON.stringify({ email: body.email, password: body.password, client: 'mobile' }), signal: AbortSignal.timeout(8000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.token) return NextResponse.json({ error: j.error ?? 'sign_in_failed', message: j.message ?? 'That email and password do not match.' }, { status: r.status || 401 });
    const res = NextResponse.json({ ok: true, mfaRequired: !!j.mfaRequired });
    res.cookies.set(SESSION_COOKIE, j.token, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: 30 * 86400 });
    return res;
  } catch {
    return NextResponse.json({ error: 'api_unreachable', message: 'THE NET service is not reachable right now.' }, { status: 503 });
  }
}

export async function DELETE(req: Request) {
  const t = req.headers.get('cookie')?.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1];
  if (t) await fetch(`${BASE}/v1/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${t}`, 'x-thenet-association': ASSOC } }).catch(() => null);
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
