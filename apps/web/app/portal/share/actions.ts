'use server';
import { api } from '@/lib/api';

// Share kit calls from the browser. Intent is logged only; it never counts as a post.
export async function logShareIntent(itemId: string, businessId: string, action: string, channel?: string) {
  if (!/^[0-9a-f-]{36}$/.test(itemId) || !/^[0-9a-f-]{36}$/.test(businessId)) return false;
  const r = await api(`/v1/share-kit/items/${itemId}/intent`, { method: 'POST', body: { businessId, action, ...(channel ? { channel } : {}) } });
  return r.ok;
}
export async function getTrackedLink(itemId: string, businessId: string) {
  if (!/^[0-9a-f-]{36}$/.test(itemId) || !/^[0-9a-f-]{36}$/.test(businessId)) return null;
  const r = await api<{ trackedLink: string }>(`/v1/share-kit/items/${itemId}/link`, { method: 'POST', body: { businessId } });
  return r.ok ? r.data.trackedLink : null;
}
