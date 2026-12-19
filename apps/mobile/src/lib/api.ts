import { API_URL, ASSOCIATION } from './config';
import { getToken } from './storage';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string, public fields?: { path: string; message?: string }[]) { super(message ?? code); }
}

type Opts = { method?: string; body?: unknown; auth?: boolean; timeoutMs?: number };

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) { onUnauthorized = fn; }

/** Calls THE NET API with the member's bearer token. Every screen reads live data from here; nothing is sample content. */
export async function api<T>(path: string, o: Opts = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-thenet-association': ASSOCIATION, accept: 'application/json' };
  if (o.body !== undefined) headers['content-type'] = 'application/json';
  if (o.auth !== false) { const t = await getToken(); if (t) headers.authorization = `Bearer ${t}`; }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 15000);
  let r: Response;
  try {
    r = await fetch(API_URL + path, { method: o.method ?? (o.body !== undefined ? 'POST' : 'GET'), headers, body: o.body === undefined ? undefined : JSON.stringify(o.body), signal: ctl.signal });
  } catch {
    throw new ApiError(0, 'network');
  } finally { clearTimeout(timer); }
  const text = await r.text();
  let json: any = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = {}; }
  if (!r.ok) {
    // A wrong password typed to confirm a step (privacy requests) is a 401 too, but the session is still good: only other 401s end it.
    if (r.status === 401 && o.auth !== false && headers.authorization && json.error !== 'password_invalid') onUnauthorized?.();
    throw new ApiError(r.status, json.error ?? 'request_failed', json.message, Array.isArray(json.fields) ? json.fields : undefined);
  }
  return json as T;
}

/** Headers for an image the API serves only to a signed-in member, such as the business card QR code. */
export async function authHeaders(): Promise<Record<string, string>> {
  const t = await getToken();
  return { 'x-thenet-association': ASSOCIATION, ...(t ? { authorization: `Bearer ${t}` } : {}) };
}

export const url = (path: string) => API_URL + path;
