import { api } from './api';

// RR-196 (click test W-02): office controls show only to people who hold the permission. The API still checks every action.
export async function perms<T extends string>(...list: T[]): Promise<Record<T, boolean>> {
  const r = await api<{ perms: Record<string, boolean> }>(`/v1/auth/permissions?perms=${list.join(',')}`);
  return Object.fromEntries(list.map(p => [p, r.ok ? !!r.data.perms[p] : false])) as Record<T, boolean>;
}
