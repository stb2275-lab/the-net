import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// Downloads a business's marketing returns, plan or lead sources as CSV with the member's own session.
export async function GET(req: Request, { params }: { params: Promise<{ bizId: string }> }) {
  const { bizId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(bizId)) return new NextResponse(null, { status: 404 });
  const section = new URL(req.url).searchParams.get('section') ?? 'campaigns';
  if (!['campaigns', 'plan', 'sources'].includes(section)) return new NextResponse(null, { status: 400 });
  const token = (await cookies()).get('thenet_session')?.value;
  if (!token) return new NextResponse(null, { status: 401 });
  const r = await fetch(`${BASE}/v1/crm/${bizId}/marketing?format=csv&section=${section}`, { headers: { 'x-thenet-association': ASSOC, authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (!r.ok) return new NextResponse(null, { status: r.status === 401 ? 401 : r.status === 403 ? 403 : 404 });
  return new NextResponse(r.body, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="thenet-marketing-${section}.csv"`, 'cache-control': 'private, no-store' } });
}
