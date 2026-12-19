'use client';
import { useEffect } from 'react';

// Sends one view count when a public member page or showcase item opens (RR-89), or a Spotlight story is shown (RR-227).
export function ViewBeacon({ kind, slug, listingId, eventId, featureId }: { kind: 'profile' | 'listing' | 'sponsor' | 'event' | 'spotlight'; slug?: string; listingId?: string; eventId?: string; featureId?: string }) {
  useEffect(() => {
    fetch('/api/view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, slug, listingId, eventId, featureId }), keepalive: true }).catch(() => {});
  }, [kind, slug, listingId, eventId, featureId]);
  return null;
}
