import { NextResponse } from 'next/server';
import { callApi } from '../../grants/_lib';
// RR-131: downloads the business's records after its membership ended, with the member's own session.
export async function GET(req: Request, { params }: { params: Promise<{ biz: string }> }) {
  const { biz } = await params;
  if (!/^[0-9a-f-]{36}$/.test(biz)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const r = await callApi(`/v1/privacy/ended-export/${biz}`);
  if (!r) return NextResponse.redirect(new URL('/login', req.url));
  if (!r.ok) return NextResponse.redirect(new URL(`/portal/settings?tab=account&err=${encodeURIComponent('This download is for the owner or a manager of a business whose membership has ended.')}#privacy`, req.url));
  return new NextResponse(r.body, { headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store', 'content-disposition': r.headers.get('content-disposition') ?? 'attachment; filename="thenet-business-data.json"' } });
}
