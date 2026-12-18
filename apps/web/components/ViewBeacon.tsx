'use client';
import { useEffect } from 'react';

// Sends one view count when a public member page or showcase item opens (RR-89).
export function ViewBeacon({ kind, slug, listingId, eventId }: { kind: 'profile' | 'listing' | 'sponsor' | 'event'; slug?: string; listingId?: string; eventId?: string }) {
  useEffect(() => {
    fetch('/api/view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, slug, listingId, eventId }), keepalive: true }).catch(() => {});
  }, [kind, slug, listingId, eventId]);
  return null;
}
