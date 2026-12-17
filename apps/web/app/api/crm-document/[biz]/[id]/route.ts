import { NextResponse } from 'next/server';
import { callApi } from '../../../grants/_lib';
// Downloads a CRM document with the member's own session; the file is served exactly as stored.
const ID = /^[0-9a-f-]{36}$/;
export async function GET(req: Request, { params }: { params: Promise<{ biz: string; id: string }> }) {
  const { biz, id } = await params;
  if (!ID.test(biz) || !ID.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const r = await callApi(`/v1/crm/${biz}/documents/${id}/file`);
  if (!r) return NextResponse.redirect(new URL('/login', req.url));
  if (!r.ok) return NextResponse.redirect(new URL(`/portal/crm?err=${encodeURIComponent('The document could not be found.')}`, req.url));
  return new NextResponse(r.body, { headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream', 'content-disposition': r.headers.get('content-disposition') ?? 'attachment',
    ...(r.headers.get('x-sha256') ? { 'x-sha256': r.headers.get('x-sha256')! } : {}) } });
}
