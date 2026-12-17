import { cookies } from 'next/headers';
export const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
export const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// Calls the API with the member's own session for the grant file routes.
export async function callApi(path: string, init: { method?: string; body?: unknown } = {}) {
  const token = (await cookies()).get('thenet_session')?.value;
  if (!token) return null;
  return fetch(`${BASE}${path}`, { method: init.method ?? 'GET', headers: { authorization: `Bearer ${token}`, 'x-thenet-association': ASSOC, ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
}
export const back = (req: Request, path: string, params: Record<string, string>) => { const u = new URL(path, req.url); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v); return u; };
