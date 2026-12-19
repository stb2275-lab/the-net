import { NextResponse } from 'next/server';

// RR-190: the public sponsor page asks for a conversation. The API keeps the inquiry for the sponsorship office; nothing is sent outside.
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
const go = (req: Request, q: string) => NextResponse.redirect(new URL(`/sponsors?${q}#talk`, req.url), 303);

export async function POST(req: Request) {
  const f = await req.formData().catch(() => null);
  const g = (k: string) => String(f?.get(k) ?? '').trim();
  if (!g('company') || !g('contactName') || !g('email')) return go(req, `err=${encodeURIComponent('Fill in your company, your name and your email.')}`);
  try {
    const r = await fetch(BASE + '/v1/spotlight/sponsors/inquiries', { method: 'POST', headers: { 'content-type': 'application/json', 'x-thenet-association': ASSOC, 'x-forwarded-for': req.headers.get('x-forwarded-for') ?? '' },
      body: JSON.stringify({ company: g('company'), contactName: g('contactName'), email: g('email'), ...(g('phone') ? { phone: g('phone') } : {}), ...(g('interest') ? { interest: g('interest') } : {}), ...(g('message') ? { message: g('message') } : {}) }),
      signal: AbortSignal.timeout(8000) });
    if (r.status !== 201) { const j = await r.json().catch(() => ({})) as any; return go(req, `err=${encodeURIComponent(j.message ?? 'The request was not saved.')}`); }
    return go(req, 'sent=1');
  } catch { return go(req, `err=${encodeURIComponent('THE NET service is not reachable right now.')}`); }
}
