'use client';
import { useEffect } from 'react';

// RR-121 (S25-0484): counts a post as seen once at least half of it has been on screen for one second. Posts are sent in groups of up to 50;
// the API counts each viewer once a day per post and skips the viewer's own business.
export function PostImpressions() {
  useEffect(() => {
    const done = new Set<string>(); const queue = new Set<string>(); const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let flushT: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      flushT = null; const ids = [...queue].slice(0, 50); ids.forEach(i => queue.delete(i));
      if (ids.length) fetch('/api/view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'posts', postIds: ids }), keepalive: true }).catch(() => {});
      if (queue.size) flushT = setTimeout(flush, 500);
    };
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        const id = (e.target as HTMLElement).dataset.postImpression; if (!id || done.has(id)) continue;
        if (e.isIntersecting && e.intersectionRatio >= 0.5) {
          if (!timers.has(id)) timers.set(id, setTimeout(() => { timers.delete(id); done.add(id); queue.add(id); if (!flushT) flushT = setTimeout(flush, 500); }, 1000));
        } else { const t = timers.get(id); if (t) { clearTimeout(t); timers.delete(id); } }
      }
    }, { threshold: [0, 0.5, 1] });
    document.querySelectorAll<HTMLElement>('[data-post-impression]').forEach(el => io.observe(el));
    return () => { io.disconnect(); timers.forEach(t => clearTimeout(t)); if (flushT) { clearTimeout(flushT); flush(); } };
  }, []);
  return null;
}
