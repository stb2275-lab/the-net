import { NextResponse } from 'next/server';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
// Health check for the host's load balancer: reports this site and whether it can reach THE NET API.
export async function GET() {
  const api = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(3000) }).then(r => r.ok).catch(() => false);
  return NextResponse.json({ site: 'ok', api: api ? 'ok' : 'unreachable' }, { status: api ? 200 : 503 });
}
