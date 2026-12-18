import { useEffect, useRef } from 'react';
import { Dimensions, type HostInstance } from 'react-native';
import { api } from './api';

// Post impressions, the same rule as the website (website RR-121, components/PostImpressions.tsx): a post counts as seen once at least half
// of it has been on screen for one second. Seen posts are sent to POST /v1/pages/impressions in groups of up to 50. The API counts each
// viewer once a day per post and skips posts of the viewer's own business. One timer checks every registered post on screen.
type Entry = { view: HostInstance | null; since: number | null };
const watched = new Map<string, Entry>();
const done = new Set<string>();
const queue = new Set<string>();
let ticker: ReturnType<typeof setInterval> | null = null;
let flushT: ReturnType<typeof setTimeout> | null = null;

function flush() {
  flushT = null;
  const ids = [...queue].slice(0, 50); ids.forEach(i => queue.delete(i));
  if (ids.length) api('/v1/pages/impressions', { body: { postIds: ids } }).catch(() => {});
  if (queue.size) flushT = setTimeout(flush, 500);
}

function tick() {
  const h = Dimensions.get('window').height; const now = Date.now();
  for (const [id, e] of watched) {
    if (!e.view || done.has(id)) continue;
    e.view.measureInWindow((_x, y, _w, height) => {
      if (!height || done.has(id)) return;
      const visible = Math.max(0, Math.min(y + height, h) - Math.max(y, 0));
      if (visible / height >= 0.5) {
        if (e.since == null) e.since = now;
        else if (now - e.since >= 1000) { done.add(id); watched.delete(id); queue.add(id); if (!flushT) flushT = setTimeout(flush, 500); }
      } else e.since = null;
    });
  }
  if (!watched.size && ticker) { clearInterval(ticker); ticker = null; }
}

/** Attach the returned ref to the post's outer view. Pass no id to leave the post uncounted. */
export function usePostImpression(id: string | undefined) {
  const ref = useRef<HostInstance>(null);
  useEffect(() => {
    if (!id || done.has(id)) return;
    const e: Entry = { view: ref.current, since: null };
    watched.set(id, e);
    if (!ticker) ticker = setInterval(tick, 250);
    return () => { if (watched.get(id) === e) watched.delete(id); };
  }, [id]);
  return ref;
}
