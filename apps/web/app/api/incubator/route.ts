import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/api';

// Incubator application from the public page for someone without an account yet: creates the account, then the application.
// An incubator applicant does not need a membership or a business yet. The API sends nothing outside the outbox.
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
const secure = (process.env.SITE_URL ?? '').startsWith('https://');

async function call(path: string, body: unknown, token?: string) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-thenet-association': ASSOC, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  return { status: r.status, json: await r.json().catch(() => ({})) as any };
}
const back = (req: Request, msg: string) => NextResponse.redirect(new URL(`/incubator?err=${encodeURIComponent(msg)}#apply`, req.url), 303);

export async function POST(req: Request) {
  const f = await req.formData().catch(() => null);
  const g = (k: string) => String(f?.get(k) ?? '').trim();
  if (!g('name') || !g('email') || !g('password') || !g('businessIdea') || !g('stage') || !g('goals')) return back(req, 'Fill in every field.');
  try {
    const reg = await call('/v1/auth/register', { email: g('email'), password: g('password'), displayName: g('name'), client: 'mobile' });
    if (reg.status !== 201) return back(req, reg.json?.message ?? 'The account could not be created.');
    const token = reg.json.token as string;
    const app = await call('/v1/incubator/apply', { businessIdea: g('businessIdea'), stage: g('stage'), goals: g('goals'), needsFreeMembership: f?.get('needsFreeMembership') === 'on',
      ...(g('cohortId') ? { cohortId: g('cohortId') } : {}) }, token);
    const res = NextResponse.redirect(new URL(app.status === 201 ? '/portal/incubator?ok=1&okm=incubatorApplied' : `/portal/incubator?tab=apply&err=${encodeURIComponent(app.json?.message ?? 'The application was not saved.')}`, req.url), 303);
    res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: 30 * 86400 });
    return res;
  } catch {
    return back(req, 'THE NET service is not reachable right now.');
  }
}
