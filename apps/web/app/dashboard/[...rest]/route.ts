import { NextResponse } from 'next/server';
// Older notifications and emails linked to /dashboard/...; they now open the matching portal page.
export async function GET(req: Request, { params }: { params: Promise<{ rest: string[] }> }) {
  const { rest } = await params;
  const id = rest[1] ?? '';
  const dest = rest[0] === 'events' && /^[0-9a-f-]{36}$/.test(id) ? `/portal/events?id=${id}` : '/portal';
  return NextResponse.redirect(new URL(dest, req.url), 302);
}
