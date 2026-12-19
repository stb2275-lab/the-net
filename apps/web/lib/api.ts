import 'server-only';
import { cookies } from 'next/headers';

// Server-side client for THE NET API. Every page reads live data; when the API cannot be reached the page says so
// instead of showing sample content.

const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
export const SESSION_COOKIE = 'thenet_session';

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string; message?: string; fields?: { path: string; message?: string }[] };

// RR-196 (click test W-07): name the fields the API refused, in words, such as "Check these: phone, brand color."
export function errorText(r: { error: string; message?: string; fields?: { path: string }[] }) {
  if (r.error === 'invalid_input' && r.fields?.length) {
    const names = [...new Set(r.fields.map(f => f.path.split('/').filter(x => x && !/^\d+$/.test(x)).pop() ?? '').filter(Boolean).map(n => n.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase()))];
    if (names.length) return `Some fields are missing or invalid. Check these: ${names.join(', ')}.`;
  }
  return r.message;
}

export async function token() {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; auth?: boolean; revalidate?: number; timeoutMs?: number } = {}): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { 'x-thenet-association': ASSOC };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.auth !== false) { const t = await token(); if (t) headers.authorization = `Bearer ${t}`; }
  try {
    const r = await fetch(BASE + path, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store', signal: AbortSignal.timeout(init.timeoutMs ?? 8000) });
    const text = await r.text();
    const json = text ? JSON.parse(text) : {};
    if (!r.ok) return { ok: false, status: r.status, error: json.error ?? 'request_failed', message: json.message, fields: Array.isArray(json.fields) ? json.fields : undefined };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, status: 0, error: 'api_unreachable', message: 'THE NET service is not reachable right now.' };
  }
}

export interface Me {
  user: { id: string; email: string; displayName: string; emailVerified: boolean; mfaEnabled: boolean };
  businesses: { id: string; slug: string; name: string; role: string; verification: string; membershipStatus: string | null }[];
  adminRoles: string[]; audience: string;
}
export async function currentUser() {
  if (!(await token())) return null;
  const r = await api<Me>('/v1/auth/me');
  return r.ok ? r.data : null;
}
