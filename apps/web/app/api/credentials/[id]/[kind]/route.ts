import { api } from '@/lib/api';
import { NextResponse } from 'next/server';
// RR-211 (V30 0065): reveals a private credential number or opens private evidence for the managing team or a reviewer. Never cached.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await params; const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
  if (!/^[0-9a-f-]{36}$/i.test(id) || !['number', 'evidence'].includes(kind)) return NextResponse.json({ message: 'Not found' }, { status: 404, headers });
  const r = await api<any>('/v1/governance/credentials/' + id + '/' + kind);
  return r.ok ? NextResponse.json(r.data, { headers }) : NextResponse.json({ message: r.message ?? r.error }, { status: r.status || 503, headers });
}
