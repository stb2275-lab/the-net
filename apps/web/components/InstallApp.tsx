'use client';
import { useEffect } from 'react';
// Registers the service worker that shows the offline page when the network cannot be reached. Nothing private is cached.
export function InstallApp() {
  useEffect(() => { if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {}); }, []);
  return null;
}
