'use client';
import { useEffect } from 'react';

// RR-127 (S25-0346): counts a sponsored placement as seen once at least half of it has been on screen for one second. The API counts each
// visitor once a day per placement.
export function AdImpressions() {
  useEffect(() => {
    const done = new Set<string>(); const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const send = (id: string) => fetch('/api/view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'ads', adIds: [id] }), keepalive: true }).catch(() => {});
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        const id = (e.target as HTMLElement).dataset.adImpression; if (!id || done.has(id)) continue;
        if (e.isIntersecting && e.intersectionRatio >= 0.5) {
          if (!timers.has(id)) timers.set(id, setTimeout(() => { timers.delete(id); done.add(id); send(id); }, 1000));
        } else { const t = timers.get(id); if (t) { clearTimeout(t); timers.delete(id); } }
      }
    }, { threshold: [0, 0.5, 1] });
    document.querySelectorAll<HTMLElement>('[data-ad-impression]').forEach(el => io.observe(el));
    return () => { io.disconnect(); timers.forEach(t => clearTimeout(t)); };
  }, []);
  return null;
}
