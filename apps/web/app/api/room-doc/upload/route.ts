import { NextResponse } from 'next/server';
import { callApi, back } from '../../grants/_lib';
// RR-144 (C21-0212): adds a shared document to a collaboration room. The API checks the type, signature and size and records a SHA-256 hash.
const ID = /^[0-9a-f-]{36}$/;
export async function POST(req: Request) {
  const f = await req.formData(); const file = f.get('file');
  const room = String(f.get('roomId') ?? ''); const title = String(f.get('title') ?? '').trim();
  if (!ID.test(room)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const to = `/portal/rooms?id=${room}`;
  if (!(file instanceof File) || !file.size) return NextResponse.redirect(back(req, to, { err: 'Choose a file.' }), 303);
  if (file.size > 5 * 1024 * 1024) return NextResponse.redirect(back(req, to, { err: 'Documents can be up to 5 MB.' }), 303);
  const r = await callApi(`/v1/spotlight/rooms/${room}/documents`, { method: 'POST', body: { ...(title ? { title } : {}), filename: file.name, base64: Buffer.from(await file.arrayBuffer()).toString('base64') } });
  if (!r) return NextResponse.redirect(new URL('/login', req.url), 303);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return NextResponse.redirect(back(req, to, { err: j.message ?? 'The document could not be added.' }), 303);
  return NextResponse.redirect(back(req, to, { ok: '1' }), 303);
}
