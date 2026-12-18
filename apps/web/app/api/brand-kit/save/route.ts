import { NextResponse } from 'next/server';
import { callApi, back } from '../../grants/_lib';
// Saves a business brand kit: tagline, up to 8 colors (label and #RRGGBB), fonts, brand voice and usage notes. Empty color rows are skipped.
const ID = /^[0-9a-f-]{36}$/;
export async function POST(req: Request) {
  const f = await req.formData(); const biz = String(f.get('businessId') ?? '');
  if (!ID.test(biz)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const s = (k: string) => String(f.get(k) ?? '').trim();
  const colors: { label: string; hex: string }[] = [];
  for (let i = 0; i < 8; i++) { const hex = s(`hex${i}`); if (hex) colors.push({ label: s(`label${i}`), hex }); }
  const r = await callApi(`/v1/brand-kit/${biz}`, { method: 'PUT', body: { tagline: s('tagline'), colors, fonts: s('fonts'), voice: s('voice'), usageNotes: s('usageNotes') } });
  if (!r) return NextResponse.redirect(new URL('/login', req.url), 303);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return NextResponse.redirect(back(req, '/portal/brand-kit', { err: r.status === 400 ? 'Check the colors (#RRGGBB) and the lengths of the fields.' : j.message ?? 'The brand kit could not be saved.' }), 303);
  return NextResponse.redirect(back(req, '/portal/brand-kit', { ok: '1' }), 303);
}
