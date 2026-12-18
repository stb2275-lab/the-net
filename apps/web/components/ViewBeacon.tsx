'use client';
import { useEffect } from 'react';

// Sends one view count when a public member page or showcase item opens (RR-89).
export function ViewBeacon({ kind, slug, listingId }: { kind: 'profile' | 'listing' | 'sponsor'; slug?: string; listingId?: string }) {
  useEffect(() => {
    fetch('/api/view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, slug, listingId }), keepalive: true }).catch(() => {});
  }, [kind, slug, listingId]);
  return null;
}
