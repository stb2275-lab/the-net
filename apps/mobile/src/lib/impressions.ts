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
// Website RR-127 (S25-0346): sponsored placements use the same rule and go to POST /v1/governance/ads/impressions, up to 20 at a time.
const SINKS = { post: { path: '/v1/pages/impressions', field: 'postIds', max: 50, auth: true }, ad: { path: '/v1/governance/ads/impressions', field: 'adIds', max: 20, auth: false } } as const;
type Kind = keyof typeof SINKS;
let ticker: ReturnType<typeof setInterval> | null = null;
let flushT: ReturnType<typeof setTimeout> | null = null;

function flush() {
  flushT = null;
  for (const kind of Object.keys(SINKS) as Kind[]) {
    const k = SINKS[kind];
    const keys = [...queue].filter(x => x.startsWith(kind + ':')).slice(0, k.max); keys.forEach(x => queue.delete(x));
    if (keys.length) api(k.path, { auth: k.auth, body: { [k.field]: keys.map(x => x.slice(kind.length + 1)) } }).catch(() => {});
  }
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

function useImpression(kind: Kind, id: string | undefined) {
  const ref = useRef<HostInstance>(null);
  useEffect(() => {
    if (!id) return;
    const key = `${kind}:${id}`;
    if (done.has(key)) return;
    const e: Entry = { view: ref.current, since: null };
    watched.set(key, e);
    if (!ticker) ticker = setInterval(tick, 250);
    return () => { if (watched.get(key) === e) watched.delete(key); };
  }, [kind, id]);
  return ref;
}

/** Attach the returned ref to the post's outer view. Pass no id to leave the post uncounted. */
export const usePostImpression = (id: string | undefined) => useImpression('post', id);
/** Attach the returned ref to a sponsored placement's outer view. */
export const useAdImpression = (id: string | undefined) => useImpression('ad', id);
